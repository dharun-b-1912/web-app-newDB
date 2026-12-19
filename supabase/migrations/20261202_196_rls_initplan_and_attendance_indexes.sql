-- ============================================================================
-- Migration 196: RLS InitPlan Optimization + Missing Attendance Index
-- ============================================================================
-- 1. Add (organization_id, attendance_date) index on attendance_punches for
--    instant date-scoped biometric & offline .dat lookups.
-- 2. Wrap is_platform_admin() and current_org_id() in (SELECT ...) inside RLS
--    policies on the 7 core tables so Postgres evaluates them once per query
--    (InitPlan) instead of once per row.
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_punches_org_att_date
  ON public.attendance_punches (organization_id, attendance_date);

DO $$
DECLARE
  t text;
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
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_tenant_select', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_tenant_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_tenant_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', t || '_tenant_delete', t);

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (
        (SELECT public.is_platform_admin())
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_select', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (
        (SELECT public.is_platform_admin())
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_insert', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (
        (SELECT public.is_platform_admin())
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      ) WITH CHECK (
        (SELECT public.is_platform_admin())
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_update', t
    );

    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (
        (SELECT public.is_platform_admin())
        OR organization_id IN (SELECT public.get_auth_user_org_ids())
        OR organization_id = (SELECT public.get_current_user_org_id())
        OR organization_id::text = (SELECT public.current_org_id())
      );',
      t || '_tenant_delete', t
    );
  END LOOP;
END $$;
