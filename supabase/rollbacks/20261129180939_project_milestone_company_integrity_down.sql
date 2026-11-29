-- Remove only the new relational guards. Retain the existing production RLS and
-- NOT NULL company scope; never restore the historical USING(true) policy.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS aa_stamp_company_id ON public.project_payment_milestones;
ALTER TABLE public.project_payment_milestones
  DROP CONSTRAINT IF EXISTS project_payment_milestones_receipt_company_fkey,
  DROP CONSTRAINT IF EXISTS project_payment_milestones_project_company_fkey,
  DROP CONSTRAINT IF EXISTS project_payment_milestones_company_fkey;
-- This unique key may be referenced by later migrations: deliberately retain it.
NOTIFY pgrst, 'reload schema';
COMMIT;
