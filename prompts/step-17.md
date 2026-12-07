# STEP-017 — Evidence UI

**Authorization Date:** 2026-12-06
**Explicit Authorization:** STEP-017 (Evidence UI) is explicitly authorized by the repository owner.
**Status:** Implemented — Awaiting Formal Owner Review

## Objective

Implement STEP-017 (Evidence UI) in `apps/web` to provide an authenticated `/cases/[id]/evidence` workflow where an authorized case owner can inspect existing evidence attached to the active revision, view which financial input fields (`listPrice`, `unitProductionCost`, `fixedCosts[i]`) lack evidence, and attach new evidence items (`user_input`, `official_fact`, `estimate`, `assumption`) without mutating immutable `case_revisions`.

## Authorized Scope & Owner Decisions

1. **Authenticated Evidence Route (`/cases/[id]/evidence`):**
   - Implement `apps/web/app/cases/[id]/evidence/page.tsx` as a Server Component enforcing `requirePageUser({ redirectTo: '/cases/${id}/evidence' })`, `parseCaseId`, `getCaseUseCase`, and `getRevisionUseCase` for the latest revision.
   - Return Next.js `notFound()` (HTTP 404) for malformed case IDs, non-owned cases, or cases in `pending_deletion` status.
2. **Reused Backend Contracts (No New Endpoints or Migrations):**
   - Reuse **EP-007** (`GET /api/v1/cases/{caseId}/revisions/{n}`) and **EP-008** (`POST /api/v1/cases/{caseId}/revisions/{n}/evidence`).
   - Do not add new backend API routes or database migrations.
3. **Browser-Safe Shared Validation & Combined Missing-Evidence Logic:**
   - Consolidate `validateAttachEvidenceBodyResult`, `isValidCalendarDateOnly`, `EVIDENCE_KINDS`, `computeMissingEvidenceFields`, and `getEvidenceTargetFields` in `apps/web/lib/cases/shared-validation.ts`.
   - Delegate `validateAttachEvidenceBody` in `apps/web/lib/cases/validation.ts` to `validateAttachEvidenceBodyResult` for exact client/server validation parity (`ERR-VAL-002`).
   - Reuse `computeMissingEvidenceFields` in `apps/web/lib/calculations/use-cases.ts` so calculation runs and the Evidence UI share identical missing-evidence semantics.
4. **Immutable Revisions & Combined Missing-Evidence Semantics:**
   - Never mutate `case_revisions`. Treat a field (`listPrice`, `unitProductionCost`, `fixedCosts[i]`) as evidenced if **either** the immutable revision's field object has non-empty `evidenceRefs` **or** a persisted `evidence_items` row has `fieldPath === <path>`.
   - Display general evidence (`fieldPath === null`) in the attached evidence list without marking specific monetary fields as evidenced.
   - Validate evidence fields against the server contract: `provenance` ∈ `PROVENANCE_VALUES`, `kind` ∈ `EVIDENCE_KINDS` (`quote`, `url`, `note`, `document_ref`), `summary` (trimmed 1..2000 chars), `fieldPath` (`null` or trimmed non-empty ≤ 200 chars), `sourceRef` (`null` or ≤ 2000 chars), and `capturedAt` (`null` or calendar-valid `YYYY-MM-DD`).
5. **Typed Browser API Client:**
   - Add `getRevisionApi` and `attachEvidenceApi` in `apps/web/lib/api/client.ts` with CSRF token acquisition (`/api/auth/csrf`, `x-csrf-token` header) and stable `Idempotency-Key` support via `IdempotencyIntentManager`.
6. **Evidence UI Components & Navigation:**
   - Implement `MissingEvidenceList` (`apps/web/components/domain/missing-evidence-list.tsx`, exported via `apps/web/components/domain/index.ts`) showing tracked fields with human-readable labels, `ProvenanceBadge`, coverage source, and quick-select attachment actions.
   - Implement `CaseEvidenceView` (`apps/web/components/cases/case-evidence-view.tsx`) to display attached evidence metadata and provenance, handle no-revision/empty/loading/success/error/unauthorized states, and update missing-evidence status immediately upon attachment.
   - Add `/cases/[id]/evidence` navigation links in `CaseListView` and `CaseInputsForm`.

## Architecture Constraints

