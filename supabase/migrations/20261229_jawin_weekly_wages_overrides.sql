-- ============================================================================
-- Jawin Technocrafts — Dedicated Persistent Weekly Wages Overrides & Edits
-- Strictly org-isolated (organization_id + RLS). Zero impact on other orgs.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.jawin_weekly_wages_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  cycle_start date NOT NULL,
  cycle_end date NOT NULL,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  per_shift_rate numeric(10,2) NOT NULL DEFAULT 800,
  manual_rows jsonb,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_jawin_weekly_override UNIQUE (organization_id, cycle_start, cycle_end, employee_id)
);

CREATE INDEX IF NOT EXISTS idx_jawin_weekly_overrides_org_cycle
  ON public.jawin_weekly_wages_overrides (organization_id, cycle_start, cycle_end);

ALTER TABLE public.jawin_weekly_wages_overrides ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "jawin_weekly_overrides_service_role" ON public.jawin_weekly_wages_overrides;
CREATE POLICY "jawin_weekly_overrides_service_role"
  ON public.jawin_weekly_wages_overrides
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "jawin_weekly_overrides_org_read" ON public.jawin_weekly_wages_overrides;
CREATE POLICY "jawin_weekly_overrides_org_read"
  ON public.jawin_weekly_wages_overrides
  FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT organization_id FROM public.user_profiles WHERE id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "jawin_weekly_overrides_org_write" ON public.jawin_weekly_wages_overrides;
CREATE POLICY "jawin_weekly_overrides_org_write"
  ON public.jawin_weekly_wages_overrides
  FOR ALL
  TO authenticated
  USING (
    organization_id IN (
      SELECT organization_id FROM public.user_profiles WHERE id = auth.uid()
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT organization_id FROM public.user_profiles WHERE id = auth.uid()
    )
  );

COMMENT ON TABLE public.jawin_weekly_wages_overrides IS
  'Persistent HR edits (rates, time overrides, manual double shifts) for Jawin Technocrafts Weekly Wages Report.';
