-- ============================================================================
-- Dedicated lightweight ADMS command queue for biometric terminals (eSSL/ZKTeco)
-- Replaces bloated attendance_ingestion_audit_logs fallback & Upstash Redis
-- dependency so remote DATA QUERY ATTLOG commands execute in < 5ms.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.adms_command_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id) ON DELETE CASCADE,
  device_serial text NOT NULL,
  command_text text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DISPATCHED', 'FAILED')),
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);

-- Fast partial composite index for device getrequest polling (< 2ms lookup)
CREATE INDEX IF NOT EXISTS idx_adms_cmd_queue_pending
  ON public.adms_command_queue (device_serial, created_at ASC)
  WHERE status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_adms_cmd_queue_org_created
  ON public.adms_command_queue (organization_id, created_at DESC);

ALTER TABLE public.adms_command_queue ENABLE ROW LEVEL SECURITY;

-- Service role / secret key has unrestricted access; no anonymous access.
DROP POLICY IF EXISTS "service_role_all_adms_command_queue" ON public.adms_command_queue;
CREATE POLICY "service_role_all_adms_command_queue"
  ON public.adms_command_queue
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);

COMMENT ON TABLE public.adms_command_queue IS
  'Dedicated fast queue for outbound ADMS commands (DATA QUERY ATTLOG, CHECK, etc.) dispatched via /iclock/getrequest.';
