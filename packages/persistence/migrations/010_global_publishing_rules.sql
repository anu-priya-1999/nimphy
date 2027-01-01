-- =============================================================================
-- Migration 010: Global Publishing Platform Infrastructure (STEP-044 Phase B)
-- Authoritative Architecture: docs/adr-030-decision-brief.md (Accepted 2026-12-31)
--                             docs/step-044-global-publishing-rules-blueprint.md
--                             ADR-024 (Calculation Pinning)
--                             ADR-026 (Rule Pack Publishing Least Privilege)
--
-- Forward-only migration compatible with PostgreSQL 16.16 and 18.6.
-- Safe on populated v1 databases: preserves all existing v1 rule_packs,
-- calculation_runs, revision_rule_pack_selections, and nimphy_publish_rule_pack.
--
-- IMPORTANT (ADR-026):
--   This migration runs as nimphy_migrator and creates public.nimphy_publish_rule_pack_v2(...)
--   with REVOKE ALL FROM PUBLIC. It intentionally does NOT grant EXECUTE to nimphy_operator
--   and does NOT transfer function ownership to nimphy_rule_publisher.
--   A separate privileged DBA finalization transaction (finalizeRulePublisherFunction)
--   must transfer ownership to nimphy_rule_publisher, grant EXECUTE to nimphy_operator,
--   and verify the security state for both v1 and v2 publish functions.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Platform Registry (Canonical Platform Identities & Configuration Metadata)
-- -----------------------------------------------------------------------------
-- Platform support is configuration-specific (via distribution_routes & rule_packs),
-- never a blanket platform-level boolean.
CREATE TABLE public.platform_registry (
  platform_id text PRIMARY KEY
    CHECK (platform_id ~ '^[a-z][a-z0-9_]{1,63}$'),
  display_name text NOT NULL
    CHECK (char_length(trim(display_name)) BETWEEN 1 AND 120),
  owner_entity text NOT NULL
    CHECK (char_length(trim(owner_entity)) BETWEEN 1 AND 200),
  provider_roles text[] NOT NULL
    CHECK (
      cardinality(provider_roles) >= 1
      AND provider_roles <@ ARRAY[
        'direct_retailer',
        'pod_network',
        'aggregator',
        'subscription_pool',
        'library_lending',
        'audiobook_distributor'
      ]::text[]
    ),
  supported_formats text[] NOT NULL
    CHECK (
      cardinality(supported_formats) >= 1
      AND supported_formats <@ ARRAY['ebook', 'paperback', 'hardcover', 'audiobook']::text[]
    ),
  supported_territories text[] NOT NULL
    CHECK (cardinality(supported_territories) >= 1),
  supported_currencies char(3)[] NOT NULL
    CHECK (cardinality(supported_currencies) >= 1),
  supported_business_models text[] NOT NULL DEFAULT ARRAY['retail_sale']::text[]
    CHECK (
      cardinality(supported_business_models) >= 1
      AND supported_business_models <@ ARRAY[
        'retail_sale',
        'wholesale_discount',
        'net_profit_split',
        'aggregator_pass_through',
        'pool_consumption',
        'library_lending'
      ]::text[]
    ),
  configuration_metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(configuration_metadata) = 'object'),
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'deprecated', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.platform_registry TO nimphy_app;
GRANT SELECT, INSERT, UPDATE ON public.platform_registry TO nimphy_operator;
GRANT SELECT ON public.platform_registry TO nimphy_rule_publisher;
REVOKE DELETE ON public.platform_registry FROM nimphy_app, nimphy_operator, nimphy_rule_publisher, nimphy_purge;
REVOKE INSERT, UPDATE ON public.platform_registry FROM nimphy_app, nimphy_rule_publisher, nimphy_purge;

