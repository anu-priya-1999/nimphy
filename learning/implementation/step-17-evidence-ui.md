# STEP-017 — Evidence UI Implementation Record

## 1. Problem Statement

Case revisions in Nimphy are strictly immutable (`case_revisions` rows cannot be updated or deleted outside purge), whereas supporting evidence is attached incrementally over time in `evidence_items`. Users need an authenticated `/cases/[id]/evidence` interface that lets an authorized case owner:

1. Inspect existing evidence attached to the active revision.
2. See which financial input fields (`listPrice`, `unitProductionCost`, `fixedCosts[i]`) still lack evidence.
3. Attach new evidence items with provenance (`user_input`, `official_fact`, `estimate`, `assumption`), kind (`quote`, `url`, `note`, `document_ref`), summary, optional `sourceRef`, and optional `capturedAt`.
4. See missing-evidence status update immediately without mutating the immutable revision.
5. Reload or revisit the route and see persisted evidence.

## 2. Architecture & Reused Backend Contracts

No new backend endpoints or database migrations were required. STEP-017 reuses:

- **EP-007 (`GET /api/v1/cases/{caseId}/revisions/{n}`):** Implemented by `handleGetRevision` → `getRevisionUseCase` → `PgCaseRepository.getRevision`, returning the revision's `inputs` and ordered `evidenceItems`.
- **EP-008 (`POST /api/v1/cases/{caseId}/revisions/{n}/evidence`):** Implemented by `handleAttachEvidence` → `attachEvidenceUseCase` → `PgCaseRepository.attachEvidence` with Clerk auth, CSRF verification, `Idempotency-Key` transaction atomicity, and `ERR-RES-001` (404) for non-owned or `pending_deletion` cases.

### Shared Validation & Missing-Evidence Consolidation

- **`apps/web/lib/cases/shared-validation.ts`:**
  - `validateAttachEvidenceBodyResult` and `isValidCalendarDateOnly` were placed in browser-safe `shared-validation.ts` and reused by `apps/web/lib/cases/validation.ts` (`validateAttachEvidenceBody`) so client and server enforce identical rules and error codes (`ERR-VAL-002`).
  - `computeMissingEvidenceFields` was extracted from `apps/web/lib/calculations/use-cases.ts` into `shared-validation.ts` and is now shared by both calculation runs and the Evidence UI.
  - `getEvidenceTargetFields` derives human-readable field labels (`List price`, `Unit production cost`, `Fixed cost: <label>`) and revision-level `evidenceRefs` presence.

## 3. Immutable Revisions & Combined Missing-Evidence Calculation

`computeMissingEvidenceFields(inputs, attachedEvidence)` treats a field as evidenced if **either**:

1. The immutable revision's field object has non-empty `evidenceRefs`, **or**
2. An `evidence_items` record has `fieldPath === <path>`.

General evidence (`fieldPath === null`) is displayed in the attached evidence list but does not satisfy field-specific missing-evidence checks.

## 4. Security, Privacy & Accessibility Decisions

- **Untrusted `sourceRef` and `summary`:** Rendered strictly as plain React text nodes (`font-mono` / `whitespace-pre-wrap`), never via `dangerouslySetInnerHTML`, never as clickable `<a>` links (preventing `javascript:` or phishing links), and never fetched server-side or client-side.
- **CSRF & Idempotency:** `attachEvidenceApi` in `apps/web/lib/api/client.ts` fetches `/api/auth/csrf`, attaches `x-csrf-token`, and pairs with `IdempotencyIntentManager` to send a stable `Idempotency-Key` per unchanged submission payload.
- **WCAG 2.2 AA:** Semantic headings/lists/definition lists, `Field` and `Select` label/description/error associations, `role="alert"` focus-managed validation summary, `ProvenanceBadge` pairing distinct color tokens with `UI`/`OF`/`ES`/`AS` text symbols and labels, and `axe-core` automated checks.

## 5. Testing Strategy

- **Unit / Validation / API Client:** `shared-validation.test.ts` (client/server parity + combined missing-evidence tests) and `client.test.ts` (`getRevisionApi` and `attachEvidenceApi` CSRF/idempotency tests).
- **UI & Accessibility:** `case-evidence-view.test.tsx` (no-revision state, empty evidence state, plain-text XSS/link-safety checks, validation, quick-select + attachment resolving missing evidence, error banner, and `axe-core` checks).
- **Playwright E2E:** `tests/e2e/evidence-flow.spec.ts` (unauthenticated redirect, 404 on non-owned/non-existent case, authenticated case creation + revision save + evidence attachment + missing-evidence resolution + reload persistence).
