-- LOCAL DISPOSABLE DATABASE ONLY. Never run against the application database.
DO $$ BEGIN
  IF current_database() <> 'phi_integrity_test' THEN
    RAISE EXCEPTION 'This fixture requires the disposable phi_integrity_test database';
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA rawasi_private;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users, role text, is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.companies(id uuid PRIMARY KEY, is_active boolean NOT NULL DEFAULT true);
CREATE TABLE public.user_companies(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  role text NOT NULL CHECK(role IN('admin','member')),
  is_active boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  UNIQUE(user_id,company_id)
);
CREATE UNIQUE INDEX user_companies_one_default ON public.user_companies(user_id) WHERE is_default;
CREATE TABLE public.projects(id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES public.companies, UNIQUE(id,company_id));
CREATE TABLE public.receipt_vouchers(id uuid PRIMARY KEY, company_id uuid NOT NULL REFERENCES public.companies);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb);
$$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(auth.jwt()->>'sub','')::uuid; $$;
CREATE FUNCTION rawasi_private.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN('admin','super_admin'));
$$;
CREATE FUNCTION rawasi_private.current_company_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT company_id FROM public.user_companies WHERE user_id=auth.uid() AND is_active
    AND company_id=NULLIF(current_setting('app.company_id',true),'')::uuid;
$$;
CREATE FUNCTION rawasi_private.can_access(text,text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role IN('admin','super_admin','project_editor'));
$$;
CREATE FUNCTION rawasi_private.stamp_company_id() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    NEW.company_id:=COALESCE(NEW.company_id,rawasi_private.current_company_id());
    IF NEW.company_id IS NULL THEN RAISE insufficient_privilege; END IF;
  ELSIF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE insufficient_privilege;
  END IF;
  RETURN NEW;
END $$;
GRANT USAGE ON SCHEMA auth,rawasi_private,public TO authenticated,anon,service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth,rawasi_private TO authenticated,anon,service_role;
