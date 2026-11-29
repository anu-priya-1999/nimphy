# STEP-013 Implementation Record — Calculation Use-Case, API & Rule Pack Publishing

## 1. Summary

STEP-013 implements deterministic calculation execution, revision-level Rule Pack pinning, natural request idempotency, canonical results hashing, `EP-009` / `EP-010` / `EP-014` HTTP endpoints, Migration 003, least-privilege Rule Pack publishing, and the privileged post-Migration-003 DBA finalization procedure (`ADR-023`–`ADR-026`).

## 2. Architecture & Security Boundaries

- **Canonical Request & Results Hashing (`ADR-023`, `ADR-025`):**
  - `request_params_hash = hashCanonicalJson({ requestParamsSchemaVersion: 1, sensitivityDrivers })` with drivers sorted by UTF-16 code-point order and `costVariancePercent` normalized to canonical decimal strings without floats.
  - `results_hash = hashCanonicalJson(envelope)` over `resultsHashSchemaVersion: 1`, `revisionId`, `inputsHash`, `inputsSchemaVersion`, UTC `asOf`, `requestParamsHash`, normalized `sensitivityDrivers`, `rulePack` metadata, `engineVersion`, and normalized financial `results`. Presentation-only fields (`disclaimer`, `isIllustrative`, `createdAt`, `runId`, `missingEvidence`) and `trace` are excluded from `results_hash`.
- **Concurrency & Pinning (`ADR-024`):**
  - Fast-path idempotency read checks `(revision_id, engine_version, request_params_hash)` before selecting a Rule Pack.
  - Pure `@nimphy/calc-engine` execution runs outside the database transaction; failed calculations never open a pinning transaction.
  - Atomic persistence transaction pins `revision_rule_pack_selections` (`ON CONFLICT (revision_id) DO NOTHING` + re-read) and inserts `calculation_runs` (`ON CONFLICT (revision_id, engine_version, request_params_hash) DO NOTHING RETURNING`). Only the winning inserter writes `calculation.run_completed`.
  - Selection-race losers roll back, load the winning pinned Rule Pack by ID (even if `retired`), recompute, and re-enter persistence.
- **Least-Privilege Publishing & DBA Finalization (`ADR-026`):**
  - `nimphy_rule_publisher` (`NOLOGIN`, zero members) owns `public.nimphy_publish_rule_pack(...)` after `pnpm db:finalize-rule-publisher` (`DBA_DATABASE_URL`).
  - `nimphy_operator` cannot execute `nimphy_publish_rule_pack` before finalization, cannot write directly to `rule_packs`, and cannot assume `nimphy_rule_publisher` or `nimphy_migrator`.

## 3. Deployment Environment Configuration

- **Protected Environments & Secrets:**
  - `database-admin-finalization`: requires `DBA_DATABASE_URL` (PostgreSQL `SUPERUSER` / DBA credential) for `.github/workflows/db-finalize-rule-publisher.yml`.
  - `rule-pack-publishing`: requires `OPERATOR_DATABASE_URL` (`nimphy_operator_login` service-only credential) for `.github/workflows/publish-rule-pack.yml`.
  - Neither secret is exposed to pull-request workflows; `DBA_DATABASE_URL` is never present in the publisher workflow.

## 4. Remaining Limitations & Revisit Triggers

- `trace_hash` remains deferred (`ADR-023`).
- Rule Pack retirement (`retired` status transition) via a separate narrowly scoped operator function remains deferred (`ADR-026`).
- SHA-256 `results_hash` + immutability triggers protect against application-level tampering but not against a compromised database owner or superuser.
