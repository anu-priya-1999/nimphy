-- Nimphy Migration 006: Dossier Artifacts, Upload Recovery, and Durable Purge Lifecycle (STEP-023)
-- Implements ADR-013 two-artifact model (`dossier_artifacts`) without overloading `dossiers.storage_key`,
-- crash-recoverable upload intents (`dossier_upload_intents`), and durable external-object purge ledger
-- (`case_purge_jobs`, `case_purge_object_tasks`) while preserving strict immutability on `dossiers`
-- and `dossier_artifacts`.

-- -----------------------------------------------------------------------------
-- 1. Immutable Dossier Artifacts (ADR-013)
-- -----------------------------------------------------------------------------

CREATE TABLE public.dossier_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dossier_id uuid NOT NULL REFERENCES public.dossiers(id) ON DELETE CASCADE,
  artifact_kind text NOT NULL CHECK (artifact_kind IN ('canonical_document', 'pdf')),
  object_key text NOT NULL UNIQUE CHECK (char_length(trim(object_key)) > 0),
  sha256_hash text NOT NULL CHECK (sha256_hash ~ '^sha256:[0-9a-f]{64}$'),
  byte_length bigint NOT NULL CHECK (byte_length > 0),
  content_type text NOT NULL CHECK (char_length(trim(content_type)) > 0),
  schema_version text,
  renderer_version text,
  font_bundle_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dossier_id, artifact_kind),
  CHECK (
    (
      artifact_kind = 'canonical_document'
      AND schema_version IS NOT NULL
      AND char_length(trim(schema_version)) > 0
      AND renderer_version IS NULL
      AND font_bundle_version IS NULL
    )
    OR (
      artifact_kind = 'pdf'
      AND renderer_version IS NOT NULL
      AND char_length(trim(renderer_version)) > 0
      AND font_bundle_version IS NOT NULL
      AND char_length(trim(font_bundle_version)) > 0
    )
  )
);

CREATE INDEX dossier_artifacts_dossier_idx
  ON public.dossier_artifacts (dossier_id);

CREATE OR REPLACE FUNCTION public.nimphy_enforce_dossier_artifact_immutability()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'dossier_artifacts rows are immutable and cannot be updated' USING ERRCODE = 'P0001';
  ELSIF TG_OP = 'DELETE' THEN
    IF current_setting('nimphy.allow_purge', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'dossier_artifacts rows can only be deleted via the authorized purge procedure' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_dossier_artifacts_immutability
BEFORE UPDATE OR DELETE ON public.dossier_artifacts
FOR EACH ROW
EXECUTE FUNCTION public.nimphy_enforce_dossier_artifact_immutability();

REVOKE ALL ON FUNCTION public.nimphy_enforce_dossier_artifact_immutability() FROM PUBLIC;

GRANT SELECT, INSERT ON public.dossier_artifacts TO nimphy_app;
REVOKE UPDATE, DELETE ON public.dossier_artifacts FROM nimphy_app;
REVOKE INSERT, UPDATE, DELETE ON public.dossier_artifacts FROM nimphy_purge;

-- -----------------------------------------------------------------------------
-- 2. Durable Upload Intents & Orphan Reconciliation Outbox
-- -----------------------------------------------------------------------------

CREATE TABLE public.dossier_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.calculation_runs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES public.business_cases(id) ON DELETE CASCADE,
  target_dossier_id uuid NOT NULL UNIQUE,
  canonical_object_key text NOT NULL CHECK (char_length(trim(canonical_object_key)) > 0),
  canonical_sha256_hash text NOT NULL CHECK (canonical_sha256_hash ~ '^sha256:[0-9a-f]{64}$'),
  pdf_object_key text NOT NULL CHECK (char_length(trim(pdf_object_key)) > 0),
  pdf_sha256_hash text NOT NULL CHECK (pdf_sha256_hash ~ '^sha256:[0-9a-f]{64}$'),
  logical_pdf_hash text NOT NULL CHECK (logical_pdf_hash ~ '^sha256:[0-9a-f]{64}$'),
  status text NOT NULL CHECK (status IN ('uploading', 'completed', 'failed', 'orphaned_cleaned')),
  dossier_id uuid REFERENCES public.dossiers(id) ON DELETE SET NULL,
  last_error text,
  lease_expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX dossier_upload_intents_recovery_idx
  ON public.dossier_upload_intents (status, lease_expires_at)
  WHERE status IN ('uploading', 'failed');

CREATE INDEX dossier_upload_intents_active_lookup_idx
  ON public.dossier_upload_intents (run_id, user_id, logical_pdf_hash, created_at DESC)
  WHERE status IN ('uploading', 'failed');

CREATE INDEX dossier_upload_intents_object_keys_idx
  ON public.dossier_upload_intents (canonical_object_key, pdf_object_key)
  WHERE status IN ('uploading', 'completed');

GRANT SELECT, INSERT, UPDATE ON public.dossier_upload_intents TO nimphy_app;
REVOKE DELETE ON public.dossier_upload_intents FROM nimphy_app;

-- -----------------------------------------------------------------------------
-- 3. Durable External-Object Purge Ledger (Separate Mutable Record)
-- -----------------------------------------------------------------------------

CREATE TABLE public.case_purge_jobs (
  case_id uuid PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('pending_objects', 'ready_for_db_purge', 'completed', 'failed')),
  purge_attempts int NOT NULL DEFAULT 0 CHECK (purge_attempts >= 0),
  purge_last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE public.case_purge_object_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.case_purge_jobs(case_id) ON DELETE CASCADE,
  object_key text NOT NULL CHECK (char_length(trim(object_key)) > 0),
  artifact_kind text NOT NULL CHECK (artifact_kind IN ('canonical_document', 'pdf', 'legacy_storage_key')),
  status text NOT NULL CHECK (status IN ('pending', 'deleted', 'failed')),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, object_key)
);

CREATE INDEX case_purge_object_tasks_case_status_idx
  ON public.case_purge_object_tasks (case_id, status);

REVOKE ALL ON public.case_purge_jobs FROM PUBLIC, nimphy_app, nimphy_purge;
REVOKE ALL ON public.case_purge_object_tasks FROM PUBLIC, nimphy_app, nimphy_purge;

-- -----------------------------------------------------------------------------
-- 4. Security-Definer Purge Lifecycle Functions (nimphy_purge only)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.nimphy_prepare_case_purge(p_case_id uuid)
RETURNS TABLE (
  object_key text,
  artifact_kind text,
  status text,
  attempts int
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_status text;
BEGIN
  SELECT bc.status INTO v_status
  FROM public.business_cases bc
  WHERE bc.id = p_case_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Case % not found', p_case_id USING ERRCODE = 'P0002';
  END IF;

  IF v_status <> 'pending_deletion' THEN
    RAISE EXCEPTION 'Case % is not pending deletion (status is %)', p_case_id, v_status USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.case_purge_jobs (case_id, status)
  VALUES (p_case_id, 'pending_objects')
  ON CONFLICT (case_id) DO UPDATE
    SET status = CASE
      WHEN public.case_purge_jobs.status = 'completed' THEN 'completed'
      ELSE 'pending_objects'
    END,
    updated_at = now();

  -- Collect all dossier_artifacts object keys for this case
  INSERT INTO public.case_purge_object_tasks (case_id, object_key, artifact_kind, status)
  SELECT DISTINCT
    p_case_id,
    da.object_key,
    da.artifact_kind,
    'pending'
  FROM public.dossier_artifacts da
  INNER JOIN public.dossiers d ON d.id = da.dossier_id
  INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
  INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
  WHERE rev.case_id = p_case_id
  ON CONFLICT (case_id, object_key) DO NOTHING;

  -- Collect any legacy non-null dossiers.storage_key values
  INSERT INTO public.case_purge_object_tasks (case_id, object_key, artifact_kind, status)
  SELECT DISTINCT
    p_case_id,
    d.storage_key,
    'legacy_storage_key',
    'pending'
  FROM public.dossiers d
  INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
  INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
  WHERE rev.case_id = p_case_id
    AND d.storage_key IS NOT NULL
    AND char_length(trim(d.storage_key)) > 0
  ON CONFLICT (case_id, object_key) DO NOTHING;

  RETURN QUERY
  SELECT
    t.object_key,
    t.artifact_kind,
    t.status,
    t.attempts
  FROM public.case_purge_object_tasks t
  WHERE t.case_id = p_case_id
    AND t.status <> 'deleted'
  ORDER BY t.object_key;
END;
$$;

CREATE OR REPLACE FUNCTION public.nimphy_record_case_purge_task_result(
  p_case_id uuid,
  p_object_key text,
  p_succeeded boolean,
  p_error text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE public.case_purge_object_tasks
  SET
    status = CASE WHEN p_succeeded THEN 'deleted' ELSE 'failed' END,
    attempts = attempts + 1,
    last_error = CASE WHEN p_succeeded THEN NULL ELSE left(coalesce(p_error, 'unknown_error'), 500) END,
    updated_at = now()
  WHERE case_id = p_case_id
    AND object_key = p_object_key;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purge object task not found for case % and key %', p_case_id, p_object_key USING ERRCODE = 'P0002';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.nimphy_record_case_purge_failure(
  p_case_id uuid,
  p_error text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.case_purge_jobs (case_id, status, purge_attempts, purge_last_error)
  VALUES (p_case_id, 'failed', 1, left(coalesce(p_error, 'unknown_error'), 500))
  ON CONFLICT (case_id) DO UPDATE
    SET
      status = 'failed',
      purge_attempts = public.case_purge_jobs.purge_attempts + 1,
      purge_last_error = left(coalesce(p_error, 'unknown_error'), 500),
      updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.nimphy_list_pending_deletion_cases(p_limit int DEFAULT 50)
RETURNS TABLE (
  case_id uuid,
  deletion_requested_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT bc.id, bc.deletion_requested_at
  FROM public.business_cases bc
  WHERE bc.status = 'pending_deletion'
  ORDER BY bc.deletion_requested_at ASC NULLS FIRST, bc.id ASC
  LIMIT greatest(1, least(coalesce(p_limit, 50), 200));
END;
$$;

-- Update nimphy_purge_business_case to enforce external-object deletion before DB cascade
CREATE OR REPLACE FUNCTION public.nimphy_purge_business_case(p_case_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_status text;
  v_pending_objects int;
BEGIN
  SELECT status INTO v_status
  FROM public.business_cases
  WHERE id = p_case_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Case % not found', p_case_id USING ERRCODE = 'P0002';
  END IF;

  IF v_status <> 'pending_deletion' THEN
    RAISE EXCEPTION 'Case % is not pending deletion (status is %)', p_case_id, v_status USING ERRCODE = 'P0001';
  END IF;

  -- Enforce that all external dossier artifacts and legacy storage keys are durably deleted first
  SELECT count(*)::int INTO v_pending_objects
  FROM (
    SELECT da.object_key
    FROM public.dossier_artifacts da
    INNER JOIN public.dossiers d ON d.id = da.dossier_id
    INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
    INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
    WHERE rev.case_id = p_case_id
    UNION
    SELECT d.storage_key AS object_key
    FROM public.dossiers d
    INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
    INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
    WHERE rev.case_id = p_case_id
      AND d.storage_key IS NOT NULL
      AND char_length(trim(d.storage_key)) > 0
  ) AS ext_objs
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.case_purge_object_tasks t
    WHERE t.case_id = p_case_id
      AND t.object_key = ext_objs.object_key
      AND t.status = 'deleted'
  );

  IF v_pending_objects > 0 THEN
    RAISE EXCEPTION 'Case % has % external dossier object(s) not yet deleted', p_case_id, v_pending_objects
      USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.case_purge_object_tasks t
    WHERE t.case_id = p_case_id
      AND t.status <> 'deleted'
  ) THEN
    RAISE EXCEPTION 'Case % has unfinished purge object task(s)', p_case_id USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('nimphy.allow_purge', 'on', true);
  DELETE FROM public.business_cases WHERE id = p_case_id AND status = 'pending_deletion';

  UPDATE public.case_purge_jobs
  SET
    status = 'completed',
    purge_last_error = NULL,
    completed_at = now(),
    updated_at = now()
  WHERE case_id = p_case_id;
END;
$$;

REVOKE ALL ON FUNCTION public.nimphy_prepare_case_purge(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nimphy_record_case_purge_task_result(uuid, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nimphy_record_case_purge_failure(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nimphy_list_pending_deletion_cases(int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.nimphy_purge_business_case(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.nimphy_prepare_case_purge(uuid) TO nimphy_purge;
GRANT EXECUTE ON FUNCTION public.nimphy_record_case_purge_task_result(uuid, text, boolean, text) TO nimphy_purge;
GRANT EXECUTE ON FUNCTION public.nimphy_record_case_purge_failure(uuid, text) TO nimphy_purge;
GRANT EXECUTE ON FUNCTION public.nimphy_list_pending_deletion_cases(int) TO nimphy_purge;
GRANT EXECUTE ON FUNCTION public.nimphy_purge_business_case(uuid) TO nimphy_purge;
