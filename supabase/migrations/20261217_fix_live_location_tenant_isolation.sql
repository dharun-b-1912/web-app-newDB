-- ============================================================================
-- Migration: Enforce Strict Tenant Isolation on Live GPS Location Tables
-- ============================================================================
-- 1. Purge cross-tenant leaked rows (e.g. Jawin employees under Joy Corporate)
--    and stale synthesized EMP-xxxx / Demo rows from employee_live_locations
--    and employee_location_trails.
-- 2. Add a BEFORE INSERT OR UPDATE trigger on both tables that forces
--    organization_id to match public.employees.organization_id.
-- ============================================================================

DELETE FROM public.employee_live_locations l
WHERE l.employee_code LIKE 'EMP-%'
   OR l.employee_name ILIKE '%demo%'
   OR EXISTS (
     SELECT 1 FROM public.employees e
     WHERE e.id::text = l.employee_id
       AND e.organization_id <> l.organization_id
   )
   OR NOT EXISTS (
     SELECT 1 FROM public.employees e
     WHERE (e.id::text = l.employee_id OR e.user_id::text = l.employee_id)
       AND e.deleted_at IS NULL
   );

DELETE FROM public.employee_location_trails t
WHERE EXISTS (
  SELECT 1 FROM public.employees e
  WHERE e.id::text = t.employee_id
    AND e.organization_id <> t.organization_id
);

CREATE OR REPLACE FUNCTION public.trg_fn_enforce_location_tenant_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_real_org UUID;
  v_real_code TEXT;
  v_real_name TEXT;
BEGIN
  SELECT e.organization_id, e.employee_code, e.display_name
  INTO v_real_org, v_real_code, v_real_name
  FROM public.employees e
  WHERE e.id::text = NEW.employee_id
     OR e.user_id::text = NEW.employee_id
  LIMIT 1;

  IF v_real_org IS NOT NULL THEN
    NEW.organization_id := v_real_org;
    IF NEW.employee_code IS NULL OR NEW.employee_code LIKE 'EMP-%' THEN
      NEW.employee_code := v_real_code;
    END IF;
    IF NEW.employee_name IS NULL OR trim(NEW.employee_name) = '' THEN
      NEW.employee_name := v_real_name;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_live_location_tenant_org ON public.employee_live_locations;
CREATE TRIGGER trg_enforce_live_location_tenant_org
  BEFORE INSERT OR UPDATE ON public.employee_live_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_location_tenant_org();

DROP TRIGGER IF EXISTS trg_enforce_location_trail_tenant_org ON public.employee_location_trails;
CREATE TRIGGER trg_enforce_location_trail_tenant_org
  BEFORE INSERT OR UPDATE ON public.employee_location_trails
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_enforce_location_tenant_org();
