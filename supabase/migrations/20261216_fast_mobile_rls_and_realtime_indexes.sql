-- ============================================================================
-- Migration: Fast Mobile Profile, Shift, Work Location & RLS Lookup Indexes
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_employees_org_id_active
  ON public.employees (organization_id, id)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_employees_work_email_lower
  ON public.employees (lower(work_email))
  WHERE work_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_email_lower
  ON public.user_profiles (lower(email))
  WHERE email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_departments_org_id
  ON public.departments (organization_id, id);

CREATE INDEX IF NOT EXISTS idx_shifts_org_active
  ON public.shifts (organization_id, is_active, created_at);

CREATE INDEX IF NOT EXISTS idx_emp_shift_assign_emp_valid
  ON public.employee_shift_assignments (employee_id, valid_from DESC);

CREATE INDEX IF NOT EXISTS idx_emp_wl_assign_emp_active
  ON public.employee_work_location_assignments (employee_id, is_active, attendance_allowed);

CREATE INDEX IF NOT EXISTS idx_att_break_events_daily_status
  ON public.attendance_break_events (attendance_daily_id, status, started_at DESC);
