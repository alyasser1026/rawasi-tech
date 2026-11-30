BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_companies' AND column_name='permissions') THEN
  ALTER TABLE public.user_companies ADD COLUMN permissions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(permissions)='object');
  -- One-time migration snapshot, never a runtime inheritance relationship.
  UPDATE public.user_companies u SET permissions=CASE WHEN jsonb_typeof(p.permissions)='object' THEN p.permissions ELSE '{}'::jsonb END FROM public.profiles p WHERE p.id=u.user_id;
 END IF;
END $$;
CREATE OR REPLACE FUNCTION rawasi_private.can_access(module_name text,action_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND coalesce(p.is_active,true) AND (
 p.is_admin OR p.role IN('admin','super_admin') OR EXISTS(
 SELECT 1 FROM public.user_companies u WHERE u.user_id=p.id AND u.company_id=rawasi_private.current_company_id() AND u.is_active
 AND CASE WHEN jsonb_typeof(coalesce(u.permissions->module_name,u.permissions->CASE module_name WHEN 'boqbudget' THEN 'boq_budget' WHEN 'costallocation' THEN 'cost_allocation' ELSE module_name END))='array'
 THEN coalesce(u.permissions->module_name,u.permissions->CASE module_name WHEN 'boqbudget' THEN 'boq_budget' WHEN 'costallocation' THEN 'cost_allocation' ELSE module_name END)?action_name
 ELSE coalesce(u.permissions->module_name,u.permissions->CASE module_name WHEN 'boqbudget' THEN 'boq_budget' WHEN 'costallocation' THEN 'cost_allocation' ELSE module_name END)->action_name='true'::jsonb END)));
$$;
CREATE OR REPLACE FUNCTION public.get_my_company_permissions() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid:=rawasi_private.current_company_id(); p jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND coalesce(is_active,true)) THEN RAISE insufficient_privilege; END IF;
 SELECT permissions INTO p FROM public.user_companies WHERE user_id=auth.uid() AND company_id=c AND is_active;
 RETURN jsonb_build_object('company_id',c,'permissions',coalesce(p,'{}'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.get_my_company_permissions() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.get_my_company_permissions() TO authenticated;
CREATE TABLE IF NOT EXISTS public.accounting_periods(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies(id),
 starts_on date NOT NULL, ends_on date NOT NULL, status text NOT NULL DEFAULT 'open' CHECK(status IN('open','closed')),
 reason text NOT NULL, closed_by uuid REFERENCES auth.users(id),closed_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now(), CHECK(starts_on<=ends_on), UNIQUE(company_id,starts_on,ends_on)
);
CREATE TABLE IF NOT EXISTS public.accounting_period_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),period_id uuid NOT NULL REFERENCES public.accounting_periods(id),company_id uuid NOT NULL REFERENCES public.companies(id),
 action text NOT NULL CHECK(action IN('close','reopen')),reason text NOT NULL,actor_id uuid NOT NULL REFERENCES auth.users(id),created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_period_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS periods_read ON public.accounting_periods;
CREATE POLICY periods_read ON public.accounting_periods FOR SELECT TO authenticated USING(company_id=rawasi_private.current_company_id() AND rawasi_private.can_access('settings','view'));
DROP POLICY IF EXISTS period_events_read ON public.accounting_period_events;
CREATE POLICY period_events_read ON public.accounting_period_events FOR SELECT TO authenticated USING(company_id=rawasi_private.current_company_id() AND rawasi_private.can_access('settings','view'));
REVOKE ALL ON public.accounting_periods,public.accounting_period_events FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.accounting_periods,public.accounting_period_events TO authenticated;
CREATE INDEX IF NOT EXISTS accounting_periods_closed_lookup ON public.accounting_periods(company_id,starts_on,ends_on) WHERE status='closed';
CREATE OR REPLACE FUNCTION public.set_accounting_period(p_company_id uuid,p_starts_on date,p_ends_on date,p_closed boolean,p_reason text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE c uuid:=rawasi_private.current_company_id(); period_id uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND coalesce(is_active,true) AND (is_admin OR role IN('admin','super_admin'))) OR c IS NULL OR c IS DISTINCT FROM p_company_id THEN RAISE insufficient_privilege; END IF;
 IF p_starts_on IS NULL OR p_ends_on IS NULL OR p_starts_on>p_ends_on OR p_closed IS NULL OR length(btrim(coalesce(p_reason,''))) NOT BETWEEN 5 AND 1000 THEN RAISE EXCEPTION 'راجع الفترة واكتب سببًا واضحًا لا يقل عن خمسة أحرف'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(c::text,0));
 IF NOT p_closed AND NOT EXISTS(SELECT 1 FROM public.accounting_periods WHERE company_id=c AND starts_on=p_starts_on AND ends_on=p_ends_on) THEN RAISE EXCEPTION 'الفترة غير مسجلة؛ لا يمكن إعادة فتح فترة غير موجودة'; END IF;
 IF EXISTS(SELECT 1 FROM public.accounting_periods WHERE company_id=c AND starts_on<=p_ends_on AND ends_on>=p_starts_on AND (starts_on<>p_starts_on OR ends_on<>p_ends_on)) THEN RAISE EXCEPTION 'الفترة تتداخل مع فترة مسجلة'; END IF;
 INSERT INTO public.accounting_periods(company_id,starts_on,ends_on,status,reason,closed_by,closed_at)
 VALUES(c,p_starts_on,p_ends_on,CASE WHEN p_closed THEN 'closed' ELSE 'open' END,btrim(p_reason),CASE WHEN p_closed THEN auth.uid() END,CASE WHEN p_closed THEN now() END)
 ON CONFLICT(company_id,starts_on,ends_on) DO UPDATE SET status=excluded.status,reason=excluded.reason,closed_by=excluded.closed_by,closed_at=excluded.closed_at,updated_at=now() RETURNING id INTO period_id;
 INSERT INTO public.accounting_period_events(period_id,company_id,action,reason,actor_id) VALUES(period_id,c,CASE WHEN p_closed THEN 'close' ELSE 'reopen' END,btrim(p_reason),auth.uid());
 RETURN period_id;
