# STEP-018 — Results UI

**Goal:** Deliver the first demonstrable end-to-end, non-AI Nimphy workflow: a user saves business-case inputs, explicitly runs the deterministic calculation engine via `POST /api/v1/cases/{caseId}/revisions/{n}/runs` (EP-009), and explores persisted, reproducible results at `/cases/[id]/runs/[runId]` via `GET /api/v1/runs/{runId}` (EP-010) and `GET /api/v1/rule-packs/{packId}` (EP-014).

## Requirements Checklist

1. **Preflight & Architecture:**
   - Confirm `main` branch, inspect git history, preserve pending changes, and never modify `apps/web/next-env.d.ts`.
   - Reuse EP-009, EP-010, and EP-014 without duplicating calculation logic or inventing API fields.
2. **Product Route & Run Trigger:**
   - Add `RunCalculationPanel` to `CaseInputsForm` (`/cases/[id]/inputs`) with 1–3 unique sensitivity drivers (`units`, `listPriceMinor`, `costVariancePercent`) and strict client-side parity (`validateRunCalculationRequestBody`).
   - Navigate to `/cases/[id]/runs/[runId]` on HTTP 200.
   - Server page enforces `requirePageUser`, `getCaseUseCase` (404 on non-owned / `pending_deletion`), `getCalculationRunUseCase` (404 on non-owned), and verifies `revision.caseId === caseData.id`.
   - Reloading `/cases/[id]/runs/[runId]` reads the persisted run and never triggers a new calculation.
3. **Domain Components (`apps/web/components/domain/`):**
   - `ScenarioTable`: Low/Base/High scenarios, server ordering indicators, responsive mobile tabs + desktop table, zero arithmetic.
   - `BreakEvenCard`: Reachable metrics + `ZERO_CONTRIBUTION` / `NEGATIVE_CONTRIBUTION` states without fabricated zero units/revenue.
   - `SensitivityChart`: Preserves server ranking order, distinguishes units/minor currency/percentage points, lightweight SVG bars + accessible table alternative.
   - `TraceViewer`: Lazy-loads `?include=trace`, distinguishes inputs/intermediates/outputs, loading/empty/error states, keyboard-accessible tabs.
   - `RulePackChip`: Displays immutable `ruleRef` and optionally fetches EP-014 metadata.
4. **Testing & Verification:**
   - Unit tests for EP-009 validation and EP-009/010/014 API client methods.
   - Component + `axe-core` accessibility tests for all 5 domain components, `CaseResultsView`, and `RunCalculationPanel`.
   - Playwright E2E test (`tests/e2e/results-flow.spec.ts`) against `nimphy_e2e`.
   - Run `pnpm test`, `pnpm test:e2e`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm arch:check`.
