-- ============================================================================
-- Migration: Strict Multi-Tenant RLS on attendance_regularizations (OD & Reg)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_att_reg_org_emp_date
  ON public.attendance_regularizations (organization_id, employee_id, attendance_date DESC);

ALTER TABLE public.attendance_regularizations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'attendance_regularizations'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.attendance_regularizations;', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY attendance_regularizations_service_role_all
  ON public.attendance_regularizations FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY attendance_regularizations_tenant_select
  ON public.attendance_regularizations FOR SELECT TO authenticated USING (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

CREATE POLICY attendance_regularizations_tenant_insert
  ON public.attendance_regularizations FOR INSERT TO authenticated WITH CHECK (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

CREATE POLICY attendance_regularizations_tenant_update
  ON public.attendance_regularizations FOR UPDATE TO authenticated USING (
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

CREATE POLICY attendance_regularizations_tenant_delete
  ON public.attendance_regularizations FOR DELETE TO authenticated USING (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );
