-- ============================================================================
-- Migration 198: Fix Multi-Tenant Notification & Device Token RLS Isolation
-- ============================================================================
-- Root Cause:
--   Migration 053 created `notification_events_all_access` with
--   `FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true)`.
--   Because Supabase Realtime enforces RLS on SELECT, any INSERT into
--   `notification_events` (e.g. Jawin Technocrafts biometric check-ins) was
--   broadcast to EVERY connected Flutter/Web client across all organizations.
-- ============================================================================

BEGIN;

-- 1. Lock down public.notification_events
ALTER TABLE public.notification_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_events_all_access" ON public.notification_events;
DROP POLICY IF EXISTS "notification_events_service_role" ON public.notification_events;
DROP POLICY IF EXISTS "notification_events_tenant_recipient_select" ON public.notification_events;
DROP POLICY IF EXISTS "notification_events_tenant_recipient_update" ON public.notification_events;
DROP POLICY IF EXISTS "notification_events_tenant_insert" ON public.notification_events;

CREATE POLICY "notification_events_service_role"
  ON public.notification_events
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "notification_events_tenant_recipient_select"
  ON public.notification_events
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR recipient_user_id IN (
      SELECT up.id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR recipient_user_id IN (
      SELECT e.id FROM public.employees e
      WHERE e.user_id = (SELECT auth.uid())
    )
    OR (
      recipient_user_id IS NULL
      AND organization_id IN (
        SELECT up.organization_id FROM public.user_profiles up
        WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
      )
    )
  );

CREATE POLICY "notification_events_tenant_recipient_update"
  ON public.notification_events
  FOR UPDATE TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR recipient_user_id IN (
      SELECT up.id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR recipient_user_id IN (
      SELECT e.id FROM public.employees e
      WHERE e.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    recipient_user_id = (SELECT auth.uid())
    OR recipient_user_id IN (
      SELECT up.id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
    OR recipient_user_id IN (
      SELECT e.id FROM public.employees e
      WHERE e.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY "notification_events_tenant_insert"
  ON public.notification_events
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
  );

-- 2. Lock down public.notification_outbox (service_role + recipient read-only)
ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notification_outbox_all_access" ON public.notification_outbox;
DROP POLICY IF EXISTS "notification_outbox_service_role" ON public.notification_outbox;
DROP POLICY IF EXISTS "notification_outbox_recipient_select" ON public.notification_outbox;

CREATE POLICY "notification_outbox_service_role"
  ON public.notification_outbox
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "notification_outbox_recipient_select"
  ON public.notification_outbox
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    OR recipient_user_id IN (
      SELECT up.id FROM public.user_profiles up
      WHERE up.auth_user_id = (SELECT auth.uid()) OR up.id = (SELECT auth.uid())
    )
  );

-- 3. Lock down public.employee_device_tokens (prevent anon token enumeration; user owns their tokens)
ALTER TABLE public.employee_device_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "employee_device_tokens_all_access" ON public.employee_device_tokens;
DROP POLICY IF EXISTS "Allow all access to employee_device_tokens" ON public.employee_device_tokens;
DROP POLICY IF EXISTS "employee_device_tokens_service_role" ON public.employee_device_tokens;
DROP POLICY IF EXISTS "employee_device_tokens_self_access" ON public.employee_device_tokens;

CREATE POLICY "employee_device_tokens_service_role"
  ON public.employee_device_tokens
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

CREATE POLICY "employee_device_tokens_self_access"
  ON public.employee_device_tokens
  FOR ALL TO authenticated
  USING (
    auth_user_id = (SELECT auth.uid())::text
    OR employee_id IN (
      SELECT e.id::text FROM public.employees e
      WHERE e.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    auth_user_id = (SELECT auth.uid())::text
    OR employee_id IN (
      SELECT e.id::text FROM public.employees e
      WHERE e.user_id = (SELECT auth.uid())
    )
  );

-- 4. Revoke anonymous/public SELECT on notification_events and employee_device_tokens
REVOKE ALL ON public.notification_events FROM anon;
REVOKE ALL ON public.notification_outbox FROM anon;
REVOKE ALL ON public.employee_device_tokens FROM anon;

-- 5. Clean up any stale anonymous device tokens that have no user/employee identity
UPDATE public.employee_device_tokens
SET token_status = 'REVOKED', updated_at = NOW()
WHERE (employee_id = 'anonymous' OR auth_user_id = '' OR auth_user_id IS NULL)
  AND token_status = 'ACTIVE';

COMMIT;
