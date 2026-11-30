-- Only safe before company-specific grants diverge and after all periods are open.
-- Never delete the permission snapshots, periods or audit history.
BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM public.accounting_periods WHERE status='closed') THEN RAISE EXCEPTION 'أعد فتح الفترات صراحة قبل الرجوع؛ لن تُفتح تلقائيًا'; END IF;
 IF EXISTS(SELECT 1 FROM public.user_companies u JOIN public.profiles p ON p.id=u.user_id WHERE u.permissions IS DISTINCT FROM coalesce(p.permissions,'{}'::jsonb)) THEN RAISE EXCEPTION 'توجد صلاحيات شركات مستقلة؛ يلزم مراجعة واعتماد خطة رجوع لا توسع الصلاحيات'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_accounting_period(uuid,date,date,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['journal_headers','journal_lines','invoices','supplier_invoices','payment_vouchers','receipt_vouchers','sub_claims','violations'] LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS aa_closed_accounting_period ON public.%I',t);
  EXECUTE format('DROP TRIGGER IF EXISTS zz_closed_accounting_period ON public.%I',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION rawasi_private.can_access(module_name text,action_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND coalesce(p.is_active,true) AND
 (p.is_admin OR p.role IN('admin','super_admin') OR CASE WHEN jsonb_typeof(p.permissions->module_name)='array' THEN (p.permissions->module_name)?action_name ELSE p.permissions->module_name->>action_name='true' END));
$$;
NOTIFY pgrst,'reload schema';
COMMIT;