-- -----------------------------------------------------------------------------
-- 2. Source Registry (Authoritative Evidence, Licensing & Freshness Governance)
-- -----------------------------------------------------------------------------
-- Distinguishes official first-party documentation, authorized contractual evidence,
-- and third-party reference-only datasets. Third-party datasets may never
-- independently authorize production rules.
CREATE TABLE public.source_registry (
  source_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id text NOT NULL REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  authority_type text NOT NULL
    CHECK (authority_type IN (
      'official_first_party_doc',
      'official_partner_api',
      'authorized_contractual_evidence',
      'third_party_reference_only'
    )),
  source_type text NOT NULL
    CHECK (source_type IN (
      'official_help_doc',
      'official_rate_card',
      'partner_api',
      'contractual_evidence',
      'third_party_dataset'
    )),
  first_party_url text,
  license_type text NOT NULL
    CHECK (char_length(trim(license_type)) BETWEEN 1 AND 120),
  licensing_status text NOT NULL
    CHECK (licensing_status IN (
      'verified_official',
      'authorized_contractual',
      'reference_only',
      'unverified'
    )),
  retrieved_at date NOT NULL,
  last_verified_at date NOT NULL,
  next_review_due_at date,
  effective_from date NOT NULL,
  effective_to date,
  superseded_by_source_id uuid REFERENCES public.source_registry(source_id) ON DELETE RESTRICT,
  verification_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  CHECK (last_verified_at >= retrieved_at),
  CHECK (next_review_due_at IS NULL OR next_review_due_at >= last_verified_at),
  CHECK (superseded_by_source_id IS NULL OR superseded_by_source_id <> source_id),
  CHECK (
    authority_type <> 'third_party_reference_only'
    OR licensing_status = 'reference_only'
  ),
  CHECK (
    source_type <> 'third_party_dataset'
    OR authority_type = 'third_party_reference_only'
  )
);

CREATE INDEX source_registry_platform_idx
  ON public.source_registry (platform_id, effective_from, effective_to);

CREATE INDEX source_registry_review_idx
  ON public.source_registry (next_review_due_at)
  WHERE next_review_due_at IS NOT NULL;

CREATE OR REPLACE FUNCTION public.nimphy_enforce_source_registry_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_referenced boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.rule_packs WHERE source_id = OLD.source_id
  ) INTO v_is_referenced;

  IF TG_OP = 'DELETE' THEN
    IF v_is_referenced THEN
      RAISE EXCEPTION 'Source registry record % is referenced by rule_packs and cannot be deleted', OLD.source_id
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND v_is_referenced THEN
    IF NEW.platform_id IS DISTINCT FROM OLD.platform_id
       OR NEW.authority_type IS DISTINCT FROM OLD.authority_type
       OR NEW.source_type IS DISTINCT FROM OLD.source_type
       OR NEW.first_party_url IS DISTINCT FROM OLD.first_party_url
       OR NEW.license_type IS DISTINCT FROM OLD.license_type
       OR NEW.licensing_status IS DISTINCT FROM OLD.licensing_status
       OR NEW.retrieved_at IS DISTINCT FROM OLD.retrieved_at
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.effective_to IS DISTINCT FROM OLD.effective_to THEN
      RAISE EXCEPTION 'Historical source registry fields on % are immutable once referenced by rule_packs', OLD.source_id
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_source_registry_immutability
BEFORE UPDATE OR DELETE ON public.source_registry
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_source_registry_immutability();

REVOKE ALL ON FUNCTION public.nimphy_enforce_source_registry_immutability() FROM PUBLIC;

GRANT SELECT ON public.source_registry TO nimphy_app;
GRANT SELECT, INSERT, UPDATE ON public.source_registry TO nimphy_operator;
GRANT SELECT ON public.source_registry TO nimphy_rule_publisher;
REVOKE DELETE ON public.source_registry FROM nimphy_app, nimphy_operator, nimphy_rule_publisher, nimphy_purge;
REVOKE INSERT, UPDATE ON public.source_registry FROM nimphy_app, nimphy_rule_publisher, nimphy_purge;

