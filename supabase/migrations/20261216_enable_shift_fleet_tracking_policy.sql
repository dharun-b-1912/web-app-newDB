-- ============================================================================
-- Migration: Enable Shift-Bound Background Tracking + Strict Always-Allow Policy
-- ============================================================================
-- Enables fleet_tracking & shift_tracking entitlements (strictly between
-- Check-In and Check-Out during active shift hours) for Joy Corporate Solutions,
-- Jawin Technocrafts, and Electra EV.
-- ============================================================================

INSERT INTO public.organization_addon_entitlements (
  organization_id,
  addon_key,
  is_enabled,
  plan_tier,
  config_json,
  enabled_at,
  updated_at
)
SELECT
  org_id,
  addon_key,
  true,
  'ENTERPRISE',
  jsonb_build_object(
    'require_always_background_location', true,
    'track_strictly_between_checkin_checkout', true,
    'overlay_speed_kmh_enabled', true
  ),
  now(),
  now()
FROM (
  VALUES
    ('0c621892-e938-4707-9957-13534ea32c19'::uuid),
    ('c2946ee3-a16b-4691-8192-4f5a56ca5005'::uuid),
    ('c5ab6b03-adde-47cc-a033-064f4c39b21e'::uuid)
) AS orgs(org_id)
CROSS JOIN (
  VALUES ('fleet_tracking'), ('shift_tracking')
) AS addons(addon_key)
ON CONFLICT (organization_id, addon_key)
DO UPDATE SET
  is_enabled = true,
  disabled_at = NULL,
  config_json = EXCLUDED.config_json,
  enabled_at = COALESCE(public.organization_addon_entitlements.enabled_at, now()),
  updated_at = now();
