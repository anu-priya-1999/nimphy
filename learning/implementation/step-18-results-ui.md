# STEP-018 Implementation Record — Results UI

- **Step:** STEP-018 (Results UI)
- **Status:** Implemented — Awaiting Formal Owner Review (2026-12-07)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`

## Summary of Changes

1. **Client Validation & API Client (`apps/web/lib/calculations/shared-validation.ts`, `apps/web/lib/api/client.ts`):**

   - Added browser-safe DTO contracts (`CalculationRunClientDto`, `RulePackClientDto`, `CalculationTraceClientDto`) matching EP-009, EP-010, and EP-014.
   - Added `validateRunCalculationRequestBody` enforcing 1–3 unique sensitivity drivers (`units`, `listPriceMinor`, `costVariancePercent`), strict positive integer/decimal rules, and unknown-key rejection.
   - Added `mapCalculationApiErrorMessage` covering `ERR-AUTH-001/002`, `ERR-RES-001`, `ERR-VAL-001/002`, `ERR-CALC-001/002`, and `ERR-SYS-001`.
   - Added `runCalculationApi`, `getCalculationRunApi`, and `getRulePackApi` to `apps/web/lib/api/client.ts`.

2. **Calculation Trigger & Results Route (`apps/web/components/cases/`, `apps/web/app/cases/[id]/runs/[runId]/page.tsx`):**

   - Added `RunCalculationPanel` integrated into `CaseInputsForm` on `/cases/[id]/inputs`.
   - Added server-rendered `/cases/[id]/runs/[runId]` page enforcing `requirePageUser`, case ownership/`pending_deletion` 404 guard, run ownership 404 guard, and `revRow.revision.caseId === caseData.id` case-to-run membership verification.
   - Added `CaseResultsView` composing `DisclaimerBanner`, missing-evidence callout, `RulePackChip`, `ScenarioTable`, `BreakEvenCard`, `SensitivityChart`, and `TraceViewer`.

3. **Domain Visualization Components (`apps/web/components/domain/`):**
   - `ScenarioTable`: Responsive Low/Base/High tabs on mobile, accessible `Table` on desktop, server ordering indicators, zero financial arithmetic.
   - `BreakEvenCard`: Reachable metrics and explicit `ZERO_CONTRIBUTION` / `NEGATIVE_CONTRIBUTION` explanations without fabricated zero outputs.
   - `SensitivityChart`: Preserves server-ranked driver order, renders diverging SVG bars + accessible `Table` alternative.
   - `TraceViewer`: Lazy-loads `?include=trace` on user action with loading, empty, error/retry, and keyboard-accessible tab panels.
   - `RulePackChip`: Displays immutable `ruleRef` (with `TEST_*` synthetic badge) and optional EP-014 metadata lookup.

## 4. Dirty-State Propagation & Unsaved Edits Warning

- `CaseInputsFormState` (`apps/web/components/cases/case-inputs-state.ts`) stores `savedSignature` (computed by `computeFormInputsSignature`) when initialized from a saved revision or empty state, and updates `savedSignature` upon `SAVE_SUCCEEDED`.
- `isCaseInputsDirty(state)` compares `computeFormInputsSignature(state) !== state.savedSignature`.
- `CaseInputsForm` passes `hasUnsavedChanges={isCaseInputsDirty(state)}` to `RunCalculationPanel`.
- When `revisionNo !== null && hasUnsavedChanges`, `RunCalculationPanel` renders `<Callout variant="warning" title="Unsaved input edits">` clarifying that running a calculation evaluates saved `Revision #N` and advising the user to save a new revision first to include latest edits.
- Verified by unit/component tests in `apps/web/components/cases/cases-ui.test.tsx` (edit -> warning appears -> revert -> warning clears -> save new revision -> target updates and warning clears) and `apps/web/components/cases/run-calculation-panel.test.tsx`.

## 5. Authorization & Ownership Coverage (Mocked vs. PostgreSQL)

