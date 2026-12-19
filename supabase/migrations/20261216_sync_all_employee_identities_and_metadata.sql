-- ============================================================================
-- Migration: Universal Backend Employee <-> user_profiles <-> auth.users Sync
-- ============================================================================
-- Ensures every active employee across all organizations has:
--   1. employees.user_id linked to user_profiles.id
--   2. user_profiles.employee_id & full_name synced with employees.display_name
--   3. auth.users.raw_user_meta_data synced with full_name, organization_id,
--      and employee_id so mobile fallback never shows raw email prefixes.
-- ============================================================================

-- 1. Link employees.user_id from matching user_profiles (by employee_id or email)
UPDATE public.employees e
SET
  user_id = up.id,
  updated_at = now()
FROM public.user_profiles up
WHERE e.deleted_at IS NULL
  AND e.user_id IS NULL
  AND (
    up.employee_id = e.id
    OR (e.work_email IS NOT NULL AND up.email IS NOT NULL AND lower(up.email) = lower(e.work_email))
  );

-- 2. Sync user_profiles.employee_id, full_name, and organization_id from employees
UPDATE public.user_profiles up
SET
  employee_id = COALESCE(up.employee_id, e.id),
  full_name = COALESCE(NULLIF(trim(e.display_name), ''), NULLIF(trim(concat_ws(' ', e.first_name, e.last_name)), ''), up.full_name),
  organization_id = COALESCE(up.organization_id, e.organization_id),
  updated_at = now()
FROM public.employees e
WHERE e.deleted_at IS NULL
  AND (
    up.employee_id = e.id
    OR up.id = e.user_id
    OR (e.work_email IS NOT NULL AND up.email IS NOT NULL AND lower(up.email) = lower(e.work_email))
  )
  AND (
    up.employee_id IS NULL
    OR up.organization_id IS NULL
    OR up.full_name IS NULL
    OR trim(up.full_name) = ''
  );

-- 3. Sync auth.users.raw_user_meta_data (full_name, organization_id, employee_id)
UPDATE auth.users u
SET
  raw_user_meta_data = COALESCE(u.raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
    'full_name', COALESCE(NULLIF(trim(e.display_name), ''), NULLIF(trim(concat_ws(' ', e.first_name, e.last_name)), ''), u.raw_user_meta_data->>'full_name'),
    'organization_id', e.organization_id::text,
    'employee_id', e.id::text
  ),
  updated_at = now()
FROM public.user_profiles up
JOIN public.employees e ON (
  e.id = up.employee_id
  OR e.user_id = up.id
  OR (e.work_email IS NOT NULL AND up.email IS NOT NULL AND lower(up.email) = lower(e.work_email))
)
WHERE u.id = up.auth_user_id
  AND e.deleted_at IS NULL
  AND (
    COALESCE(u.raw_user_meta_data->>'full_name', '') = ''
    OR COALESCE(u.raw_user_meta_data->>'employee_id', '') <> e.id::text
    OR COALESCE(u.raw_user_meta_data->>'organization_id', '') <> e.organization_id::text
  );
