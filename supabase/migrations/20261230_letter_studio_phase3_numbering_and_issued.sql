-- Migration: HR Letter Studio — Phase 3: Atomic Numbering, Immutable Issued Letters & Audit Log
-- Guarantees:
--   • Zero duplicate ref numbers under concurrent issuing (atomic row-lock RPC).
--   • Issued letters are immutable (trigger blocks content/ref edits & deletes).
--   • Audit logs are append-only (trigger blocks UPDATE/DELETE).
--   • Strict organization_id RLS on every table.

CREATE TABLE IF NOT EXISTS public.letter_number_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  letter_type TEXT NOT NULL,
  year_key TEXT NOT NULL,
  year_mode TEXT NOT NULL DEFAULT 'CALENDAR' CHECK (year_mode IN ('CALENDAR', 'FINANCIAL')),
  format_template TEXT NOT NULL DEFAULT '{PREFIX}/HR/{TYPE}/{YEAR}/{SEQ}',
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, letter_type, year_key)
);

ALTER TABLE public.letter_number_sequences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lns_select_org" ON public.letter_number_sequences;
CREATE POLICY "lns_select_org"
  ON public.letter_number_sequences FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lns_upsert_org" ON public.letter_number_sequences;
CREATE POLICY "lns_upsert_org"
  ON public.letter_number_sequences FOR ALL
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