END $$;
REVOKE ALL ON FUNCTION public.set_accounting_period(uuid,date,date,boolean,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_accounting_period(uuid,date,date,boolean,text) TO authenticated;
CREATE OR REPLACE FUNCTION rawasi_private.assert_open_period(c uuid,d date) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF c IS NULL OR d IS NULL THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(c::text,0));
 IF EXISTS(SELECT 1 FROM public.accounting_periods WHERE company_id=c AND status='closed' AND d BETWEEN starts_on AND ends_on) THEN RAISE EXCEPTION 'الفترة المحاسبية مقفلة؛ يلزم أن يعيد المدير فتحها قبل تعديل المستند' USING ERRCODE='23514'; END IF;
END $$;
REVOKE ALL ON FUNCTION rawasi_private.assert_open_period(uuid,date) FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION rawasi_private.guard_closed_period() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF TG_OP<>'INSERT' THEN r:=to_jsonb(OLD); PERFORM rawasi_private.assert_open_period(coalesce((r->>'company_id')::uuid,rawasi_private.current_company_id()),(r->>TG_ARGV[0])::date); END IF;
 IF TG_OP<>'DELETE' THEN r:=to_jsonb(NEW); PERFORM rawasi_private.assert_open_period(coalesce((r->>'company_id')::uuid,rawasi_private.current_company_id()),(r->>TG_ARGV[0])::date); END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DO $$ DECLARE t text; d text; BEGIN
 FOR t,d IN SELECT * FROM (VALUES('journal_headers','entry_date'),('invoices','date'),('supplier_invoices','invoice_date'),('payment_vouchers','date'),('receipt_vouchers','date'),('sub_claims','date'),('violations','date')) x(t,d) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS aa_closed_accounting_period ON public.%I',t);
  EXECUTE format('DROP TRIGGER IF EXISTS zz_closed_accounting_period ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_closed_accounting_period BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION rawasi_private.guard_closed_period(%L)',t,d);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION public.admin_replace_user_company_assignments(
  p_user_id uuid,
  p_assignments jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_assignment jsonb;
  v_default_ordinal bigint;
 v_previous jsonb;
BEGIN
  IF NOT (
    COALESCE((SELECT auth.jwt() ->> 'role') = 'service_role', false)
    OR ((SELECT auth.uid()) IS NOT NULL AND COALESCE(rawasi_private.is_admin(), false)
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND COALESCE(p.is_active, true)))
  ) THEN
    RAISE EXCEPTION 'تحديث عضويات الشركات متاح لمدير النظام فقط' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR jsonb_typeof(p_assignments) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'بيانات عضويات الشركات غير صالحة' USING ERRCODE = '22023';
  END IF;

  -- Serialize replacements for the same user, including an empty membership set.
  PERFORM 1 FROM auth.users WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'المستخدم غير موجود' USING ERRCODE = '23503';
  END IF;

  FOR v_assignment IN SELECT value FROM jsonb_array_elements(p_assignments) LOOP
    IF jsonb_typeof(v_assignment) IS DISTINCT FROM 'object'
      OR jsonb_typeof(v_assignment -> 'company_id') IS DISTINCT FROM 'string'
      OR btrim(v_assignment ->> 'company_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR COALESCE(v_assignment ->> 'role', '') NOT IN ('admin', 'member')
      OR (v_assignment ? 'permissions' AND jsonb_typeof(v_assignment -> 'permissions') IS DISTINCT FROM 'object')
      OR (v_assignment ? 'is_default' AND jsonb_typeof(v_assignment -> 'is_default') IS DISTINCT FROM 'boolean')
    THEN
      RAISE EXCEPTION 'بيانات عضويات الشركات غير صالحة' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF (SELECT count(*) <> count(DISTINCT (value ->> 'company_id')::uuid)
      FROM jsonb_array_elements(p_assignments)) THEN
    RAISE EXCEPTION 'لا يمكن تكرار الشركة في عضويات المستخدم' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_assignments) AS a
    WHERE NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = (a.value ->> 'company_id')::uuid)
  ) THEN
    RAISE EXCEPTION 'إحدى الشركات المحددة غير موجودة' USING ERRCODE = '23503';
  END IF;

  -- Preserve the editor's first-default / first-row normalization.
  SELECT COALESCE(min(ordinality) FILTER (WHERE COALESCE((value ->> 'is_default')::boolean, false)), 1)
    INTO v_default_ordinal
  FROM jsonb_array_elements(p_assignments) WITH ORDINALITY;

  SELECT coalesce(jsonb_object_agg(company_id::text,permissions),'{}'::jsonb) INTO v_previous FROM public.user_companies WHERE user_id=p_user_id;
  DELETE FROM public.user_companies WHERE user_id = p_user_id;
  INSERT INTO public.user_companies (user_id, company_id, role, is_active, is_default, permissions)
  SELECT p_user_id, (value ->> 'company_id')::uuid, value ->> 'role', true,
         ordinality = v_default_ordinal, coalesce(value -> 'permissions',v_previous -> (value ->> 'company_id'),'{}'::jsonb)
  FROM jsonb_array_elements(p_assignments) WITH ORDINALITY;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb) TO authenticated, service_role;
