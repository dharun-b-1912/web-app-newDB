-- ============================================================================
-- Device Health Diagnostics on employee_live_locations
-- Lets HR/Admin see WHY a biometric-checked-in employee has no live GPS:
-- GPS_OFF, PERMISSION_DENIED, BATTERY_OPTIMIZED, NETWORK_OFFLINE, or NO_APP.
-- ============================================================================

ALTER TABLE public.employee_live_locations
  ADD COLUMN IF NOT EXISTS gps_enabled boolean,
  ADD COLUMN IF NOT EXISTS location_permission text,
  ADD COLUMN IF NOT EXISTS battery_unrestricted boolean,
  ADD COLUMN IF NOT EXISTS app_version text,
  ADD COLUMN IF NOT EXISTS health_updated_at timestamptz;

COMMENT ON COLUMN public.employee_live_locations.gps_enabled IS
  'Device Location Services toggle reported by mobile app / silent FCM wakeup.';
COMMENT ON COLUMN public.employee_live_locations.location_permission IS
  'OS location permission state: always, whileInUse, denied, deniedForever.';
COMMENT ON COLUMN public.employee_live_locations.battery_unrestricted IS
  'Whether app is exempted from Android battery optimization.';
COMMENT ON COLUMN public.employee_live_locations.health_updated_at IS
  'UTC timestamp when device health flags were last reported.';
