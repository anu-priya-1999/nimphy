-- Nimphy Migration 003: Calculation Pinning, Request Identity, and Rule Pack Publishing (STEP-013)
-- Implements ADR-023, ADR-024, ADR-025, and ADR-026.
--
-- IMPORTANT (ADR-026):
--   This migration runs as nimphy_migrator and creates public.nimphy_publish_rule_pack(...)
--   with REVOKE ALL FROM PUBLIC. It intentionally does NOT grant EXECUTE to nimphy_operator
--   and does NOT transfer function ownership to nimphy_rule_publisher.
--   A separate privileged DBA finalization transaction must transfer ownership to
--   nimphy_rule_publisher, grant EXECUTE to nimphy_operator, and verify the security state.

-- -----------------------------------------------------------------------------
-- 1. Fail-Closed Preflight Check for Historical Data
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_rule_pack_count bigint;
  v_run_count bigint;
BEGIN
  SELECT count(*) INTO v_rule_pack_count FROM public.rule_packs;
  IF v_rule_pack_count > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: public.rule_packs contains % existing row(s). Populated databases require explicit preflight manifest backfill before Migration 003.', v_rule_pack_count
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO v_run_count FROM public.calculation_runs;
  IF v_run_count > 0 THEN
    RAISE EXCEPTION 'Migration 003 aborted: public.calculation_runs contains % existing row(s). Populated databases require explicit preflight request_params_hash and revision_rule_pack_selections backfill before Migration 003.', v_run_count
      USING ERRCODE = 'P0001';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 2. Extend rule_packs with Selection Metadata & Composite Selection Index