- **API-Level Regression Coverage (`apps/web/lib/calculations/calculations-api.test.ts` — Mocked Repositories):**
  - Verifies unauthenticated `401 ERR-AUTH-001` on `EP-009` (`POST /api/v1/cases/{caseId}/revisions/{n}/runs`) and `EP-010` (`GET /api/v1/runs/{runId}`).
  - Verifies non-owner `404 ERR-RES-001` isolation on `EP-009` and `EP-010` (both default and `?include=trace`), confirming non-disclosing error payloads (`title: 'Resource not found'`, no `detail`, no `trace`) and zero `insertCalculationRunIfAbsent` side effects.
- **SSR Page Regression Coverage (`apps/web/app/cases/[id]/runs/[runId]/page.test.tsx` — Mocked Guards & Repositories):**
  - Verifies `CaseRunResultsPage` allows the owner when the run belongs to the requested case, and calls `notFound()` for: (1) non-owner case access, (2) non-owner calculation-run access even when the user owns the URL case, and (3) owner access to a run belonging to a different owned case (`revRow.revision.caseId !== caseData.id` mismatch).
- **PostgreSQL Integration Coverage (`tests/db/`):**
  - Real PostgreSQL ownership, two-phase deletion, and calculation concurrency/immutability tests reside in `tests/db/cases-revisions.db.test.ts` and `tests/db/step-013-calculations-and-publishing.db.test.ts`.
  - **Not executed in this final pass:** `pnpm test:db` (`scripts/run-db-tests.mjs`) hardcodes `testPort = 5433` (no alternate port option when `DATABASE_URL` is unset), port `5433` (`127.0.0.1:5433` / `[::1]:5433`) is bound on this host by `wslrelay.exe` (PID `25476`), and neither `nimphy_dev` nor `nimphy_e2e` is a dedicated superuser-accessible test database for `CREATE DATABASE` / `CREATE ROLE`.

## 6. Final Playwright E2E Verification (`pnpm test:e2e`)

- **Environment Restoration:** Loaded `.env.local` and `apps/web/.env.local` into the process environment (with `NO_PROXY=localhost,127.0.0.1` to bypass the host HTTP proxy for `webServer` readiness), preserving Clerk authentication and `E2E_DATABASE_URL` (`nimphy_e2e`) isolation.
- **Earlier Runs (6 of 7 unique tests passed across two runs; authenticated `evidence-flow` failed in both):**
  - **Run 1 (default `60s` timeout):** `5/7` passed (`clerk-setup`, `case-flow.spec.ts` redirect `1/2`, `evidence-flow.spec.ts` redirect `1/2`, `results-flow.spec.ts` **`2/2`** in `8.4s` and `47.8s`); `2/7` failed (`case-flow.spec.ts` authenticated test hit `60s` timeout during `next dev` save; `evidence-flow.spec.ts` authenticated test hit `503` on `POST /api/v1/cases`).
  - **Run 2 (`--timeout=120000`):** `5/7` passed (`clerk-setup`, `case-flow.spec.ts` `2/2`, `evidence-flow.spec.ts` redirect `1/2`, `results-flow.spec.ts` redirect `1/2`); `2/7` failed (`evidence-flow.spec.ts` authenticated test created the case and saved Revision #1, then `/cases/[id]/evidence` SSR threw an unhandled server error `ERROR 4170969642`; `results-flow.spec.ts` authenticated test hit the `30s` `expect.toHaveURL` timeout while calculation was in flight).
- **Final Verification Pass (`--timeout=120000`, zero code changes):**
  - **Isolated `evidence-flow.spec.ts`:** `3/3` passed (`2.6m`: `clerk-setup`, unauthenticated redirect, authenticated evidence flow).
  - **Full `pnpm test:e2e -- --timeout=120000`:** **`7/7` passed** (`4.6m`: `clerk-setup`, `case-flow.spec.ts` `2/2`, `evidence-flow.spec.ts` `2/2`, `results-flow.spec.ts` `2/2`).
  - **Static & Unit Checks:** `pnpm typecheck`, `pnpm lint`, `pnpm arch:check`, `pnpm format:check`, and `pnpm test` (`72` test files, `883` tests) all passed.