-- -----------------------------------------------------------------------------
-- 3. Distribution Routes (Acyclic DAG, Max 4 Hops, Explicit Fee Basis)
-- -----------------------------------------------------------------------------
CREATE TABLE public.distribution_routes (
  route_id text PRIMARY KEY
    CHECK (route_id ~ '^[a-z][a-z0-9_]{1,63}$'),
  origin_platform_id text NOT NULL REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  downstream_platform_id text REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  hop_chain text[] NOT NULL
    CHECK (cardinality(hop_chain) BETWEEN 1 AND 4),
  hop_count int NOT NULL
    CHECK (hop_count BETWEEN 1 AND 4),
  business_model text NOT NULL
    CHECK (business_model IN (
      'retail_sale',
      'wholesale_discount',
      'net_profit_split',
      'aggregator_pass_through',
      'pool_consumption',
      'library_lending'
    )),
  fee_basis text NOT NULL
    CHECK (fee_basis IN ('of_retail_list', 'of_downstream_net')),
  coverage_status text NOT NULL DEFAULT 'discovered'
    CHECK (coverage_status IN (
      'discovered',
      'source_verified',
      'model_validated',
      'production_supported',
      'pending_verification',
      'unsupported_awaiting_evidence'
    )),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (hop_count = cardinality(hop_chain)),
  CHECK (hop_chain[1] = origin_platform_id),
  CHECK (
    downstream_platform_id IS NULL
    OR (
      downstream_platform_id <> origin_platform_id
      AND hop_chain[cardinality(hop_chain)] = downstream_platform_id
    )
  )
);

CREATE INDEX distribution_routes_origin_idx
  ON public.distribution_routes (origin_platform_id, coverage_status);

CREATE OR REPLACE FUNCTION public.nimphy_validate_distribution_route_dag()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_total_count int;
  v_distinct_count int;
  v_hop text;
  v_exists boolean;
BEGIN
  v_total_count := cardinality(NEW.hop_chain);
  SELECT count(DISTINCT h) INTO v_distinct_count
  FROM unnest(NEW.hop_chain) AS h;

  IF v_distinct_count <> v_total_count THEN
    RAISE EXCEPTION 'Distribution route % contains a cycle in hop_chain', NEW.route_id
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_hop IN ARRAY NEW.hop_chain LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.platform_registry WHERE platform_id = v_hop
    ) INTO v_exists;
    IF NOT v_exists THEN
      RAISE EXCEPTION 'Distribution route % references unknown platform_id "%" in hop_chain', NEW.route_id, v_hop
        USING ERRCODE = '23503';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_distribution_routes_validate_dag
BEFORE INSERT OR UPDATE ON public.distribution_routes
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_validate_distribution_route_dag();

REVOKE ALL ON FUNCTION public.nimphy_validate_distribution_route_dag() FROM PUBLIC;

GRANT SELECT ON public.distribution_routes TO nimphy_app;
GRANT SELECT, INSERT, UPDATE ON public.distribution_routes TO nimphy_operator;
GRANT SELECT ON public.distribution_routes TO nimphy_rule_publisher;
REVOKE DELETE ON public.distribution_routes FROM nimphy_app, nimphy_operator, nimphy_rule_publisher, nimphy_purge;
REVOKE INSERT, UPDATE ON public.distribution_routes FROM nimphy_app, nimphy_rule_publisher, nimphy_purge;

-- -----------------------------------------------------------------------------
-- 4. Contractual Agreements & Amendments (Tenant-Scoped, Immutable Evidence)
-- -----------------------------------------------------------------------------
CREATE TABLE public.contractual_agreements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  platform_id text NOT NULL REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  agreement_key text NOT NULL
    CHECK (char_length(trim(agreement_key)) BETWEEN 1 AND 120),
  agreement_version int NOT NULL
    CHECK (agreement_version >= 1),
  supersedes_agreement_id uuid REFERENCES public.contractual_agreements(id) ON DELETE RESTRICT,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('pending_verification', 'verified', 'expired', 'revoked')),
  effective_from date NOT NULL,
  effective_to date,
  coverage_scope jsonb NOT NULL
    CHECK (jsonb_typeof(coverage_scope) = 'object' AND coverage_scope ? 'platformId'),
  terms jsonb NOT NULL
    CHECK (jsonb_typeof(terms) = 'object'),
  content_hash text NOT NULL
    CHECK (content_hash ~ '^sha256:[0-9a-f]{64}$'),
  source_ref text NOT NULL
    CHECK (char_length(trim(source_ref)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, agreement_key, agreement_version),
  UNIQUE (id, user_id, platform_id),
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  CHECK (supersedes_agreement_id IS NULL OR supersedes_agreement_id <> id)
);