-- Atomic server-side reference number generator (concurrency-safe)
CREATE OR REPLACE FUNCTION public.fn_next_letter_ref(
  p_org_id UUID,
  p_prefix TEXT,
  p_letter_type TEXT,
  p_year_mode TEXT DEFAULT 'CALENDAR',
  p_format TEXT DEFAULT '{PREFIX}/HR/{TYPE}/{YEAR}/{SEQ}'
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_now DATE := (now() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_year_key TEXT;
  v_seq INTEGER;
  v_code TEXT;
  v_ref TEXT;
BEGIN
  IF p_year_mode = 'FINANCIAL' THEN
    IF EXTRACT(MONTH FROM v_now) >= 4 THEN
      v_year_key := EXTRACT(YEAR FROM v_now)::TEXT || '-' || LPAD(((EXTRACT(YEAR FROM v_now)::INT + 1) % 100)::TEXT, 2, '0');
    ELSE
      v_year_key := (EXTRACT(YEAR FROM v_now)::INT - 1)::TEXT || '-' || LPAD((EXTRACT(YEAR FROM v_now)::INT % 100)::TEXT, 2, '0');
    END IF;
  ELSE
    v_year_key := EXTRACT(YEAR FROM v_now)::TEXT;
  END IF;

  INSERT INTO public.letter_number_sequences (organization_id, letter_type, year_key, year_mode, format_template, last_seq)
  VALUES (p_org_id, UPPER(p_letter_type), v_year_key, p_year_mode, p_format, 1)
  ON CONFLICT (organization_id, letter_type, year_key)
  DO UPDATE SET
    last_seq = public.letter_number_sequences.last_seq + 1,
    updated_at = now()
  RETURNING last_seq INTO v_seq;

  v_code := CASE UPPER(p_letter_type)
    WHEN 'OFFER' THEN 'OFF'
    WHEN 'APPOINTMENT' THEN 'APT'
    WHEN 'INCENTIVE' THEN 'INC'
    WHEN 'INCREMENT' THEN 'REV'
    WHEN 'PROMOTION' THEN 'PRO'
    WHEN 'EXPERIENCE' THEN 'EXP'
    WHEN 'RELIEVING' THEN 'REL'
    WHEN 'WARNING' THEN 'WRN'
    ELSE 'GEN'
  END;

  v_ref := REPLACE(p_format, '{PREFIX}', COALESCE(NULLIF(TRIM(p_prefix), ''), 'CO'));
  v_ref := REPLACE(v_ref, '{TYPE}', v_code);
  v_ref := REPLACE(v_ref, '{YEAR}', v_year_key);
  v_ref := REPLACE(v_ref, '{SEQ}', LPAD(v_seq::TEXT, 3, '0'));
  RETURN v_ref;
END;
$$;

-- Immutable Issued Letters Snapshot Table
CREATE TABLE IF NOT EXISTS public.issued_letters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES public.employees(id) ON DELETE SET NULL,
  employee_code TEXT NOT NULL DEFAULT '',
  employee_name TEXT NOT NULL DEFAULT '',
  letter_type TEXT NOT NULL,
  ref_no TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN (
      'DRAFT',
      'PENDING_APPROVAL',
      'SENT_BACK',
      'APPROVED',
      'ISSUED',
      'ACCEPTED',
      'DECLINED',
      'ACKNOWLEDGED',
      'REVOKED'
    )
  ),
  snapshot_html TEXT NOT NULL,
  snapshot_values JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_letterhead JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot_signatories JSONB NOT NULL DEFAULT '[]'::jsonb,
  pdf_storage_path TEXT,
  current_step INTEGER NOT NULL DEFAULT 0,
  employee_response_note TEXT,
  employee_responded_at TIMESTAMPTZ,
  revoked_reason TEXT,
  revoked_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_issued_letters_org
  ON public.issued_letters(organization_id, status, letter_type, created_at DESC);

-- Trigger: never delete issued letters; never mutate snapshot once issued
CREATE OR REPLACE FUNCTION public.fn_guard_issued_letters()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Issued letters cannot be deleted. Revoke the letter with a reason instead.';
  END IF;

  IF OLD.status IN ('ISSUED', 'ACCEPTED', 'DECLINED', 'ACKNOWLEDGED', 'REVOKED') THEN
    IF NEW.snapshot_html IS DISTINCT FROM OLD.snapshot_html
       OR NEW.snapshot_values IS DISTINCT FROM OLD.snapshot_values
       OR NEW.snapshot_letterhead IS DISTINCT FROM OLD.snapshot_letterhead
       OR NEW.snapshot_signatories IS DISTINCT FROM OLD.snapshot_signatories
       OR NEW.ref_no IS DISTINCT FROM OLD.ref_no
       OR NEW.letter_type IS DISTINCT FROM OLD.letter_type
       OR NEW.organization_id IS DISTINCT FROM OLD.organization_id
    THEN
      RAISE EXCEPTION 'Issued letter snapshots are immutable and cannot be modified.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_issued_letters_immutable ON public.issued_letters;
CREATE TRIGGER trg_issued_letters_immutable
  BEFORE UPDATE OR DELETE ON public.issued_letters
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_issued_letters();

ALTER TABLE public.issued_letters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "il_select_org" ON public.issued_letters;
CREATE POLICY "il_select_org"
  ON public.issued_letters FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "il_insert_org" ON public.issued_letters;
CREATE POLICY "il_insert_org"
  ON public.issued_letters FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "il_update_org" ON public.issued_letters;
CREATE POLICY "il_update_org"
  ON public.issued_letters FOR UPDATE
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

-- Append-Only Audit Log
CREATE TABLE IF NOT EXISTS public.letter_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  letter_id UUID REFERENCES public.issued_letters(id) ON DELETE CASCADE,
  actor_user_id UUID,
  actor_name TEXT NOT NULL DEFAULT 'System',
  action TEXT NOT NULL,
  comment TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_letter_audit_logs_letter
  ON public.letter_audit_logs(organization_id, letter_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.fn_guard_letter_audit_append_only()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Letter audit logs are append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_letter_audit_immutable ON public.letter_audit_logs;
CREATE TRIGGER trg_letter_audit_immutable
  BEFORE UPDATE OR DELETE ON public.letter_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.fn_guard_letter_audit_append_only();

ALTER TABLE public.letter_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lal_select_org" ON public.letter_audit_logs;
CREATE POLICY "lal_select_org"
  ON public.letter_audit_logs FOR SELECT
  TO authenticated
  USING (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "lal_insert_org" ON public.letter_audit_logs;
CREATE POLICY "lal_insert_org"
  ON public.letter_audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    organization_id IN (
      SELECT up.organization_id FROM public.user_profiles up WHERE up.auth_user_id = auth.uid()
    )
  );
