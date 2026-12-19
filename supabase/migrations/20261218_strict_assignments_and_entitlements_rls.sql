-- ============================================================================
-- Migration: Strict Multi-Tenant RLS on Assignments & Addon Entitlements
-- ============================================================================
DO $$
DECLARE
  t text;
  pol record;
  target_tables text[] := ARRAY[
    'employee_shift_assignments',
    'employee_work_location_assignments',
    'organization_addon_entitlements'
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
  END LOOP;
END $$;
