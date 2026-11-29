# STEP-013 — Calculation Use-Case, API (EP-009, EP-010, EP-014), Migration 003, and Least-Privilege Rule Pack Publishing

**Authorization:** Explicitly approved by repository owner on 2026-11-29.

## Scope

1. **Database & Migration 003 (`003_calculations_and_rule_pack_publishing.sql`):**

   - Fail-closed preflight check aborting if `public.rule_packs` or `public.calculation_runs` has unbackfilled historical rows.
   - `rule_packs` selection metadata (`marketplace`, `format`, `currency`) with `CHECK` constraints, `rule_packs_selection_idx`, and hardened `nimphy_enforce_rule_pack_immutability`.
   - `calculation_runs.request_params_hash` with `UNIQUE (revision_id, engine_version, request_params_hash)` while preserving `UNIQUE (revision_id, rule_pack_id, engine_version, results_hash)`.
   - Immutable `revision_rule_pack_selections` keyed by `revision_id` with `trg_revision_rule_pack_selections_immutability`.
   - Narrow `SECURITY DEFINER` function `public.nimphy_publish_rule_pack(...)` with `SET search_path = public, pg_temp`, schema-qualified references, `REVOKE ALL FROM PUBLIC`, and no `EXECUTE` grant to `nimphy_operator` prior to DBA finalization.

2. **Database Roles, Bootstrap & Privileged DBA Finalization (`ADR-026`):**

   - `bootstrap.sql`, `bootstrap.ts`, `scripts/db-bootstrap.mjs`, and `tests/db/test-helper.ts` provision and audit `nimphy_operator`, `nimphy_operator_login` (`INHERIT FALSE, SET TRUE`), and `nimphy_rule_publisher` (zero members).
   - `finalizeRulePublisherFunction` / `verifyRulePublisherFinalization` and `scripts/db-finalize-rule-publisher.mjs` (`pnpm db:finalize-rule-publisher`, `DBA_DATABASE_URL` only).

3. **Calculation Use-Case, Canonical Hashing & API (`EP-009`, `EP-010`, `EP-014`):**

   - `PgRulePackRepository` and `PgCalculationRepository` in `@nimphy/persistence`.
   - Strict request validation, canonical decimal normalization, UTF-16 driver ordering, `request_params_hash`, and `results_hash` (`ADR-023`, `ADR-025`).
   - Revision-level Rule Pack pinning, race-loser retry, and `INSERT ... ON CONFLICT DO NOTHING RETURNING` audit atomicity (`ADR-024`).
   - Thin Next.js App Router handlers for `EP-009`, `EP-010`, and `EP-014`.

4. **Trusted Rule Pack Publisher & Protected Workflows:**
   - `apps/web/lib/rules/publisher.ts` and `scripts/publish-rule-pack.mjs` (`pnpm rule-pack:publish`).
   - `.github/workflows/publish-rule-pack.yml` (`rule-pack-publishing` environment, `OPERATOR_DATABASE_URL`) and `.github/workflows/db-finalize-rule-publisher.yml` (`database-admin-finalization` environment, `DBA_DATABASE_URL`).