CREATE INDEX contractual_agreements_user_platform_idx
  ON public.contractual_agreements (user_id, platform_id, verification_status, effective_from, effective_to);

CREATE TABLE public.contractual_amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  agreement_id uuid NOT NULL,
  platform_id text NOT NULL REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  amendment_key text NOT NULL
    CHECK (char_length(trim(amendment_key)) BETWEEN 1 AND 120),
  amendment_version int NOT NULL
    CHECK (amendment_version >= 1),
  supersedes_amendment_id uuid REFERENCES public.contractual_amendments(id) ON DELETE RESTRICT,
  verification_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (verification_status IN ('pending_verification', 'verified', 'expired', 'revoked')),
  effective_from date NOT NULL,
  effective_to date,
  coverage_scope jsonb NOT NULL
    CHECK (jsonb_typeof(coverage_scope) = 'object' AND coverage_scope ? 'platformId'),
  terms jsonb NOT NULL
    CHECK (jsonb_typeof(terms) = 'object'),
  content_hash text NOT NULL
    CHECK (content_hash ~ '^sha256:[0-9a-f]{64}$'),
  executed_evidence_ref text NOT NULL
    CHECK (char_length(trim(executed_evidence_ref)) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agreement_id, user_id, platform_id)
    REFERENCES public.contractual_agreements(id, user_id, platform_id) ON DELETE RESTRICT,
  UNIQUE (user_id, amendment_key, amendment_version),
  CHECK (effective_to IS NULL OR effective_to > effective_from),
  CHECK (supersedes_amendment_id IS NULL OR supersedes_amendment_id <> id)
);

CREATE INDEX contractual_amendments_user_agreement_idx
  ON public.contractual_amendments (user_id, agreement_id, verification_status, effective_from, effective_to);

CREATE OR REPLACE FUNCTION public.nimphy_enforce_contractual_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Contractual records cannot be deleted outside authorized purge procedures'
        USING ERRCODE = 'P0001';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.verification_status IN ('verified', 'expired', 'revoked') THEN
      IF NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.platform_id IS DISTINCT FROM OLD.platform_id
         OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
         OR NEW.effective_to IS DISTINCT FROM OLD.effective_to
         OR NEW.coverage_scope IS DISTINCT FROM OLD.coverage_scope
         OR NEW.terms IS DISTINCT FROM OLD.terms
         OR NEW.content_hash IS DISTINCT FROM OLD.content_hash THEN
        RAISE EXCEPTION 'Verified/historical contractual terms, scope, and effective dates are immutable'
          USING ERRCODE = 'P0001';
      END IF;
      IF OLD.verification_status IN ('expired', 'revoked')
         AND NEW.verification_status IS DISTINCT FROM OLD.verification_status THEN
        RAISE EXCEPTION 'Expired or revoked contractual records cannot change verification_status'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_contractual_agreements_immutability
BEFORE UPDATE OR DELETE ON public.contractual_agreements
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_contractual_immutability();

CREATE TRIGGER trg_contractual_amendments_immutability
BEFORE UPDATE OR DELETE ON public.contractual_amendments
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_contractual_immutability();

REVOKE ALL ON FUNCTION public.nimphy_enforce_contractual_immutability() FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON public.contractual_agreements TO nimphy_app;
REVOKE DELETE ON public.contractual_agreements FROM nimphy_app;
REVOKE INSERT, UPDATE ON public.contractual_agreements FROM nimphy_purge;

GRANT SELECT, INSERT, UPDATE ON public.contractual_amendments TO nimphy_app;
REVOKE DELETE ON public.contractual_amendments FROM nimphy_app;
REVOKE INSERT, UPDATE ON public.contractual_amendments FROM nimphy_purge;