COMMENT ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb)
  IS 'Platform-admin-only atomic membership replacement; validation failures preserve all existing assignments.';


CREATE OR REPLACE FUNCTION rawasi_private.guard_closed_journal_line() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE h record;
BEGIN
 IF TG_OP<>'INSERT' THEN SELECT company_id,entry_date INTO h FROM public.journal_headers WHERE id=OLD.header_id; IF FOUND THEN PERFORM rawasi_private.assert_open_period(h.company_id,h.entry_date); END IF; END IF;
 IF TG_OP<>'DELETE' THEN SELECT company_id,entry_date INTO h FROM public.journal_headers WHERE id=NEW.header_id; IF FOUND THEN PERFORM rawasi_private.assert_open_period(h.company_id,h.entry_date); END IF; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DROP TRIGGER IF EXISTS aa_closed_accounting_period ON public.journal_lines;
DROP TRIGGER IF EXISTS zz_closed_accounting_period ON public.journal_lines;
CREATE TRIGGER zz_closed_accounting_period BEFORE INSERT OR UPDATE OR DELETE ON public.journal_lines FOR EACH ROW EXECUTE FUNCTION rawasi_private.guard_closed_journal_line();

REVOKE ALL ON FUNCTION rawasi_private.guard_closed_period(),rawasi_private.guard_closed_journal_line() FROM PUBLIC,anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
