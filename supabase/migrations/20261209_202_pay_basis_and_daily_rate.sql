-- Add pay_basis and daily_rate to employee_salary_assignments for Per-Day Wage workers (e.g. Jawin)
-- Default is MONTHLY_FIXED so all existing organizations remain 100% unaffected.

ALTER TABLE IF EXISTS public.employee_salary_assignments
  ADD COLUMN IF NOT EXISTS pay_basis TEXT NOT NULL DEFAULT 'MONTHLY_FIXED'
    CHECK (pay_basis IN ('MONTHLY_FIXED', 'DAILY_RATE')),
  ADD COLUMN IF NOT EXISTS daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.employee_salary_assignments.pay_basis IS 'MONTHLY_FIXED (standard salaried) or DAILY_RATE (per-day wage x paid days)';
COMMENT ON COLUMN public.employee_salary_assignments.daily_rate IS 'Daily wage rate in INR when pay_basis = DAILY_RATE (Monthly Gross ref = daily_rate * 26)';