- **P-01 / Boundary Purity:** Keep `apps/web/lib/cases/shared-validation.ts` strictly browser-safe (depending only on `@nimphy/domain`, with zero `node:`, `next/server`, `@nimphy/persistence`, or `../api/errors` imports).
- **P-03 / P-04 Immutability & Traceability:** Preserve `case_revisions` immutability; attach evidence exclusively via `evidence_items` linked to `revision_id`.
- **P-06 Default Deny:** Scope all server-side reads and mutations to the authenticated user ID and exclude `pending_deletion` cases.
- **P-07 Honest Uncertainty:** Surface provenance labels (`user_input`, `official_fact`, `estimate`, `assumption`) and illustrative disclaimers consistently.

## Security & Privacy Requirements

- **Untrusted Content Rendering:** Render user-supplied `sourceRef` and `summary` strictly as plain React text nodes (`font-mono` / `whitespace-pre-wrap`). Never use `dangerouslySetInnerHTML`, never render `sourceRef` as a clickable `<a>` link (preventing `javascript:` URIs and phishing/open-redirect risks), and never fetch `sourceRef` URLs on the server or client.
- **CSRF & Idempotency:** Require a fresh `x-csrf-token` and stable `Idempotency-Key` per unchanged submission payload on `POST /api/v1/cases/{caseId}/revisions/{n}/evidence`.
- **Tenant Isolation:** Enforce `requirePageUser` on `/cases/[id]/evidence` and map unauthorized, non-existent, or `pending_deletion` cases to 404 (`notFound()`).

## Accessibility Requirements (WCAG 2.2 AA)

- Use semantic headings, lists, and definition lists (`<dl>`, `<dt>`, `<dd>`).
- Associate all form inputs (`Field`, `Select`) with explicit labels, descriptions, and error messages.
- Provide a focus-managed `role="alert"` validation summary on invalid submission.
- Use `ProvenanceBadge` to pair distinct color tokens with explicit text symbols (`UI`/`OF`/`ES`/`AS`) and labels.
- Verify zero `axe-core` violations across rendered Evidence UI states.

## Testing Strategy

- **Validation & Boundary Unit Tests (`apps/web/lib/cases/shared-validation.test.ts`):** Verify client/server validation parity, `isValidCalendarDateOnly`, `computeMissingEvidenceFields` across revision `evidenceRefs` and `evidence_items`, and browser-safety import boundaries.
- **API Client Tests (`apps/web/lib/api/client.test.ts`):** Verify `getRevisionApi` and `attachEvidenceApi` request shaping, CSRF header injection, and `Idempotency-Key` stability.
- **UI & Accessibility Tests (`apps/web/components/cases/case-evidence-view.test.tsx`):** Verify no-revision state, empty evidence state, plain-text XSS/link-safety for `sourceRef` and `summary`, validation errors, quick-select + attachment updating missing evidence, error banner handling, and `axe-core` compliance.
- **Playwright E2E (`tests/e2e/evidence-flow.spec.ts`):** Verify unauthenticated redirect, 404 for non-owned/non-existent cases, authenticated case creation, revision save, evidence attachment, missing-evidence resolution, and persistence across page reload.

## Acceptance Criteria

- All unit, component, accessibility (`axe-core`), and Playwright E2E tests pass, alongside workspace formatting, typecheck, lint, boundary checks, and Next.js production build.
- `docs/DESIGN.md`, `docs/architecture/10-frontend-architecture.md`, and mandatory `prompts/step-17.md` + `learning/*/step-17-evidence-ui.md` records are up to date.

## Strict Restrictions (Out of Scope)

- **Do NOT implement STEP-018 (Results UI):** STEP-018 remains strictly unauthorized.
- **No speculative migrations or new API endpoints:** Reuse EP-007 and EP-008 only.
- **No unrelated redesigns:** Do not alter unrelated pages, shell layout, or design tokens beyond what STEP-017 requires.
- **Do NOT stage, commit, or push** changes without explicit user instruction.

## Routes & Modules

- `apps/web/app/cases/[id]/evidence/page.tsx`
- `apps/web/components/cases/case-evidence-view.tsx` & `case-evidence-view.test.tsx`
- `apps/web/components/domain/missing-evidence-list.tsx` & `apps/web/components/domain/index.ts`
- `apps/web/components/cases/case-list-view.tsx` & `case-inputs-form.tsx` (evidence navigation links)
- `apps/web/lib/cases/shared-validation.ts`, `shared-validation.test.ts`, & `validation.ts`
- `apps/web/lib/calculations/use-cases.ts` (shared `computeMissingEvidenceFields`)
- `apps/web/lib/api/client.ts` & `client.test.ts`
- `tests/e2e/evidence-flow.spec.ts`
