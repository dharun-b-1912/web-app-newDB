-- ============================================================================
-- Fix: employee_location_trails INSERT crash since 2026-12-17
-- Root cause: trg_fn_enforce_location_tenant_org() referenced NEW.employee_code
-- and NEW.employee_name, which only exist on employee_live_locations and NOT
-- on employee_location_trails (Postgres error 42703).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.trg_fn_enforce_location_trail_tenant_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_real_org UUID;
BEGIN
  SELECT e.organization_id
  INTO v_real_org
  FROM public.employees e
  WHERE e.id::text = NEW.employee_id
     OR e.user_id::text = NEW.employee_id
  LIMIT 1;

  IF v_real_org IS NOT NULL THEN
    NEW.organization_id := v_real_org;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_location_trail_tenant_org ON public.employee_location_trails;
CREATE TRIGGER trg_enforce_location_trail_tenant_org
  BEFORE INSERT OR UPDATE ON public.employee_location_trails
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_location_trail_tenant_org();