-- -----------------------------------------------------------------------------
ALTER TABLE public.rule_packs
  ADD COLUMN marketplace text NOT NULL CHECK (char_length(trim(marketplace)) > 0),
  ADD COLUMN format text NOT NULL CHECK (format IN ('ebook', 'paperback', 'hardcover')),
  ADD COLUMN currency char(3) NOT NULL CHECK (currency IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'));

CREATE INDEX rule_packs_selection_idx
  ON public.rule_packs (marketplace, format, currency, status, effective_from, effective_to);

-- Harden rule_packs immutability trigger to also protect marketplace, format, and currency
CREATE OR REPLACE FUNCTION public.nimphy_enforce_rule_pack_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('published', 'retired') THEN
      IF NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
        RAISE EXCEPTION 'Content and content_hash cannot be modified on published or retired rule packs' USING ERRCODE = 'P0001';
      END IF;
      IF NEW.pack_key IS DISTINCT FROM OLD.pack_key OR NEW.version IS DISTINCT FROM OLD.version THEN
        RAISE EXCEPTION 'Key and version cannot be modified on published or retired rule packs' USING ERRCODE = 'P0001';
      END IF;
      IF NEW.marketplace IS DISTINCT FROM OLD.marketplace
         OR NEW.format IS DISTINCT FROM OLD.format
         OR NEW.currency IS DISTINCT FROM OLD.currency THEN
        RAISE EXCEPTION 'Selection metadata (marketplace, format, currency) cannot be modified on published or retired rule packs' USING ERRCODE = 'P0001';
      END IF;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('published', 'retired') THEN
      RAISE EXCEPTION 'Published or retired rule packs cannot be deleted' USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. Extend calculation_runs with request_params_hash & Natural Request Identity
-- -----------------------------------------------------------------------------
ALTER TABLE public.calculation_runs
  ADD COLUMN request_params_hash text NOT NULL
    CHECK (request_params_hash ~ '^sha256:[0-9a-f]{64}$');

-- Natural request identity (ADR-024) while preserving existing results identity constraint
ALTER TABLE public.calculation_runs
  ADD CONSTRAINT calculation_runs_request_identity_uq
    UNIQUE (revision_id, engine_version, request_params_hash);

-- -----------------------------------------------------------------------------
-- 4. Create Immutable revision_rule_pack_selections Table
-- -----------------------------------------------------------------------------
CREATE TABLE public.revision_rule_pack_selections (
  revision_id uuid PRIMARY KEY REFERENCES public.case_revisions(id) ON DELETE CASCADE,
  rule_pack_id uuid NOT NULL REFERENCES public.rule_packs(id) ON DELETE NO ACTION,
  selected_as_of date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX revision_rule_pack_selections_pack_idx
  ON public.revision_rule_pack_selections (rule_pack_id);

CREATE OR REPLACE FUNCTION public.nimphy_enforce_revision_rule_pack_selection_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'revision_rule_pack_selections rows are immutable and cannot be updated' USING ERRCODE = 'P0001';
  ELSIF TG_OP = 'DELETE' THEN
    IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'revision_rule_pack_selections rows can only be deleted via the authorized purge procedure' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_revision_rule_pack_selections_immutability
BEFORE UPDATE OR DELETE ON public.revision_rule_pack_selections
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_revision_rule_pack_selection_immutability();

REVOKE ALL ON FUNCTION public.nimphy_enforce_revision_rule_pack_selection_immutability() FROM PUBLIC;

GRANT SELECT, INSERT ON public.revision_rule_pack_selections TO nimphy_app;
REVOKE UPDATE, DELETE ON public.revision_rule_pack_selections FROM nimphy_app;
REVOKE INSERT, UPDATE, DELETE ON public.revision_rule_pack_selections FROM nimphy_purge;

-- -----------------------------------------------------------------------------
-- 5. Least-Privilege Rule Pack Publishing Function & Grants (ADR-026)
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO nimphy_operator;
GRANT USAGE ON SCHEMA public TO nimphy_rule_publisher;

-- nimphy_rule_publisher holds narrow write access to rule_packs and audit writer execute
GRANT SELECT, INSERT ON public.rule_packs TO nimphy_rule_publisher;
REVOKE UPDATE, DELETE ON public.rule_packs FROM nimphy_rule_publisher;
GRANT EXECUTE ON FUNCTION public.nimphy_write_audit_log(uuid, text, text, text, text, text, jsonb) TO nimphy_rule_publisher;

-- Neither nimphy_app nor nimphy_operator has direct write privileges on rule_packs
REVOKE INSERT, UPDATE, DELETE ON public.rule_packs FROM nimphy_app;
REVOKE ALL ON public.rule_packs FROM nimphy_operator;

CREATE OR REPLACE FUNCTION public.nimphy_publish_rule_pack(
  p_pack_key text,
  p_version text,
  p_marketplace text,
  p_format text,
  p_currency char(3),
  p_effective_from date,
  p_effective_to date,
  p_content jsonb,
  p_content_hash text,
  p_source_ref text,
  p_source_retrieved_at date,
  p_status text DEFAULT 'published',
  p_correlation_id text DEFAULT NULL
)
RETURNS public.rule_packs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row public.rule_packs;
BEGIN
  -- Defense-in-depth SQL validation guards (not a substitute for @nimphy/rules validation)
  IF p_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Only published Rule Packs may be inserted via nimphy_publish_rule_pack (got "%")', coalesce(p_status, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_pack_key IS NULL OR char_length(trim(p_pack_key)) = 0 OR char_length(p_pack_key) > 200 THEN
    RAISE EXCEPTION 'Invalid pack_key for Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_version IS NULL OR p_version !~ '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$' THEN
    RAISE EXCEPTION 'Invalid SemVer version "%" for Rule Pack publication', coalesce(p_version, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_marketplace IS NULL OR char_length(trim(p_marketplace)) = 0 THEN
    RAISE EXCEPTION 'Invalid marketplace for Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_format IS NULL OR p_format NOT IN ('ebook', 'paperback', 'hardcover') THEN
    RAISE EXCEPTION 'Invalid format "%" for Rule Pack publication', coalesce(p_format, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_currency IS NULL OR p_currency NOT IN ('USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY') THEN
    RAISE EXCEPTION 'Invalid currency "%" for Rule Pack publication', coalesce(p_currency, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_effective_from IS NULL THEN
    RAISE EXCEPTION 'effective_from is required for Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_effective_to IS NOT NULL AND p_effective_to <= p_effective_from THEN
    RAISE EXCEPTION 'effective_to (%) must be strictly after effective_from (%)', p_effective_to, p_effective_from
      USING ERRCODE = '22023';
  END IF;

  IF p_source_ref IS NULL OR char_length(trim(p_source_ref)) = 0 THEN
    RAISE EXCEPTION 'source_ref is required for Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_source_retrieved_at IS NULL THEN
    RAISE EXCEPTION 'source_retrieved_at is required for Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_content_hash IS NULL OR p_content_hash !~ '^sha256:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid content_hash format "%" for Rule Pack publication', coalesce(p_content_hash, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'Rule Pack content must be a JSON object' USING ERRCODE = '22023';
  END IF;

  IF NOT (p_content ? 'rounding' AND p_content ? 'royalty' AND p_content ? 'limits') THEN
    RAISE EXCEPTION 'Rule Pack content must contain required top-level keys: rounding, royalty, limits'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(p_content -> 'rounding') <> 'object'
     OR jsonb_typeof(p_content -> 'royalty') <> 'object'
     OR jsonb_typeof(p_content -> 'limits') <> 'object' THEN
    RAISE EXCEPTION 'Rule Pack content sections rounding, royalty, and limits must be JSON objects'
      USING ERRCODE = '22023';
  END IF;

  -- Concurrency-safe publication using UNIQUE (pack_key, version)
  INSERT INTO public.rule_packs (
    pack_key,
    version,
    marketplace,
    format,
    currency,
    effective_from,
    effective_to,
    content,
    content_hash,
    source_ref,
    source_retrieved_at,
    status
  ) VALUES (
    p_pack_key,
    p_version,
    p_marketplace,
    p_format,
    p_currency,
    p_effective_from,
    p_effective_to,
    p_content,
    p_content_hash,
    p_source_ref,
    p_source_retrieved_at,
    p_status
  )
  ON CONFLICT (pack_key, version) DO NOTHING
  RETURNING * INTO v_row;

  IF FOUND THEN
    PERFORM public.nimphy_write_audit_log(
      NULL,
      'operator',
      'rule_pack.published',
      'rule_pack',
      v_row.id::text,
      p_correlation_id,
      jsonb_build_object(
        'pack_key', v_row.pack_key,
        'version', v_row.version,
        'content_hash', v_row.content_hash
      )
    );
    RETURN v_row;
  END IF;

  -- Conflict: re-read existing record and verify complete immutable metadata equality
  SELECT * INTO v_row
  FROM public.rule_packs
  WHERE pack_key = p_pack_key AND version = p_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rule Pack (%, %) could not be resolved after conflict', p_pack_key, p_version
      USING ERRCODE = 'P0001';
  END IF;

  IF v_row.status IS DISTINCT FROM p_status
     OR v_row.marketplace IS DISTINCT FROM p_marketplace
     OR v_row.format IS DISTINCT FROM p_format
     OR v_row.currency IS DISTINCT FROM p_currency
     OR v_row.effective_from IS DISTINCT FROM p_effective_from
     OR v_row.effective_to IS DISTINCT FROM p_effective_to
     OR v_row.content IS DISTINCT FROM p_content
     OR v_row.content_hash IS DISTINCT FROM p_content_hash
     OR v_row.source_ref IS DISTINCT FROM p_source_ref
     OR v_row.source_retrieved_at IS DISTINCT FROM p_source_retrieved_at
  THEN
    RAISE EXCEPTION 'Conflicting Rule Pack artifact for (%, %): immutable metadata or content differs from existing record', p_pack_key, p_version
      USING ERRCODE = '23505';
  END IF;

  RETURN v_row;
END;
$$;

-- Mandatory ADR-026 pre-finalization security:
-- Revoke PUBLIC execution in the same transaction; do NOT grant EXECUTE to nimphy_operator here.
REVOKE ALL ON FUNCTION public.nimphy_publish_rule_pack(
  text, text, text, text, char(3), date, date, jsonb, text, text, date, text, text
) FROM PUBLIC;
