-- Nimphy Migration 005: Dossiers (STEP-022B)
-- Creates immutable, versioned dossiers table per doc 06 §4 and OQ-003.

CREATE TABLE public.dossiers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE,
  memo_id uuid REFERENCES public.memos(id) ON DELETE SET NULL,
  version int NOT NULL CHECK (version >= 1),
  format text NOT NULL CHECK (format IN ('markdown', 'pdf')),
  content_hash text NOT NULL CHECK (char_length(trim(content_hash)) > 0),
  storage_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, format, version)
);

CREATE INDEX dossiers_run_format_version_idx
  ON public.dossiers (run_id, format, version DESC);

CREATE OR REPLACE FUNCTION public.nimphy_enforce_dossier_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'dossiers rows are immutable and cannot be updated' USING ERRCODE = 'P0001';
  ELSIF TG_OP = 'DELETE' THEN
    IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'dossiers rows can only be deleted via the authorized purge procedure' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_dossiers_immutability
BEFORE UPDATE OR DELETE ON public.dossiers
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_dossier_immutability();

REVOKE ALL ON FUNCTION public.nimphy_enforce_dossier_immutability() FROM PUBLIC;

GRANT SELECT, INSERT ON public.dossiers TO nimphy_app;
REVOKE UPDATE, DELETE ON public.dossiers FROM nimphy_app;

REVOKE INSERT, UPDATE, DELETE ON public.dossiers FROM nimphy_purge;
