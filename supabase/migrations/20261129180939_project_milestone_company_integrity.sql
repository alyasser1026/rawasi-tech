-- Reproduce the production company-scoped policies and protect parent references.
-- No existing business data is rewritten. Preflight aborts on inconsistent rows.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $preflight$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.project_payment_milestones m
    LEFT JOIN public.projects p ON p.id = m.project_id
    LEFT JOIN public.receipt_vouchers r ON r.id = m.receipt_voucher_id
    WHERE m.company_id IS NULL OR m.company_id IS DISTINCT FROM p.company_id
      OR (m.receipt_voucher_id IS NOT NULL AND m.company_id IS DISTINCT FROM r.company_id)
  ) THEN
    RAISE EXCEPTION 'توجد دفعات مشاريع غير متطابقة الشركة؛ يلزم مراجعتها قبل تطبيق الحماية' USING ERRCODE = '23514';
  END IF;
END;
$preflight$;

ALTER TABLE public.project_payment_milestones
  ALTER COLUMN company_id SET DEFAULT rawasi_private.current_company_id(),
  ALTER COLUMN company_id SET NOT NULL;

DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.receipt_vouchers'::regclass AND conname = 'receipt_vouchers_id_company_key') THEN
    ALTER TABLE public.receipt_vouchers ADD CONSTRAINT receipt_vouchers_id_company_key UNIQUE (id, company_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.project_payment_milestones'::regclass AND conname = 'project_payment_milestones_company_fkey') THEN
    ALTER TABLE public.project_payment_milestones ADD CONSTRAINT project_payment_milestones_company_fkey
      FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE RESTRICT NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.project_payment_milestones'::regclass AND conname = 'project_payment_milestones_project_company_fkey') THEN
    ALTER TABLE public.project_payment_milestones ADD CONSTRAINT project_payment_milestones_project_company_fkey
      FOREIGN KEY (project_id, company_id) REFERENCES public.projects(id, company_id) ON DELETE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.project_payment_milestones'::regclass AND conname = 'project_payment_milestones_receipt_company_fkey') THEN
    ALTER TABLE public.project_payment_milestones ADD CONSTRAINT project_payment_milestones_receipt_company_fkey
      FOREIGN KEY (receipt_voucher_id, company_id) REFERENCES public.receipt_vouchers(id, company_id)
      ON DELETE SET NULL (receipt_voucher_id) NOT VALID;
  END IF;
END;
$constraints$;

ALTER TABLE public.project_payment_milestones VALIDATE CONSTRAINT project_payment_milestones_company_fkey;
ALTER TABLE public.project_payment_milestones VALIDATE CONSTRAINT project_payment_milestones_project_company_fkey;
ALTER TABLE public.project_payment_milestones VALIDATE CONSTRAINT project_payment_milestones_receipt_company_fkey;
CREATE INDEX IF NOT EXISTS project_payment_milestones_company_id_idx ON public.project_payment_milestones(company_id);

DROP TRIGGER IF EXISTS aa_stamp_company_id ON public.project_payment_milestones;
CREATE TRIGGER aa_stamp_company_id BEFORE INSERT OR UPDATE OF company_id ON public.project_payment_milestones
  FOR EACH ROW EXECUTE FUNCTION rawasi_private.stamp_company_id();

ALTER TABLE public.project_payment_milestones ENABLE ROW LEVEL SECURITY;
DO $policies$
DECLARE v_policy record;
BEGIN
  FOR v_policy IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'project_payment_milestones' LOOP
    EXECUTE format('DROP POLICY %I ON public.project_payment_milestones', v_policy.policyname);
  END LOOP;
END;
$policies$;

CREATE POLICY project_payment_milestones_select ON public.project_payment_milestones FOR SELECT TO authenticated
  USING (rawasi_private.can_access('projects', 'view') AND company_id = (SELECT rawasi_private.current_company_id()));
CREATE POLICY project_payment_milestones_insert ON public.project_payment_milestones FOR INSERT TO authenticated
  WITH CHECK ((rawasi_private.can_access('projects', 'create') OR rawasi_private.can_access('projects', 'edit')) AND company_id = (SELECT rawasi_private.current_company_id()));
CREATE POLICY project_payment_milestones_update ON public.project_payment_milestones FOR UPDATE TO authenticated
  USING (rawasi_private.can_access('projects', 'edit') AND company_id = (SELECT rawasi_private.current_company_id()))
  WITH CHECK (rawasi_private.can_access('projects', 'edit') AND company_id = (SELECT rawasi_private.current_company_id()));
CREATE POLICY project_payment_milestones_delete ON public.project_payment_milestones FOR DELETE TO authenticated
  USING ((rawasi_private.can_access('projects', 'delete') OR rawasi_private.can_access('projects', 'edit')) AND company_id = (SELECT rawasi_private.current_company_id()));

REVOKE ALL ON public.project_payment_milestones FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_payment_milestones TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
