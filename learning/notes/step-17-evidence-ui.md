# STEP-017 — Engineering Reference Notes: Evidence UI

## Key Files

- Route: `apps/web/app/cases/[id]/evidence/page.tsx`
- View & Form: `apps/web/components/cases/case-evidence-view.tsx`
- Missing Evidence Component: `apps/web/components/domain/missing-evidence-list.tsx`
- Shared Validation & Missing Evidence: `apps/web/lib/cases/shared-validation.ts`
- Server Validation (delegates to shared): `apps/web/lib/cases/validation.ts`
- Calculation Use-Case (reuses shared `computeMissingEvidenceFields`): `apps/web/lib/calculations/use-cases.ts`
- API Client (`getRevisionApi`, `attachEvidenceApi`): `apps/web/lib/api/client.ts`

## Backend Contracts Reused

- **EP-007:** `GET /api/v1/cases/{caseId}/revisions/{n}` → `GetRevisionResponseDto` (`revisionId`, `caseId`, `revisionNo`, `inputsSchemaVersion`, `inputs`, `inputsHash`, `createdAt`, `evidenceItems[]`).
- **EP-008:** `POST /api/v1/cases/{caseId}/revisions/{n}/evidence` → requires `x-csrf-token` and optional `Idempotency-Key`; accepts `{ fieldPath, provenance, kind, summary, sourceRef, capturedAt }`; returns HTTP 201 `EvidenceItemDto`.

## Constraints & Guardrails

- `provenance` ∈ `PROVENANCE_VALUES` (`user_input`, `official_fact`, `estimate`, `assumption`).
- `kind` ∈ `EVIDENCE_KINDS` (`quote`, `url`, `note`, `document_ref`).
- `summary`: trimmed length 1..2000.
- `fieldPath`: `null` or trimmed non-empty string ≤ 200 chars.
- `sourceRef`: `null` or string ≤ 2000 chars (plain text only, never clickable link).
- `capturedAt`: `null` or calendar-valid `YYYY-MM-DD`.
- `MissingEvidenceList` tracks `listPrice`, optional `unitProductionCost`, and each `fixedCosts[i]`.
