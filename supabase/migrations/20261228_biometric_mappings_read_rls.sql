-- ============================================================================
-- Allow authenticated org members (HR/Admin/Staff) to READ biometric_employee_mappings
-- strictly inside their own organization_id (prevents "No Bio PIN" badge bug).
-- ============================================================================

ALTER TABLE public.biometric_employee_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "org_members_read_biometric_mappings" ON public.biometric_employee_mappings;
CREATE POLICY "org_members_read_biometric_mappings"
  ON public.biometric_employee_mappings
  FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id
      FROM public.user_profiles up
      WHERE up.auth_user_id = auth.uid()
    )
    OR organization_id IN (
      SELECT e.organization_id
      FROM public.employees e
      WHERE e.user_id = auth.uid()
    )
  );
