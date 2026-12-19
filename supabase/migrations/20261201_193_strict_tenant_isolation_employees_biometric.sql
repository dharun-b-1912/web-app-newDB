-- ============================================================================
-- Migration 193: Strict Tenant Isolation for Employees, Biometric Devices,
--                Salary Assignments, Shifts, Departments, Designations, Payroll
-- ============================================================================
-- Replaces permissive `USING (true)` / `auth.uid() IS NOT NULL` policies
-- introduced during linter cleanup with strict, non-recursive organization_id
-- tenant isolation. Uses `user_profiles` / `organization_memberships` helpers
-- (never querying `employees` inside `employees` RLS, avoiding 42P17 recursion).
-- ============================================================================

-- 1. Safe SECURITY DEFINER helper for pre-login Employee ID / Mobile resolution
--    so `anon` never needs direct SELECT access on `public.employees`.
CREATE OR REPLACE FUNCTION public.resolve_login_email(p_identifier text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_clean text := trim(COALESCE(p_identifier, ''));
  v_digits text := regexp_replace(v_clean, '\D', '', 'g');
  v_email text;
BEGIN
  IF v_clean = '' THEN
    RETURN NULL;
  END IF;

  IF length(v_digits) >= 10 THEN
    SELECT work_email INTO v_email
    FROM public.employees
    WHERE (phone IS NOT NULL AND regexp_replace(phone, '\D', '', 'g') LIKE '%' || right(v_digits, 10))
       OR lower(employee_code) = lower(replace(v_clean, ' ', ''))
    LIMIT 1;
  ELSE
    SELECT work_email INTO v_email
    FROM public.employees
    WHERE lower(employee_code) = lower(replace(v_clean, ' ', ''))
    LIMIT 1;
  END IF;

  RETURN v_email;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_login_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_login_email(text) TO anon, authenticated, service_role;

-- 2. Enforce strict tenant isolation across all 7 exposed tables
DO $$
DECLARE
  t text;
  pol record;
  target_tables text[] := ARRAY[
    'employees',
    'biometric_devices',
    'employee_salary_assignments',
    'shifts',
    'departments',
    'designations',
    'payroll_runs'
  ];
BEGIN
  FOREACH t IN ARRAY target_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

    -- Drop all existing policies on target table to eliminate permissive leftovers
    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, t);
    END LOOP;

    -- Full access for Edge Functions / backend service_role
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
      t || '_service_role_all', t
    );

    -- Strict tenant-scoped SELECT for authenticated users & platform admins
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = public.current_org_id()
      );',
      t || '_tenant_select', t
    );

    -- Strict tenant-scoped INSERT
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = public.current_org_id()
      );',
      t || '_tenant_insert', t
    );

    -- Strict tenant-scoped UPDATE
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = public.current_org_id()
      ) WITH CHECK (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = public.current_org_id()
      );',
      t || '_tenant_update', t
    );

    -- Strict tenant-scoped DELETE
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = public.current_org_id()
      );',
      t || '_tenant_delete', t
    );
  END LOOP;
END $$;
