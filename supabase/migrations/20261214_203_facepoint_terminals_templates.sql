-- JOY FacePoint terminals and face templates.
-- Only the facepoint-roster function (service role) reads these: RLS is on with no policies.
-- Ids are TEXT without foreign keys because the live id types differ between migrations.

CREATE TABLE IF NOT EXISTS public.facepoint_terminals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  biometric_device_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  work_location_id TEXT NOT NULL,
  assigned_employee_id TEXT,
  token_hash TEXT NOT NULL UNIQUE,
  admin_pin_hash TEXT NOT NULL,
  failed_pin_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.facepoint_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  embeddings_encrypted TEXT NOT NULL,
  model_version TEXT NOT NULL,
  consent_at TIMESTAMPTZ NOT NULL,
  consent_notice_hash TEXT NOT NULL,
  enrolled_terminal_id UUID NOT NULL REFERENCES public.facepoint_terminals(id),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_facepoint_templates_active
  ON public.facepoint_templates(organization_id, employee_id) WHERE revoked_at IS NULL;

ALTER TABLE public.facepoint_terminals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facepoint_templates ENABLE ROW LEVEL SECURITY;

-- Counts a PIN attempt in one statement so parallel guesses cannot pass the limit.
CREATE OR REPLACE FUNCTION public.facepoint_claim_pin_attempt(p_terminal UUID)
RETURNS BOOLEAN LANGUAGE sql SET search_path = public AS $$
  WITH claimed AS (
    UPDATE public.facepoint_terminals SET failed_pin_count = failed_pin_count + 1
    WHERE id = p_terminal AND failed_pin_count < 5
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM claimed);
$$;

REVOKE ALL ON FUNCTION public.facepoint_claim_pin_attempt(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.facepoint_claim_pin_attempt(UUID) TO service_role;
