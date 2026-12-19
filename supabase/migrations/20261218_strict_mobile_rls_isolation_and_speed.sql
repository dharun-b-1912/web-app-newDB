-- ============================================================================
-- Migration: Strict Multi-Tenant Mobile RLS Isolation & Query Speed Fix
-- ============================================================================
-- 1. Seals cross-tenant RLS leaks on user_profiles, work_locations, branches,
--    leave_requests, and employee_live_locations.
-- 2. Eliminates statement timeouts on attendance_daily & attendance_punches
--    using cached initplan (SELECT ...) RLS expressions and composite indexes.
-- ============================================================================

-- 0. Ensure RLS org-resolution helpers run as SECURITY DEFINER (prevents recursion on user_profiles)
ALTER FUNCTION public.get_auth_user_org_ids() SECURITY DEFINER SET search_path = public, pg_temp;
ALTER FUNCTION public.get_current_user_org_id() SECURITY DEFINER SET search_path = public, pg_temp;
ALTER FUNCTION public.get_current_user_profile_id() SECURITY DEFINER SET search_path = public, pg_temp;

-- Performance indexes for mobile attendance queries
CREATE INDEX IF NOT EXISTS idx_attendance_daily_org_date
  ON public.attendance_daily (organization_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_punches_org_date
  ON public.attendance_punches (organization_id, attendance_date DESC);

CREATE INDEX IF NOT EXISTS idx_user_profiles_auth_uid
  ON public.user_profiles (auth_user_id);

-- 1. Strict Tenant Isolation on user_profiles (no cross-org leakage)
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_profiles'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.user_profiles;', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY user_profiles_service_role_all
  ON public.user_profiles FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY user_profiles_self_or_tenant_select
  ON public.user_profiles FOR SELECT TO authenticated USING (
    auth_user_id = (SELECT auth.uid())
    OR public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
  );

CREATE POLICY user_profiles_self_update
  ON public.user_profiles FOR UPDATE TO authenticated USING (
    auth_user_id = (SELECT auth.uid())
    OR public.is_platform_admin()
  ) WITH CHECK (
    auth_user_id = (SELECT auth.uid())
    OR public.is_platform_admin()
  );

-- 2. Strict Tenant Isolation on leaked & slow mobile tables
DO $$
DECLARE
  t text;
  pol record;
  target_tables text[] := ARRAY[
    'work_locations',
    'branches',
    'leave_requests',
    'employee_live_locations',
    'attendance_daily',
    'attendance_punches'
  ];
BEGIN
  FOREACH t IN ARRAY target_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);

    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol.policyname, t);
    END LOOP;

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);',
      t || '_service_role_all', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_select', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_insert', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      ) WITH CHECK (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_update', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (
        public.is_platform_admin()
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_delete', t
    );
  END LOOP;
END $$;
