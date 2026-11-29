-- Run only after fixtures/system_integrity_schema.sql and both new migrations.
BEGIN;
DO $guard$ BEGIN
  IF current_database() <> 'phi_integrity_test' THEN RAISE EXCEPTION 'Local fixture database required'; END IF;
END $guard$;

INSERT INTO auth.users(id) VALUES
 ('00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000003');
INSERT INTO public.profiles(id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','super_admin'),
 ('00000000-0000-0000-0000-000000000002','project_editor'),
 ('00000000-0000-0000-0000-000000000003','client');
INSERT INTO public.companies(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002');
INSERT INTO public.user_companies(user_id,company_id,role,is_default) VALUES
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','member',true);

SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000001"}',true);
DO $memberships$
DECLARE v_before jsonb; v_after jsonb; v_blocked boolean; v_payload jsonb;
BEGIN
  IF has_function_privilege('anon','public.admin_replace_user_company_assignments(uuid,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous RPC access';
  END IF;
  PERFORM public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002',
    '[{"company_id":"10000000-0000-0000-0000-000000000001","role":"member","is_default":false},{"company_id":"10000000-0000-0000-0000-000000000002","role":"admin","is_default":false}]');
  IF (SELECT count(*) FROM public.user_companies WHERE user_id='00000000-0000-0000-0000-000000000002')<>2
    OR NOT EXISTS(SELECT 1 FROM public.user_companies WHERE user_id='00000000-0000-0000-0000-000000000002' AND company_id='10000000-0000-0000-0000-000000000001' AND is_default)
  THEN RAISE EXCEPTION 'Valid replacement/default normalization failed'; END IF;
  SELECT jsonb_agg(to_jsonb(u) ORDER BY company_id) INTO v_before FROM public.user_companies u WHERE user_id='00000000-0000-0000-0000-000000000002';
  FOREACH v_payload IN ARRAY ARRAY[
    '{}'::jsonb,
    '[{"company_id":"bad","role":"member"}]'::jsonb,
    '[{"company_id":"10000000-0000-0000-0000-000000000001","role":"owner"}]'::jsonb,
    '[{"company_id":"10000000-0000-0000-0000-000000000001","role":"member"},{"company_id":"10000000-0000-0000-0000-000000000001","role":"member"}]'::jsonb,
    '[{"company_id":"10000000-0000-0000-0000-000000000099","role":"member"}]'::jsonb
  ] LOOP
    v_blocked:=false;
    BEGIN PERFORM public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002',v_payload);
    EXCEPTION WHEN invalid_parameter_value OR foreign_key_violation THEN v_blocked:=true; END;
    SELECT jsonb_agg(to_jsonb(u) ORDER BY company_id) INTO v_after FROM public.user_companies u WHERE user_id='00000000-0000-0000-0000-000000000002';
    IF NOT v_blocked OR v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Invalid payload altered existing memberships'; END IF;
  END LOOP;
END;
$memberships$;

-- Force a failure during INSERT, after the function's DELETE: verify atomicity.
CREATE FUNCTION public.test_reject_membership() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE check_violation; END $$;
CREATE TRIGGER test_reject_membership BEFORE INSERT ON public.user_companies FOR EACH ROW EXECUTE FUNCTION public.test_reject_membership();
DO $atomic$
DECLARE v_before jsonb; v_after jsonb; v_blocked boolean:=false;
BEGIN
  SELECT jsonb_agg(to_jsonb(u) ORDER BY company_id) INTO v_before FROM public.user_companies u WHERE user_id='00000000-0000-0000-0000-000000000002';
  BEGIN PERFORM public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002','[{"company_id":"10000000-0000-0000-0000-000000000001","role":"member"}]');
  EXCEPTION WHEN check_violation THEN v_blocked:=true; END;
  SELECT jsonb_agg(to_jsonb(u) ORDER BY company_id) INTO v_after FROM public.user_companies u WHERE user_id='00000000-0000-0000-0000-000000000002';
  IF NOT v_blocked OR v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'Insertion failure lost memberships'; END IF;
END $atomic$;
DROP TRIGGER test_reject_membership ON public.user_companies;
DROP FUNCTION public.test_reject_membership();

UPDATE public.profiles SET is_active=false WHERE id='00000000-0000-0000-0000-000000000001';
DO $$ DECLARE blocked boolean:=false; BEGIN
  BEGIN PERFORM public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002','[]');
  EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Inactive administrator changed memberships'; END IF;
END $$;
UPDATE public.profiles SET is_active=true WHERE id='00000000-0000-0000-0000-000000000001';

SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000003"}',true);
DO $$ DECLARE blocked boolean:=false; BEGIN
  BEGIN PERFORM public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002','[]');
  EXCEPTION WHEN insufficient_privilege THEN blocked:=true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Client changed memberships'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SELECT public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000003','[]');

INSERT INTO public.projects(id,company_id) VALUES
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');
INSERT INTO public.receipt_vouchers(id,company_id) VALUES
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000002"}',true);
SELECT set_config('app.company_id','10000000-0000-0000-0000-000000000001',true);
SET LOCAL ROLE authenticated;
INSERT INTO public.project_payment_milestones(id,project_id,title,receipt_voucher_id) VALUES
 ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','TEST own company','30000000-0000-0000-0000-000000000001');
DO $milestones$
DECLARE v_blocked boolean;
BEGIN
  v_blocked:=false;
  BEGIN INSERT INTO public.project_payment_milestones(project_id,title) VALUES('20000000-0000-0000-0000-000000000002','TEST cross company project');
  EXCEPTION WHEN foreign_key_violation THEN v_blocked:=true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Cross-company project accepted'; END IF;
  v_blocked:=false;
  BEGIN UPDATE public.project_payment_milestones SET receipt_voucher_id='30000000-0000-0000-0000-000000000002' WHERE id='40000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN foreign_key_violation THEN v_blocked:=true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Cross-company receipt accepted'; END IF;
  v_blocked:=false;
  BEGIN UPDATE public.project_payment_milestones SET company_id='10000000-0000-0000-0000-000000000002' WHERE id='40000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN insufficient_privilege THEN v_blocked:=true; END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'Company reassignment accepted'; END IF;
END $milestones$;
SELECT set_config('app.company_id','10000000-0000-0000-0000-000000000002',true);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.project_payment_milestones) THEN RAISE EXCEPTION 'Other-company row exposed'; END IF;
END $$;
RESET ROLE;
DELETE FROM public.receipt_vouchers WHERE id='30000000-0000-0000-0000-000000000001';
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.project_payment_milestones WHERE id='40000000-0000-0000-0000-000000000001' AND receipt_voucher_id IS NULL AND company_id='10000000-0000-0000-0000-000000000001') THEN
    RAISE EXCEPTION 'Receipt deletion changed company or removed milestone';
  END IF;
END $$;
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SELECT public.admin_replace_user_company_assignments('00000000-0000-0000-0000-000000000002','[]');
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.user_companies WHERE user_id='00000000-0000-0000-0000-000000000002') THEN
    RAISE EXCEPTION 'Explicit empty assignment did not clear memberships';
  END IF;
END $$;
ROLLBACK;
