-- ============================================================================
-- Migration 199: Strict Multi-Tenant & Multi-User Vendor Portal RLS Isolation
-- ============================================================================
-- 1. Revokes all anonymous access to vendor tables.
-- 2. Enforces tenant-level isolation (organization_id) for Company HR users
--    and vendor-level isolation (vendor_id via vendor_users) for external
--    multi-user vendor logins.
-- ============================================================================

BEGIN;

-- 1. Revoke anon access on all vendor tables
REVOKE ALL ON public.vendors FROM anon;
REVOKE ALL ON public.vendor_users FROM anon;
REVOKE ALL ON public.vendor_workers FROM anon;
REVOKE ALL ON public.vendor_invoices FROM anon;
REVOKE ALL ON public.vendor_contracts FROM anon;
REVOKE ALL ON public.purchase_orders FROM anon;

-- 2. public.vendors
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendors_all_access" ON public.vendors;
DROP POLICY IF EXISTS "Allow all access to vendors" ON public.vendors;
DROP POLICY IF EXISTS "vendors_service_role" ON public.vendors;
DROP POLICY IF EXISTS "vendors_tenant_isolation" ON public.vendors;

CREATE POLICY "vendors_service_role"
  ON public.vendors FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "vendors_tenant_isolation"
  ON public.vendors FOR ALL TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE (up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid()))
        AND UPPER(COALESCE(up.role, '')) IN ('SUPER_ADMIN', 'PLATFORM_ADMIN')
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE (up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid()))
        AND UPPER(COALESCE(up.role, '')) IN ('SUPER_ADMIN', 'PLATFORM_ADMIN')
    )
  );

-- 3. public.vendor_users (supports multi-user vendor logins per vendor)
ALTER TABLE public.vendor_users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendor_users_all_access" ON public.vendor_users;
DROP POLICY IF EXISTS "vendor_users_service_role" ON public.vendor_users;
DROP POLICY IF EXISTS "vendor_users_tenant_self_access" ON public.vendor_users;

CREATE POLICY "vendor_users_service_role"
  ON public.vendor_users FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "vendor_users_tenant_self_access"
  ON public.vendor_users FOR ALL TO authenticated
  USING (
    auth_user_id = (SELECT auth.uid())
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT v.id FROM public.vendors v
      WHERE v.organization_id IN (
        SELECT up.organization_id FROM public.user_profiles up
        WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
      )
    )
  )
  WITH CHECK (
    vendor_id IN (
      SELECT v.id FROM public.vendors v
      WHERE v.organization_id IN (
        SELECT up.organization_id FROM public.user_profiles up
        WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
      )
    )
  );

-- 4. public.vendor_workers
ALTER TABLE public.vendor_workers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendor_workers_all_access" ON public.vendor_workers;
DROP POLICY IF EXISTS "vendor_workers_service_role" ON public.vendor_workers;
DROP POLICY IF EXISTS "vendor_workers_tenant_isolation" ON public.vendor_workers;

CREATE POLICY "vendor_workers_service_role"
  ON public.vendor_workers FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "vendor_workers_tenant_isolation"
  ON public.vendor_workers FOR ALL TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE (up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid()))
        AND UPPER(COALESCE(up.role, '')) IN ('SUPER_ADMIN', 'PLATFORM_ADMIN')
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
  );

-- 5. public.vendor_invoices
ALTER TABLE public.vendor_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendor_invoices_all_access" ON public.vendor_invoices;
DROP POLICY IF EXISTS "vendor_invoices_service_role" ON public.vendor_invoices;
DROP POLICY IF EXISTS "vendor_invoices_tenant_isolation" ON public.vendor_invoices;

CREATE POLICY "vendor_invoices_service_role"
  ON public.vendor_invoices FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "vendor_invoices_tenant_isolation"
  ON public.vendor_invoices FOR ALL TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
  );

-- 6. public.vendor_contracts
ALTER TABLE public.vendor_contracts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "vendor_contracts_all_access" ON public.vendor_contracts;
DROP POLICY IF EXISTS "vendor_contracts_service_role" ON public.vendor_contracts;
DROP POLICY IF EXISTS "vendor_contracts_tenant_isolation" ON public.vendor_contracts;

CREATE POLICY "vendor_contracts_service_role"
  ON public.vendor_contracts FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "vendor_contracts_tenant_isolation"
  ON public.vendor_contracts FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
  );

-- 7. public.purchase_orders
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "purchase_orders_all_access" ON public.purchase_orders;
DROP POLICY IF EXISTS "purchase_orders_service_role" ON public.purchase_orders;
DROP POLICY IF EXISTS "purchase_orders_tenant_isolation" ON public.purchase_orders;

CREATE POLICY "purchase_orders_service_role"
  ON public.purchase_orders FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "purchase_orders_tenant_isolation"
  ON public.purchase_orders FOR ALL TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR vendor_id IN (
      SELECT vu.vendor_id FROM public.vendor_users vu
      WHERE vu.auth_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
  );

COMMIT;