-- -----------------------------------------------------------------------------
-- 5. Extend rule_packs & calculation_runs (Populated-DB Safe, Preserves v1)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'rule_packs'
      AND c.contype = 'c'
      AND (
        pg_get_constraintdef(c.oid) ILIKE '%format%'
        OR pg_get_constraintdef(c.oid) ILIKE '%currency%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.rule_packs DROP CONSTRAINT %I;', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.rule_packs
  ADD CONSTRAINT rule_packs_format_v2_chk
    CHECK (format IN ('ebook', 'paperback', 'hardcover', 'audiobook')),
  ADD CONSTRAINT rule_packs_currency_v2_chk
    CHECK (currency ~ '^[A-Z]{3}$'),
  ADD COLUMN schema_version int NOT NULL DEFAULT 1
    CHECK (schema_version IN (1, 2)),
  ADD COLUMN platform_id text REFERENCES public.platform_registry(platform_id) ON DELETE RESTRICT,
  ADD COLUMN route_id text REFERENCES public.distribution_routes(route_id) ON DELETE RESTRICT,
  ADD COLUMN territory text NOT NULL DEFAULT 'GLOBAL'
    CHECK (char_length(trim(territory)) > 0),
  ADD COLUMN business_model text NOT NULL DEFAULT 'retail_sale'
    CHECK (business_model IN (
      'retail_sale',
      'wholesale_discount',
      'net_profit_split',
      'aggregator_pass_through',
      'pool_consumption',
      'library_lending'
    )),
  ADD COLUMN variant_key text NOT NULL DEFAULT 'default'
    CHECK (char_length(trim(variant_key)) > 0),
  ADD COLUMN eligibility_mode text NOT NULL DEFAULT 'public_standard'
    CHECK (eligibility_mode IN (
      'public_standard',
      'requires_exclusivity',
      'requires_contractual_agreement'
    )),
  ADD COLUMN dimensions jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(dimensions) = 'object'),
  ADD COLUMN coverage_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (coverage_status IN (
      'discovered',
      'source_verified',
      'model_validated',
      'production_supported',
      'pending_verification',
      'unsupported_awaiting_evidence'
    )),
  ADD COLUMN source_id uuid REFERENCES public.source_registry(source_id) ON DELETE RESTRICT,
  ADD COLUMN supersedes_pack_id uuid REFERENCES public.rule_packs(id) ON DELETE RESTRICT,
  ADD CONSTRAINT rule_packs_production_supported_evidence_chk
    CHECK (
      coverage_status <> 'production_supported'
      OR (
        schema_version = 2
        AND platform_id IS NOT NULL
        AND route_id IS NOT NULL
        AND source_id IS NOT NULL
      )
    );

CREATE INDEX rule_packs_v2_selection_idx
  ON public.rule_packs (
    schema_version,
    platform_id,
    route_id,
    territory,
    format,
    currency,
    variant_key,
    business_model,
    coverage_status,
    status,
    effective_from,
    effective_to
  );

-- Update immutability trigger on rule_packs to protect v2 metadata columns too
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
      IF NEW.schema_version IS DISTINCT FROM OLD.schema_version
         OR NEW.platform_id IS DISTINCT FROM OLD.platform_id
         OR NEW.route_id IS DISTINCT FROM OLD.route_id
         OR NEW.territory IS DISTINCT FROM OLD.territory
         OR NEW.business_model IS DISTINCT FROM OLD.business_model
         OR NEW.variant_key IS DISTINCT FROM OLD.variant_key
         OR NEW.eligibility_mode IS DISTINCT FROM OLD.eligibility_mode
         OR NEW.dimensions IS DISTINCT FROM OLD.dimensions
         OR NEW.source_id IS DISTINCT FROM OLD.source_id
         OR NEW.supersedes_pack_id IS DISTINCT FROM OLD.supersedes_pack_id THEN
        RAISE EXCEPTION 'v2 selection and lineage metadata cannot be modified on published or retired rule packs' USING ERRCODE = 'P0001';
      END IF;
      IF NEW.coverage_status IS DISTINCT FROM OLD.coverage_status THEN
        IF NOT (
          OLD.coverage_status = 'production_supported'
          AND NEW.coverage_status IN ('pending_verification', 'unsupported_awaiting_evidence')
        ) THEN
          RAISE EXCEPTION 'Published rule pack coverage_status may only demote from production_supported to pending_verification or unsupported_awaiting_evidence'
            USING ERRCODE = 'P0001';
        END IF;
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

