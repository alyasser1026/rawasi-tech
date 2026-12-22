-- Support multiple job order allocations per receipt voucher (e.g., collecting an invoice
-- that spans multiple job orders/villas) while preserving 100% double-entry balance and
-- company_id isolation.

BEGIN;
SET LOCAL lock_timeout = '10s';

ALTER TABLE public.receipt_vouchers
  ADD COLUMN IF NOT EXISTS job_order_allocations jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'receipt_vouchers_job_order_allocations_array'
      AND conrelid = 'public.receipt_vouchers'::regclass
  ) THEN
    ALTER TABLE public.receipt_vouchers
      ADD CONSTRAINT receipt_vouchers_job_order_allocations_array
      CHECK (jsonb_typeof(job_order_allocations) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_receipt_vouchers_jo_allocations
  ON public.receipt_vouchers USING gin (job_order_allocations jsonb_path_ops);

-- Validate every job order in job_order_allocations belongs to the same company and sync project_ids/job_order_id.
CREATE OR REPLACE FUNCTION rawasi_private.check_receipt_job_order_allocations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  elem jsonb;
  v_jo_id uuid;
  v_jo record;
  v_amt numeric;
  v_seen uuid[] := ARRAY[]::uuid[];
  v_projects uuid[] := COALESCE(NEW.project_ids, ARRAY[]::uuid[]);
  v_count integer := 0;
BEGIN
  IF NEW.job_order_allocations IS NULL THEN
    NEW.job_order_allocations := '[]'::jsonb;
  END IF;
  IF jsonb_typeof(NEW.job_order_allocations) <> 'array' THEN
    RAISE EXCEPTION 'توزيع أوامر الشغل في سند القبض يجب أن يكون قائمة صحيحة' USING ERRCODE = '23514';
  END IF;

  v_count := jsonb_array_length(NEW.job_order_allocations);
  IF v_count = 0 THEN
    RETURN NEW;
  END IF;

  FOR elem IN SELECT value FROM jsonb_array_elements(NEW.job_order_allocations) LOOP
    v_jo_id := NULLIF(btrim(COALESCE(elem->>'job_order_id', '')), '')::uuid;
    IF v_jo_id IS NULL THEN
      RAISE EXCEPTION 'كل سطر في توزيع أوامر الشغل يحتاج أمر شغل صحيح' USING ERRCODE = '23514';
    END IF;
    IF v_jo_id = ANY(v_seen) THEN
      RAISE EXCEPTION 'لا يمكن تكرار نفس أمر الشغل مرتين في سند القبض' USING ERRCODE = '23514';
    END IF;
    v_seen := array_append(v_seen, v_jo_id);

    SELECT j.id, j.project_id, j.company_id INTO v_jo
    FROM public.job_orders j
    WHERE j.id = v_jo_id;
    IF NOT FOUND OR v_jo.company_id IS DISTINCT FROM NEW.company_id THEN
      RAISE EXCEPTION 'أمر الشغل المختار مش موجود في الشركة المفتوحة' USING ERRCODE = '23503';
    END IF;

    v_amt := rawasi_private.safe_numeric(elem->>'amount');
    IF v_amt IS NULL OR v_amt < 0 THEN
      RAISE EXCEPTION 'مبلغ أمر الشغل في سند القبض يجب أن يكون رقمًا صحيحًا أكبر من أو يساوي صفر' USING ERRCODE = '23514';
    END IF;

    IF v_jo.project_id IS NOT NULL AND NOT (v_jo.project_id = ANY(v_projects)) THEN
      v_projects := array_append(v_projects, v_jo.project_id);
    END IF;
  END LOOP;

  IF cardinality(v_projects) > 0 THEN
    NEW.project_ids := v_projects;
  END IF;

  -- Single allocation mirrors to job_order_id; multi-allocation clears scalar job_order_id to avoid double-counting.
  IF v_count = 1 THEN
    NEW.job_order_id := v_seen[1];
  ELSE
    NEW.job_order_id := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_receipt_job_order_allocations ON public.receipt_vouchers;
CREATE TRIGGER trg_receipt_job_order_allocations
  BEFORE INSERT OR UPDATE OF job_order_allocations, project_ids, job_order_id ON public.receipt_vouchers
  FOR EACH ROW EXECUTE FUNCTION rawasi_private.check_receipt_job_order_allocations();

REVOKE ALL ON FUNCTION rawasi_private.check_receipt_job_order_allocations() FROM PUBLIC, anon, authenticated;

-- Update post_receipts_bulk to split AR credit lines across job_order_allocations while keeping Debit == Credit strictly balanced.
CREATE OR REPLACE FUNCTION public.post_receipts_bulk(p_ids uuid[]) RETURNS void
    LANGUAGE plpgsql
    AS $$
DECLARE
    v_record RECORD;
    v_header_id UUID;
    v_allocs jsonb;
    v_alloc_count integer;
    v_alloc_sum numeric;
    v_allocated numeric;
    v_idx integer;
    v_elem jsonb;
    v_jo_id uuid;
    v_proj_id uuid;
    v_raw_amt numeric;
    v_line_amt numeric;
    v_order_no text;
BEGIN
    FOR v_record IN
        SELECT * FROM public.receipt_vouchers WHERE id = ANY(p_ids) AND status != 'معتمد'
    LOOP
        INSERT INTO public.journal_headers (entry_date, description, reference_id, v_type, status)
        VALUES (v_record.date, 'سند قبض رقم: ' || v_record.receipt_number, v_record.id, 'سند قبض', 'posted')
        RETURNING id INTO v_header_id;

        -- المدين: الصندوق / البنك
        INSERT INTO public.journal_lines (header_id, account_id, debit, credit, partner_id, notes)
        VALUES (v_header_id, v_record.safe_bank_acc_id, v_record.amount, 0, NULL, 'تحصيل نقدية');

        -- الدائن: حساب العميل (موزع على أوامر الشغل إذا وُجدت، مع ضمان اتزان القيد 100%)
        v_allocs := COALESCE(v_record.job_order_allocations, '[]'::jsonb);
        v_alloc_count := CASE WHEN jsonb_typeof(v_allocs) = 'array' THEN jsonb_array_length(v_allocs) ELSE 0 END;

        IF v_alloc_count > 0 THEN
            SELECT COALESCE(SUM(COALESCE(rawasi_private.safe_numeric(x->>'amount'), 0)), 0)
            INTO v_alloc_sum
            FROM jsonb_array_elements(v_allocs) x;

            v_allocated := 0;
            v_idx := 0;
            FOR v_elem IN SELECT value FROM jsonb_array_elements(v_allocs) LOOP
                v_idx := v_idx + 1;
                v_jo_id := NULLIF(btrim(COALESCE(v_elem->>'job_order_id', '')), '')::uuid;
                v_proj_id := NULLIF(btrim(COALESCE(v_elem->>'project_id', '')), '')::uuid;
                v_order_no := NULLIF(btrim(COALESCE(v_elem->>'order_number', '')), '');
                v_raw_amt := COALESCE(rawasi_private.safe_numeric(v_elem->>'amount'), 0);

                IF v_proj_id IS NULL AND v_jo_id IS NOT NULL THEN
                    SELECT j.project_id INTO v_proj_id FROM public.job_orders j WHERE j.id = v_jo_id;
                END IF;

                IF v_idx = v_alloc_count THEN
                    v_line_amt := round(v_record.amount - v_allocated, 2);
                ELSIF v_alloc_sum > 0 THEN
                    v_line_amt := round(v_record.amount * (v_raw_amt / v_alloc_sum), 2);
                    v_allocated := v_allocated + v_line_amt;
                ELSE
                    v_line_amt := round(v_record.amount / v_alloc_count, 2);
                    v_allocated := v_allocated + v_line_amt;
                END IF;

                IF v_line_amt > 0 THEN
                    INSERT INTO public.journal_lines (header_id, account_id, project_id, job_order_id, debit, credit, partner_id, notes)
                    VALUES (
                        v_header_id,
                        v_record.partner_acc_id,
                        v_proj_id,
                        v_jo_id,
                        0,
                        v_line_amt,
                        v_record.partner_id,
                        CASE WHEN v_order_no IS NOT NULL THEN 'سداد من الحساب - أمر شغل ' || v_order_no ELSE 'سداد من الحساب' END
                    );
                END IF;
            END LOOP;
        ELSE
            INSERT INTO public.journal_lines (header_id, account_id, project_id, job_order_id, debit, credit, partner_id, notes)
            VALUES (
                v_header_id,
                v_record.partner_acc_id,
                CASE WHEN cardinality(v_record.project_ids) = 1 THEN v_record.project_ids[1] ELSE NULL END,
                v_record.job_order_id,
                0,
                v_record.amount,
                v_record.partner_id,
                'سداد من الحساب'
            );
        END IF;

        UPDATE public.receipt_vouchers SET status = 'معتمد' WHERE id = v_record.id;
    END LOOP;
END;
$$;

-- Update job_order_ledger_view so multi-job-order receipts appear on every linked job order's ledger with its allocated amount,
-- preserving all existing columns (source_id, job_order_id, trans_date, trans_type, trans_desc, qty, amount) and branches.
CREATE OR REPLACE VIEW public.job_order_ledger_view WITH (security_invoker = true) AS
 SELECT l.id AS source_id,
    l.job_order_id,
    l.work_date AS trans_date,
    'يوميات عمالة'::text AS trans_type,
    (
      'العامل: '::text || COALESCE(l.worker_name, 'غير محدد'::text) ||
      ' ('::text || COALESCE(NULLIF(l.skill_level, ''), 'عامل'::text) || ')'::text ||
      ' | اليومية: '::text || COALESCE(l.daily_wage::text, '0'::text) ||
      ' | بند: '::text || COALESCE(b.work_item, l.work_item, 'غير محدد'::text)
    ) AS trans_desc,
    COALESCE(l.attendance_value, 1)::numeric AS qty,
    (COALESCE(l.attendance_value, 1) * COALESCE(l.daily_wage, 0))::numeric AS amount
   FROM public.labor_daily_logs l
     LEFT JOIN public.job_orders jo ON l.job_order_id = jo.id
     LEFT JOIN public.boq_budget b ON jo.boq_budget_id = b.id
     LEFT JOIN public.boq_items bi ON b.boq_item_id = bi.id
  WHERE l.job_order_id IS NOT NULL
UNION ALL
 SELECT mil.id AS source_id,
    mil.job_order_id,
    mi.issue_date AS trans_date,
    'خامات مصروفة'::text AS trans_type,
    'صرف خامات: '::text || COALESCE(mil.item_name, 'غير محدد'::character varying)::text AS trans_desc,
    mil.quantity AS qty,
    mil.total_price AS amount
   FROM public.material_issue_lines mil
     JOIN public.material_issues mi ON mil.issue_id = mi.id
  WHERE mil.job_order_id IS NOT NULL
UNION ALL
 SELECT e.id AS source_id,
    e.job_order_id,
    e.exp_date AS trans_date,
    'مصروفات نثرية'::text AS trans_type,
    COALESCE(e.description, e.main_category) AS trans_desc,
    1::numeric AS qty,
    e.total_price AS amount
   FROM public.expenses e
  WHERE e.job_order_id IS NOT NULL AND NOT COALESCE(e.is_deleted, false)
UNION ALL
 SELECT sc.id AS source_id,
    COALESCE(sc.job_order_id, ca.job_order_id) AS job_order_id,
    sc.date AS trans_date,
    'دفعات مقاولين'::text AS trans_type,
    (
      'مستخلص مقاول باطن رقم '::text || COALESCE(sc.claim_number, ''::text) ||
      ' - المقاول: '::text || COALESCE(p.name, 'مقاول باطن'::text) ||
      ' ('::text || COALESCE(sc.status, 'معتمد'::text) || ')'::text
    ) AS trans_desc,
    COALESCE(ca.assigned_qty, 1)::numeric AS qty,
    COALESCE(sc.net_amount, 0)::numeric AS amount
   FROM public.sub_claims sc
     LEFT JOIN public.partners p ON sc.contractor_id = p.id
     LEFT JOIN LATERAL (
       SELECT c.job_order_id, c.assigned_qty
       FROM public.contractor_assignments c
       WHERE c.claim_id = sc.id AND c.job_order_id IS NOT NULL
       LIMIT 1
     ) ca ON true
  WHERE COALESCE(sc.job_order_id, ca.job_order_id) IS NOT NULL
    AND COALESCE(sc.is_posted, false) = true
UNION ALL
 SELECT v.id AS source_id,
    v.job_order_id,
    v.date AS trans_date,
    'جزاءات'::text AS trans_type,
    ((COALESCE(v.violation_type, 'جزاء'::text) || ': '::text) || COALESCE(v.emp_name, 'غير محدد'::text)) || COALESCE(' - '::text || v.reason, ''::text) AS trans_desc,
    1::numeric AS qty,
    v.amount
   FROM public.violations v
  WHERE v.job_order_id IS NOT NULL AND NOT COALESCE(v.is_deleted, false)
UNION ALL
 SELECT inv.id AS source_id,
    NULLIF(line.value ->> 'job_order_id'::text, ''::text)::uuid AS job_order_id,
    inv.date AS trans_date,
    'فواتير'::text AS trans_type,
    (('فاتورة '::text || COALESCE(inv.invoice_number, ''::character varying)::text) || ': '::text) || COALESCE(line.value ->> 'description'::text, ''::text) AS trans_desc,
    rawasi_private.safe_numeric(line.value ->> 'quantity'::text) AS qty,
    rawasi_private.invoice_line_total(line.value) AS amount
   FROM public.invoices inv
     CROSS JOIN LATERAL jsonb_array_elements(rawasi_private.json_array_or_empty(inv.lines_data)) line(value)
  WHERE NULLIF(line.value ->> 'job_order_id'::text, ''::text) IS NOT NULL
UNION ALL
 SELECT r.id AS source_id,
    NULLIF(alloc.value ->> 'job_order_id'::text, ''::text)::uuid AS job_order_id,
    r.date AS trans_date,
    'سندات قبض'::text AS trans_type,
    ('سند قبض '::text || COALESCE(r.receipt_number, ''::character varying)::text) || COALESCE(' - '::text || r.notes, ''::text) AS trans_desc,
    1::numeric AS qty,
    COALESCE(rawasi_private.safe_numeric(alloc.value ->> 'amount'::text), 0) AS amount
   FROM public.receipt_vouchers r
     CROSS JOIN LATERAL jsonb_array_elements(rawasi_private.json_array_or_empty(r.job_order_allocations)) alloc(value)
  WHERE jsonb_array_length(rawasi_private.json_array_or_empty(r.job_order_allocations)) > 0
    AND NULLIF(alloc.value ->> 'job_order_id'::text, ''::text) IS NOT NULL
UNION ALL
 SELECT r.id AS source_id,
    r.job_order_id,
    r.date AS trans_date,
    'سندات قبض'::text AS trans_type,
    ('سند قبض '::text || COALESCE(r.receipt_number, ''::character varying)::text) || COALESCE(' - '::text || r.notes, ''::text) AS trans_desc,
    1::numeric AS qty,
    r.amount
   FROM public.receipt_vouchers r
  WHERE jsonb_array_length(rawasi_private.json_array_or_empty(r.job_order_allocations)) = 0
    AND r.job_order_id IS NOT NULL;

NOTIFY pgrst, 'reload schema';
COMMIT;
