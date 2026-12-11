-- Nimphy Migration 004: Memos and AI Invocations (STEP-021)
-- Creates immutable memos table and content-free ai_invocations telemetry table per doc 06 §4.

CREATE TABLE public.memos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE,
  content jsonb NOT NULL,
  prompt_version text NOT NULL CHECK (char_length(trim(prompt_version)) > 0),
  model_id text NOT NULL CHECK (char_length(trim(model_id)) > 0),
  validation_status text NOT NULL CHECK (validation_status IN ('passed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX memos_run_created_idx ON public.memos (run_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.nimphy_enforce_memo_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'memos rows are immutable and cannot be updated' USING ERRCODE = 'P0001';
  ELSIF TG_OP = 'DELETE' THEN
    IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'memos rows can only be deleted via the authorized purge procedure' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_memos_immutability
BEFORE UPDATE OR DELETE ON public.memos
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_memo_immutability();

CREATE TABLE public.ai_invocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  memo_id uuid REFERENCES public.memos(id) ON DELETE SET NULL,
  user_id uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  model_id text NOT NULL CHECK (char_length(trim(model_id)) > 0),
  prompt_version text NOT NULL CHECK (char_length(trim(prompt_version)) > 0),
  input_tokens int CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens int CHECK (output_tokens IS NULL OR output_tokens >= 0),
  cost_micros bigint CHECK (cost_micros IS NULL OR cost_micros >= 0),
  latency_ms int CHECK (latency_ms IS NULL OR latency_ms >= 0),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'rejected', 'error', 'budget_blocked')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ai_invocations_user_created_idx ON public.ai_invocations (user_id, created_at DESC);
CREATE INDEX ai_invocations_memo_idx ON public.ai_invocations (memo_id) WHERE memo_id IS NOT NULL;

REVOKE ALL ON FUNCTION public.nimphy_enforce_memo_immutability() FROM PUBLIC;

GRANT SELECT, INSERT ON public.memos TO nimphy_app;
REVOKE UPDATE, DELETE ON public.memos FROM nimphy_app;

GRANT SELECT, INSERT ON public.ai_invocations TO nimphy_app;
REVOKE UPDATE, DELETE ON public.ai_invocations FROM nimphy_app;

REVOKE INSERT, UPDATE, DELETE ON public.memos FROM nimphy_purge;
REVOKE INSERT, UPDATE, DELETE ON public.ai_invocations FROM nimphy_purge;

-- Pre-STEP-022B Hardening: Lease-based stale claim recovery and generation fencing for idempotency_keys
ALTER TABLE public.idempotency_keys
  ADD COLUMN claim_generation bigint NOT NULL DEFAULT 1 CHECK (claim_generation >= 1),
  ADD COLUMN claimed_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN lease_expires_at timestamptz;
