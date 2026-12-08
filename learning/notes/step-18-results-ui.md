# STEP-018 Engineering Notes — Results UI

- **Route:** `/cases/[id]/runs/[runId]` (`apps/web/app/cases/[id]/runs/[runId]/page.tsx`)
- **Trigger:** `RunCalculationPanel` inside `CaseInputsForm` (`/cases/[id]/inputs`)
- **API Endpoints Reused:**
  - `POST /api/v1/cases/{caseId}/revisions/{n}/runs` (EP-009)
  - `GET /api/v1/runs/{runId}` and `GET /api/v1/runs/{runId}?include=trace` (EP-010)
  - `GET /api/v1/rule-packs/{packId}` (EP-014)
- **Key Invariants:**
  - No automatic calculation on page render or reload.
  - Client-side `validateRunCalculationRequestBody` mirrors server `validateRunCalculationBody` (1–3 unique drivers, positive safe integers for `units` and `listPriceMinor`, positive decimal string for `costVariancePercent`, unknown keys rejected).
  - `RulePackChip` pins and labels the run's immutable `ruleRef` so users never confuse it with newer published Rule Packs.
