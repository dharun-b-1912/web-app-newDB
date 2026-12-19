-- ============================================================================
-- Migration: Backend Real-Time GPS KM Recalculation & Trails Tenant RLS
-- ============================================================================
-- 1. Enforces strict organization_id tenant isolation on employee_location_trails
--    (removing permissive anon/authenticated USING (true) policies).
-- 2. Adds authoritative backend Haversine distance accumulation on
--    employee_live_locations so cumulative_distance_meters & speed update in
--    real time even if the mobile client reports 0 speed/distance.
-- ============================================================================

-- 1. Strict Tenant Isolation on employee_location_trails
ALTER TABLE public.employee_location_trails ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'employee_location_trails'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.employee_location_trails;', pol.policyname);
  END LOOP;
END $$;

CREATE POLICY employee_location_trails_service_role_all
  ON public.employee_location_trails FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE POLICY employee_location_trails_tenant_select
  ON public.employee_location_trails FOR SELECT TO authenticated USING (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

CREATE POLICY employee_location_trails_tenant_insert
  ON public.employee_location_trails FOR INSERT TO authenticated WITH CHECK (
    public.is_platform_admin()
    OR organization_id IN (SELECT public.get_auth_user_org_ids())
    OR organization_id = (SELECT public.get_current_user_org_id())
    OR organization_id::text = (SELECT public.current_org_id())
  );

-- 2. Haversine helper (meters)
CREATE OR REPLACE FUNCTION public.fn_haversine_meters(
  lat1 double precision,
  lon1 double precision,
  lat2 double precision,
  lon2 double precision
)
RETURNS double precision
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN lat1 IS NULL OR lon1 IS NULL OR lat2 IS NULL OR lon2 IS NULL
      OR lat1 = 0 OR lon1 = 0 OR lat2 = 0 OR lon2 = 0 THEN 0.0
    ELSE 2.0 * 6371000.0 * asin(LEAST(1.0, sqrt(
      power(sin(radians(lat2 - lat1) / 2.0), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2.0), 2)
    )))
  END;
$$;

-- 3. Authoritative Backend Real-Time KM & Speed Accumulation on Live Pings
CREATE OR REPLACE FUNCTION public.trg_fn_recalc_live_location_km()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_same_ist_day boolean;
  v_step_m double precision;
  v_elapsed_sec double precision;
  v_calc_speed double precision;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_same_ist_day := (OLD.last_pinged_at AT TIME ZONE 'Asia/Kolkata')::date
                   = (COALESCE(NEW.last_pinged_at, now()) AT TIME ZONE 'Asia/Kolkata')::date;

    IF v_same_ist_day THEN
      v_step_m := public.fn_haversine_meters(OLD.latitude, OLD.longitude, NEW.latitude, NEW.longitude);
      v_elapsed_sec := EXTRACT(EPOCH FROM (COALESCE(NEW.last_pinged_at, now()) - OLD.last_pinged_at));

      -- Accumulate genuine road/field displacement if accuracy <= 65m and client under-reported
      IF COALESCE(NEW.accuracy, 0) <= 65
         AND v_step_m >= 25.0
         AND v_step_m <= 50000.0
         AND COALESCE(NEW.cumulative_distance_meters, 0) <= COALESCE(OLD.cumulative_distance_meters, 0) THEN
        NEW.cumulative_distance_meters := COALESCE(OLD.cumulative_distance_meters, 0) + v_step_m;

        IF COALESCE(NEW.speed, 0) <= 0.1 AND v_elapsed_sec > 1.0 THEN
          v_calc_speed := LEAST(v_step_m / v_elapsed_sec, 45.0);
          NEW.speed := v_calc_speed;
          IF v_calc_speed >= 0.75 THEN
            NEW.is_moving := true;
          END IF;
        END IF;
      ELSE
        -- Never regress today's cumulative distance on stationary/heartbeat pings
        NEW.cumulative_distance_meters := GREATEST(
          COALESCE(NEW.cumulative_distance_meters, 0),
          COALESCE(OLD.cumulative_distance_meters, 0)
        );
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_recalc_live_location_km ON public.employee_live_locations;
CREATE TRIGGER trg_recalc_live_location_km
  BEFORE UPDATE ON public.employee_live_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_recalc_live_location_km();
