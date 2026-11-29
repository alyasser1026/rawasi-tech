-- Deploy the previous admin API before removing this RPC.
BEGIN;
DROP FUNCTION IF EXISTS public.admin_replace_user_company_assignments(uuid, jsonb);
NOTIFY pgrst, 'reload schema';
COMMIT;
