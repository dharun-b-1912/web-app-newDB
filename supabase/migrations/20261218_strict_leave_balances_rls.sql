-- ============================================================================
-- Migration: Strict Multi-Tenant RLS on leave_balances
-- ============================================================================
ALTER TABLE public.leave_balances ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'leave_balances'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.leave_balances;', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY leave_balances_service_role_all
  ON public.leave_balances FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY leave_balances_tenant_select
  ON public.leave_balances FOR SELECT TO authenticated USING (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

CREATE POLICY leave_balances_tenant_insert
  ON public.leave_balances FOR INSERT TO authenticated WITH CHECK (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

CREATE POLICY leave_balances_tenant_update
  ON public.leave_balances FOR UPDATE TO authenticated USING (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  ) WITH CHECK (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );
