-- Replace a user's company memberships in one transaction. A failed validation or
-- insertion leaves every previous membership intact.
BEGIN;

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

  DELETE FROM public.user_companies WHERE user_id = p_user_id;
  INSERT INTO public.user_companies (user_id, company_id, role, is_active, is_default)
  SELECT p_user_id, (value ->> 'company_id')::uuid, value ->> 'role', true,
         ordinality = v_default_ordinal
  FROM jsonb_array_elements(p_assignments) WITH ORDINALITY;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb) TO authenticated, service_role;
COMMENT ON FUNCTION public.admin_replace_user_company_assignments(uuid, jsonb)
  IS 'Platform-admin-only atomic membership replacement; validation failures preserve all existing assignments.';

NOTIFY pgrst, 'reload schema';
COMMIT;