-- Extend calculation_runs with nullable v2 execution manifest & contract links
ALTER TABLE public.calculation_runs
  ADD COLUMN execution_manifest jsonb
    CHECK (execution_manifest IS NULL OR jsonb_typeof(execution_manifest) = 'object'),
  ADD COLUMN fx_snapshot_hash text
    CHECK (fx_snapshot_hash IS NULL OR fx_snapshot_hash ~ '^sha256:[0-9a-f]{64}$'),
  ADD COLUMN contractual_agreement_id uuid REFERENCES public.contractual_agreements(id) ON DELETE RESTRICT,
  ADD COLUMN contractual_amendment_id uuid REFERENCES public.contractual_amendments(id) ON DELETE RESTRICT;

-- -----------------------------------------------------------------------------
-- 6. Least-Privilege v2 Rule Pack Publishing Function (ADR-026)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.nimphy_publish_rule_pack_v2(
  p_pack_key text,
  p_version text,
  p_marketplace text,
  p_platform_id text,
  p_route_id text,
  p_territory text,
  p_format text,
  p_currency char(3),
  p_business_model text,
  p_variant_key text,
  p_eligibility_mode text,
  p_dimensions jsonb,
  p_coverage_status text,
  p_effective_from date,
  p_effective_to date,
  p_content jsonb,
  p_content_hash text,
  p_source_id uuid,
  p_source_ref text,
  p_source_retrieved_at date,
  p_supersedes_pack_id uuid DEFAULT NULL,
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
  v_authority_type text;
  v_licensing_status text;
  v_source_platform_id text;
BEGIN
  IF p_status IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Only published Rule Packs may be inserted via nimphy_publish_rule_pack_v2 (got "%")', coalesce(p_status, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_coverage_status IS DISTINCT FROM 'production_supported' THEN
    RAISE EXCEPTION 'v2 Rule Pack publication requires coverage_status = production_supported (got "%")', coalesce(p_coverage_status, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_pack_key IS NULL OR char_length(trim(p_pack_key)) = 0 OR char_length(p_pack_key) > 200 THEN
    RAISE EXCEPTION 'Invalid pack_key for v2 Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF current_setting('nimphy.environment', true) = 'production' AND p_pack_key LIKE 'TEST_%' THEN
    RAISE EXCEPTION 'Synthetic TEST_* Rule Packs cannot be published in production' USING ERRCODE = '42501';
  END IF;

  IF p_version IS NULL OR p_version !~ '^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$' THEN
    RAISE EXCEPTION 'Invalid SemVer version "%" for v2 Rule Pack publication', coalesce(p_version, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_platform_id IS NULL OR p_route_id IS NULL OR p_source_id IS NULL THEN
    RAISE EXCEPTION 'platform_id, route_id, and source_id are required for v2 Rule Pack publication'
      USING ERRCODE = '22023';
  END IF;

  SELECT authority_type, licensing_status, platform_id
  INTO v_authority_type, v_licensing_status, v_source_platform_id
  FROM public.source_registry
  WHERE source_id = p_source_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced source_id % does not exist in source_registry', p_source_id
      USING ERRCODE = '23503';
  END IF;

  IF v_authority_type = 'third_party_reference_only'
     OR v_licensing_status NOT IN ('verified_official', 'authorized_contractual') THEN
    RAISE EXCEPTION 'Source % (authority_type=%, licensing_status=%) cannot authorize production v2 Rule Packs',
      p_source_id, v_authority_type, v_licensing_status
      USING ERRCODE = '42501';
  END IF;

  IF v_source_platform_id IS DISTINCT FROM p_platform_id THEN
    RAISE EXCEPTION 'Source % belongs to platform "%", not "%"', p_source_id, v_source_platform_id, p_platform_id
      USING ERRCODE = '22023';
  END IF;

  IF p_format IS NULL OR p_format NOT IN ('ebook', 'paperback', 'hardcover', 'audiobook') THEN
    RAISE EXCEPTION 'Invalid format "%" for v2 Rule Pack publication', coalesce(p_format, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_currency IS NULL OR p_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'Invalid currency "%" for v2 Rule Pack publication', coalesce(p_currency, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_effective_from IS NULL THEN
    RAISE EXCEPTION 'effective_from is required for v2 Rule Pack publication' USING ERRCODE = '22023';
  END IF;

  IF p_effective_to IS NOT NULL AND p_effective_to <= p_effective_from THEN
    RAISE EXCEPTION 'effective_to (%) must be strictly after effective_from (%)', p_effective_to, p_effective_from
      USING ERRCODE = '22023';
  END IF;

  IF p_content_hash IS NULL OR p_content_hash !~ '^sha256:[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid content_hash format "%" for v2 Rule Pack publication', coalesce(p_content_hash, '<null>')
      USING ERRCODE = '22023';
  END IF;

  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'v2 Rule Pack content must be a JSON object' USING ERRCODE = '22023';
  END IF;

  IF (p_content ->> 'schemaVersion') IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'v2 Rule Pack content.schemaVersion must be 2' USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_content ? 'coverage'
    AND p_content ? 'route'
    AND p_content ? 'rounding'
    AND p_content ? 'royaltyFormula'
    AND p_content ? 'taxAndDeductionPolicy'
    AND p_content ? 'eligibility'
  ) THEN
    RAISE EXCEPTION 'v2 Rule Pack content missing required top-level keys' USING ERRCODE = '22023';
  END IF;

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
    status,
    schema_version,
    platform_id,
    route_id,
    territory,
    business_model,
    variant_key,
    eligibility_mode,
    dimensions,
    coverage_status,
    source_id,
    supersedes_pack_id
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
    p_status,
    2,
    p_platform_id,
    p_route_id,
    p_territory,
    p_business_model,
    p_variant_key,
    p_eligibility_mode,
    coalesce(p_dimensions, '{}'::jsonb),
    p_coverage_status,
    p_source_id,
    p_supersedes_pack_id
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

  SELECT * INTO v_row
  FROM public.rule_packs
  WHERE pack_key = p_pack_key AND version = p_version;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'v2 Rule Pack (%, %) could not be resolved after conflict', p_pack_key, p_version
      USING ERRCODE = 'P0001';
  END IF;

  IF v_row.status IS DISTINCT FROM p_status
     OR v_row.schema_version IS DISTINCT FROM 2
     OR v_row.platform_id IS DISTINCT FROM p_platform_id
     OR v_row.route_id IS DISTINCT FROM p_route_id
     OR v_row.territory IS DISTINCT FROM p_territory
     OR v_row.format IS DISTINCT FROM p_format
     OR v_row.currency IS DISTINCT FROM p_currency
     OR v_row.business_model IS DISTINCT FROM p_business_model
     OR v_row.variant_key IS DISTINCT FROM p_variant_key
     OR v_row.eligibility_mode IS DISTINCT FROM p_eligibility_mode
     OR v_row.effective_from IS DISTINCT FROM p_effective_from
     OR v_row.effective_to IS DISTINCT FROM p_effective_to
     OR v_row.content IS DISTINCT FROM p_content
     OR v_row.content_hash IS DISTINCT FROM p_content_hash
     OR v_row.source_id IS DISTINCT FROM p_source_id
     OR v_row.source_ref IS DISTINCT FROM p_source_ref
     OR v_row.source_retrieved_at IS DISTINCT FROM p_source_retrieved_at
  THEN
    RAISE EXCEPTION 'Conflicting v2 Rule Pack artifact for (%, %): immutable metadata or content differs from existing record', p_pack_key, p_version
      USING ERRCODE = '23505';
  END IF;

  RETURN v_row;
END;
$$;

-- Mandatory ADR-026 pre-finalization security:
-- Revoke PUBLIC execution in the same transaction; do NOT grant EXECUTE to nimphy_operator here.
REVOKE ALL ON FUNCTION public.nimphy_publish_rule_pack_v2(
  text, text, text, text, text, text, text, char(3), text, text, text, jsonb, text, date, date, jsonb, text, uuid, text, date, uuid, text, text
) FROM PUBLIC;
