-- Calculate invoice taxable_amount and VAT AFTER deducting customer materials (217).
-- Double-entry stays 100% balanced:
--   Line entries: DR 123 (AR) = line.base + line.tax - line.retention
--                 DR 124 (Retention) = line.retention
--                 CR 41 (Revenue) = line.base
--                 CR 215 (VAT) = line.tax  [SUM(line.tax) = round((SUM(line.base) - materials_total) * 0.15, 2)]
--   Materials:    DR 217 (Customer Materials) = application_amount
--                 CR 123 (AR) = application_amount
--   Net AR (123) = (SUM(line.base) - materials_total) + SUM(line.tax) - SUM(line.retention) = invoice.total_amount.

BEGIN;
SET LOCAL lock_timeout = '10s';

DROP FUNCTION IF EXISTS public.preview_invoice_work_order_lines(jsonb, boolean);
DROP FUNCTION IF EXISTS rawasi_private.invoice_line_calculation(uuid, jsonb, boolean);

CREATE OR REPLACE FUNCTION rawasi_private.invoice_line_calculation(
  p_company uuid,
  p_lines jsonb,
  p_skip_tax boolean,
  p_materials_discount numeric DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item jsonb;
  order_row public.job_orders%ROWTYPE;
  order_id uuid;
  qty numeric;
  price numeric;
  line_base numeric;
  line_retention numeric;
  line_materials numeric;
  line_taxable numeric;
  totals_base numeric := 0;
  totals_retention numeric := 0;
  clean_materials numeric := round(coalesce(p_materials_discount, 0), 2);
  taxable_total numeric := 0;
  totals_tax numeric := 0;
  allocated_materials numeric := 0;
  allocated_tax numeric := 0;
  line_tax numeric := 0;
  line_count integer := 0;
  idx integer := 0;
  raw_lines jsonb := '[]'::jsonb;
  lines jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR p_lines = '[]'::jsonb THEN
    RAISE EXCEPTION 'أضف بند فاتورة واحد على الأقل' USING ERRCODE = '23514';
  END IF;
  IF clean_materials < 0 OR clean_materials::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'خصم خامات العميل لازم يكون صفر أو أكبر' USING ERRCODE = '23514';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
    order_id := nullif(item->>'job_order_id','')::uuid;
    SELECT * INTO order_row FROM public.job_orders WHERE id = order_id AND company_id = p_company;
    IF NOT FOUND OR order_row.project_id IS NULL THEN
      RAISE EXCEPTION 'كل بند يحتاج أمر شغل مرتبط بمشروع في الشركة المفتوحة' USING ERRCODE = '23503';
    END IF;
    IF order_row.retention_percent IS NULL THEN
      RAISE EXCEPTION 'حدّد نسبة ضمان الأعمال في أمر الشغل % أولاً (اكتب صفر لو مفيش ضمان)', order_row.order_number
        USING ERRCODE = '23514';
    END IF;

    qty := nullif(item->>'quantity','')::numeric;
    price := nullif(item->>'unit_price','')::numeric;
    IF qty IS NULL OR price IS NULL OR qty <= 0 OR price <= 0
      OR qty::text IN ('NaN','Infinity','-Infinity') OR price::text IN ('NaN','Infinity','-Infinity')
      OR nullif(btrim(item->>'description'),'') IS NULL THEN
      RAISE EXCEPTION 'كل بند يحتاج بيان وكمية وسعر صحيحين' USING ERRCODE = '23514';
    END IF;

    line_base := round(qty * price, 2);
    IF line_base <= 0 THEN RAISE EXCEPTION 'قيمة بند الفاتورة أقل من هللة' USING ERRCODE = '23514'; END IF;
    totals_base := totals_base + line_base;
    line_count := line_count + 1;

    raw_lines := raw_lines || jsonb_build_array(item || jsonb_build_object(
      'project_id', order_row.project_id,
      'order_number', order_row.order_number,
      'total_price', line_base,
      'base_amount', line_base,
      'retention_percent', order_row.retention_percent
    ));
  END LOOP;

  IF clean_materials > totals_base THEN
    RAISE EXCEPTION 'خصم خامات العميل لا يمكن أن يتجاوز إجمالي الأعمال' USING ERRCODE = '23514';
  END IF;

  taxable_total := round(totals_base - clean_materials, 2);
  totals_tax := CASE WHEN p_skip_tax IS TRUE THEN 0 ELSE round(taxable_total * 0.15, 2) END;

  FOR item IN SELECT value FROM jsonb_array_elements(raw_lines) LOOP
    idx := idx + 1;
    line_base := (item->>'base_amount')::numeric;
    IF clean_materials = 0 THEN
      line_materials := 0;
    ELSIF idx = line_count THEN
      line_materials := round(clean_materials - allocated_materials, 2);
    ELSE
      line_materials := round(clean_materials * (line_base / totals_base), 2);
      allocated_materials := allocated_materials + line_materials;
    END IF;
    line_taxable := GREATEST(0, round(line_base - line_materials, 2));
    line_retention := round(line_taxable * (item->>'retention_percent')::numeric / 100, 2);
    totals_retention := totals_retention + line_retention;

    IF p_skip_tax IS TRUE OR totals_tax = 0 THEN
      line_tax := 0;
    ELSIF idx = line_count THEN
      line_tax := round(totals_tax - allocated_tax, 2);
    ELSE
      line_tax := round(totals_tax * (line_base / totals_base), 2);
      allocated_tax := allocated_tax + line_tax;
    END IF;

    lines := lines || jsonb_build_array(item || jsonb_build_object(
      'taxable_amount', line_taxable,
      'tax_amount', line_tax,
      'retention_amount', line_retention,
      'receivable_amount', line_base + line_tax - line_retention
    ));
  END LOOP;

  RETURN jsonb_build_object(
    'lines', lines,
    'line_total', totals_base,
    'materials_discount', clean_materials,
    'taxable_amount', taxable_total,
    'tax_amount', totals_tax,
    'guarantee_amount', totals_retention,
    'receivable_before_materials', totals_base + totals_tax - totals_retention,
    'net_total', taxable_total + totals_tax - totals_retention
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_invoice_work_order_lines(
  p_lines jsonb,
  p_skip_tax boolean,
  p_materials_discount numeric DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE company uuid := rawasi_private.current_company_id();
BEGIN
  IF auth.uid() IS NULL OR company IS NULL OR NOT rawasi_private.can_access('invoices','view') THEN
    RAISE EXCEPTION 'لا توجد صلاحية لحساب بنود الفاتورة' USING ERRCODE = '42501';
  END IF;
  RETURN rawasi_private.invoice_line_calculation(company, p_lines, p_skip_tax, p_materials_discount);
END;
$$;

CREATE OR REPLACE FUNCTION rawasi_private.post_invoice_lines_scoped(p_ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  company uuid := rawasi_private.current_company_id();
  invoice public.invoices%ROWTYPE;
  calculation jsonb;
  ar_account uuid;
  revenue_account uuid;
  retention_account uuid;
  vat_account uuid;
  materials_account uuid;
  header uuid;
  line jsonb;
  idx integer;
  application jsonb;
  receipt public.material_receipts%ROWTYPE;
  application_amount numeric;
  posted_217 numeric;
  previously_applied numeric;
  materials_total numeric;
  source_note text;
BEGIN
  IF auth.uid() IS NULL OR company IS NULL OR NOT rawasi_private.user_in_company(company)
    OR NOT rawasi_private.can_access('invoices','post') THEN
    RAISE EXCEPTION 'لا توجد صلاحية لترحيل الفواتير' USING ERRCODE = '42501';
  END IF;
  IF coalesce(cardinality(p_ids),0) = 0 OR array_position(p_ids,NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'حدد فواتير صحيحة' USING ERRCODE = '23514';
  END IF;

  PERFORM i.id FROM public.invoices i WHERE i.company_id = company AND i.id = ANY(p_ids) ORDER BY i.id FOR UPDATE;
  IF EXISTS (SELECT FROM unnest(p_ids) selected(id) WHERE NOT EXISTS (
    SELECT FROM public.invoices i WHERE i.id = selected.id AND i.company_id = company
  )) THEN RAISE EXCEPTION 'الفاتورة غير موجودة في الشركة المفتوحة' USING ERRCODE = '42501'; END IF;

  PERFORM r.id FROM public.material_receipts r
  WHERE r.company_id = company AND r.id IN (
    SELECT (x->>'receipt_id')::uuid FROM public.invoices i
    CROSS JOIN LATERAL jsonb_array_elements(i.customer_materials) x
    WHERE i.company_id = company AND i.id = ANY(p_ids) AND i.line_accounting
  ) ORDER BY r.id FOR UPDATE;

  FOR invoice IN SELECT i.* FROM public.invoices i WHERE i.company_id = company AND i.id = ANY(p_ids) ORDER BY i.id LOOP
    IF invoice.status IN ('posted','مرحل','معتمد') THEN CONTINUE; END IF;
    IF NOT invoice.line_accounting THEN
      PERFORM rawasi_private.post_legacy_invoices(ARRAY[invoice.id]);
      CONTINUE;
    END IF;

    IF invoice.partner_id IS NULL THEN RAISE EXCEPTION 'اختار عميل للفاتورة' USING ERRCODE = '23514'; END IF;
    PERFORM j.id FROM public.job_orders j
    WHERE j.company_id = company AND j.id IN (
      SELECT (x->>'job_order_id')::uuid FROM jsonb_array_elements(invoice.lines_data) x
    ) ORDER BY j.id FOR SHARE;

    SELECT id INTO ar_account FROM public.accounts
    WHERE id = invoice.debit_account_id AND company_id = company AND is_transactional;
    SELECT id INTO revenue_account FROM public.accounts
    WHERE id = invoice.credit_account_id AND company_id = company AND is_transactional;
    IF ar_account IS NULL OR revenue_account IS NULL OR ar_account = revenue_account THEN
      RAISE EXCEPTION 'اختار حساب عميل وحساب إيراد مختلفين من دليل الشركة' USING ERRCODE = '23514';
    END IF;

    materials_account := NULL;
    materials_total := 0;
    IF invoice.customer_materials <> '[]'::jsonb THEN
      IF NOT rawasi_private.can_access('materials','view') OR NOT rawasi_private.can_access('journal','view') THEN
        RAISE EXCEPTION 'يلزم إذن عرض الخامات والقيود لتسوية رصيد خامات العميل' USING ERRCODE = '42501';
      END IF;
      materials_account := rawasi_private.require_company_account('217');
      IF (SELECT count(DISTINCT (x->>'receipt_id')::uuid) FROM jsonb_array_elements(invoice.customer_materials) x)
        <> jsonb_array_length(invoice.customer_materials) THEN
        RAISE EXCEPTION 'سند الخامات لازم يظهر مرة واحدة في الفاتورة' USING ERRCODE = '23514';
      END IF;
    END IF;

    FOR application IN SELECT value FROM jsonb_array_elements(invoice.customer_materials) LOOP
      application_amount := (application->>'amount')::numeric;
      IF application_amount IS NULL OR application_amount <= 0
        OR application_amount::text IN ('NaN','Infinity','-Infinity') OR application_amount <> round(application_amount,2) THEN
        RAISE EXCEPTION 'مبلغ تسوية الخامات لازم يكون أكبر من صفر وبحد أقصى منزلتين' USING ERRCODE = '23514';
      END IF;

      SELECT * INTO receipt FROM public.material_receipts r
      WHERE r.id = (application->>'receipt_id')::uuid AND r.company_id = company AND r.is_posted
        AND r.receipt_type = 'توريد عميل' AND r.supplier_id = invoice.partner_id AND r.receipt_date <= invoice.date
        AND EXISTS (SELECT FROM jsonb_array_elements(invoice.lines_data) x WHERE x->>'job_order_id' = r.job_order_id::text);
      IF NOT FOUND THEN RAISE EXCEPTION 'سند الخامات غير مرحّل أو غير مرتبط بنفس العميل وأمر الشغل' USING ERRCODE = '23514'; END IF;

      PERFORM 1 FROM public.journal_headers h WHERE h.id = receipt.jv_id AND h.company_id = company
        AND h.reference_id = receipt.id AND h.v_type = 'inventory' AND h.status IN ('posted','مرحل','معتمد') FOR NO KEY UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'قيد استلام الخامات غير مرحّل' USING ERRCODE = '23514'; END IF;

      SELECT coalesce(sum(l.credit - l.debit),0) INTO posted_217
      FROM public.journal_lines l WHERE l.header_id = receipt.jv_id AND l.company_id = company
        AND l.account_id = materials_account AND l.partner_id = receipt.supplier_id;
      previously_applied := rawasi_private.customer_material_net_applied(company, receipt.id);
      IF posted_217 <> receipt.total_amount OR application_amount > posted_217 - previously_applied THEN
        RAISE EXCEPTION 'رصيد سند الخامات % غير كافٍ أو مختلف عن القيد. راجع التسوية', receipt.receipt_number USING ERRCODE = '23514';
      END IF;
      materials_total := materials_total + application_amount;
    END LOOP;

    calculation := rawasi_private.invoice_line_calculation(company, invoice.lines_data, invoice.skip_zatca, materials_total);
    IF invoice.lines_data IS DISTINCT FROM calculation->'lines'
      OR invoice.taxable_amount IS DISTINCT FROM (calculation->>'taxable_amount')::numeric
      OR invoice.tax_amount IS DISTINCT FROM (calculation->>'tax_amount')::numeric
      OR invoice.guarantee_amount IS DISTINCT FROM (calculation->>'guarantee_amount')::numeric
      OR invoice.materials_discount IS DISTINCT FROM materials_total
      OR invoice.total_amount IS DISTINCT FROM (calculation->>'net_total')::numeric
      OR (calculation->>'net_total')::numeric < 0 THEN
      RAISE EXCEPTION 'بيانات أو نسب بنود الفاتورة أو خصم الخامات اتغيرت. افتح الفاتورة واحفظها بعد المراجعة قبل الترحيل'
        USING ERRCODE = '23514';
    END IF;

    retention_account := CASE WHEN invoice.guarantee_amount > 0 THEN rawasi_private.require_company_account('124') END;
    vat_account := CASE WHEN invoice.tax_amount > 0 THEN rawasi_private.require_company_account('215') END;

    UPDATE public.invoices SET guarantee_acc_id = retention_account, tax_acc_id = vat_account,
      materials_acc_id = materials_account
    WHERE id = invoice.id AND company_id = company;

    INSERT INTO public.journal_headers (company_id, entry_date, description, reference_id, v_type, status)
    VALUES (company, invoice.date, 'ترحيل فاتورة مبيعات رقم: ' || invoice.invoice_number, invoice.id, 'فاتورة مبيعات', 'posted')
    RETURNING id INTO header;

    idx := 0;
    FOR line IN SELECT value FROM jsonb_array_elements(calculation->'lines') LOOP
      idx := idx + 1;
      INSERT INTO public.invoice_posted_lines (company_id, invoice_id, journal_header_id, line_index, job_order_id, project_id,
        description, base_amount, tax_amount, retention_percent, retention_amount, receivable_amount)
      VALUES (company, invoice.id, header, idx, (line->>'job_order_id')::uuid, (line->>'project_id')::uuid,
        line->>'description', (line->>'base_amount')::numeric, (line->>'tax_amount')::numeric,
        (line->>'retention_percent')::numeric, (line->>'retention_amount')::numeric, (line->>'receivable_amount')::numeric);

      INSERT INTO public.journal_lines (company_id, header_id, account_id, project_id, job_order_id, partner_id, debit, credit, notes)
      SELECT company, header, entry.account_id, (line->>'project_id')::uuid, (line->>'job_order_id')::uuid,
        entry.partner_id, entry.debit, entry.credit, entry.note
      FROM (VALUES
        (ar_account, invoice.partner_id, (line->>'receivable_amount')::numeric, 0::numeric, 'استحقاق بند الفاتورة'),
        (retention_account, invoice.partner_id, (line->>'retention_amount')::numeric, 0::numeric, 'ضمان أعمال البند'),
        (revenue_account, NULL::uuid, 0::numeric, (line->>'base_amount')::numeric, 'إيراد بند الفاتورة'),
        (vat_account, NULL::uuid, 0::numeric, (line->>'tax_amount')::numeric, 'ضريبة بند الفاتورة')
      ) entry(account_id,partner_id,debit,credit,note)
      WHERE entry.debit > 0 OR entry.credit > 0;
    END LOOP;

    FOR application IN SELECT value FROM jsonb_array_elements(invoice.customer_materials) LOOP
      SELECT * INTO STRICT receipt FROM public.material_receipts r
      WHERE r.id = (application->>'receipt_id')::uuid AND r.company_id = company;
      application_amount := (application->>'amount')::numeric;
      source_note := 'تسوية خامات العميل – سند ' || receipt.receipt_number;
      INSERT INTO public.invoice_customer_material_applications
        (company_id,invoice_id,journal_header_id,receipt_id,receipt_journal_id,amount)
      VALUES (company,invoice.id,header,receipt.id,receipt.jv_id,application_amount);
      INSERT INTO public.journal_lines (company_id,header_id,account_id,project_id,job_order_id,partner_id,debit,credit,notes)
      VALUES (company,header,materials_account,receipt.project_id,receipt.job_order_id,invoice.partner_id,application_amount,0,source_note),
             (company,header,ar_account,receipt.project_id,receipt.job_order_id,invoice.partner_id,0,application_amount,source_note);
    END LOOP;

    UPDATE public.invoices SET status = 'معتمد' WHERE id = invoice.id AND company_id = company;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION rawasi_private.invoice_line_calculation(uuid, jsonb, boolean, numeric),
  public.preview_invoice_work_order_lines(jsonb, boolean, numeric)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION rawasi_private.invoice_line_calculation(uuid, jsonb, boolean, numeric),
  public.preview_invoice_work_order_lines(jsonb, boolean, numeric) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
