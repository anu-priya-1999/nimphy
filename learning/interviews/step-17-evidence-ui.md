# STEP-017 — Technical Interview Preparation: Evidence UI

## 1. Why are case revisions immutable while evidence items are mutable/appendable separately?

**Answer:**
In financial modeling and auditability (Principles P-03 Traceability and P-04 Immutability for Evidence), a `case_revision` captures a cryptographic snapshot (`inputs_hash`) of the exact financial inputs used by calculation runs. Mutating `case_revisions.inputs` to add an evidence reference after the fact would either invalidate `inputs_hash` or break reproducibility of past `calculation_runs`. Storing `evidence_items` in a separate table linked to `revision_id` allows users to attach supporting citations, quotes, and URLs to an existing revision without altering its `inputs_hash` or creating noisy duplicate revisions.

## 2. How does `computeMissingEvidenceFields` combine both evidence sources?

**Answer:**
A field (e.g., `listPrice`, `unitProductionCost`, `fixedCosts[0]`) can be evidenced in two ways:

1. Inline `evidenceRefs` recorded inside `case_revisions.inputs` when the revision was created.
2. Separately persisted `evidence_items` rows whose `field_path` matches that field path.

`computeMissingEvidenceFields` checks both sources (`hasFieldEvidence`). Meanwhile, general case-level evidence (`fieldPath === null`) is preserved in the evidence list for overall context without falsely marking a specific monetary field as evidenced.

## 3. Why did we extract `validateAttachEvidenceBodyResult` and `computeMissingEvidenceFields` into `shared-validation.ts`?

**Answer:**
`apps/web/lib/cases/validation.ts` imports server-side/persistence types and `ApiProblemError`, which cannot be safely bundled into `'use client'` browser components. Placing pure, dependency-free (except `@nimphy/domain`) validation and missing-evidence functions in `shared-validation.ts` guarantees:

- Zero duplication between client and server validation rules.
- Zero drift between calculation run `missingEvidence` warnings (`calculations/use-cases.ts`) and the Evidence UI (`MissingEvidenceList`).
- Enforced by an automated boundary test in `shared-validation.test.ts` that asserts `shared-validation.ts` has no `node:`, `next/server`, `@nimphy/persistence`, or `../api/errors` imports.

## 4. What security risks exist when displaying user-supplied `sourceRef` values, and how were they mitigated?

**Answer:**
User-supplied `sourceRef` strings (especially when `kind === 'url'`) can contain `javascript:` URIs, phishing destinations, or HTML/script payloads, or could trigger SSRF if fetched by the server. We mitigated all three:

1. **No fetching:** Neither server nor client fetches `sourceRef` URLs.
2. **No HTML rendering:** `summary` and `sourceRef` are rendered strictly as React text nodes (no `dangerouslySetInnerHTML`).
3. **No clickable `<a>` tags:** `sourceRef` is rendered as plain monospace text, eliminating `javascript:` execution and open-redirect/phishing click-throughs.

## 5. How does the Evidence UI preserve idempotency and tenant isolation?

**Answer:**

- **Tenant isolation:** The Server Component `/cases/[id]/evidence/page.tsx` calls `requirePageUser`, validates the UUID via `parseCaseId`, and queries `getCaseUseCase` / `getRevisionUseCase` scoped to `user.id` and `status <> 'pending_deletion'`, returning Next.js `notFound()` (404) for unauthorized or pending-deletion cases.
- **Idempotency & CSRF:** `CaseEvidenceView` uses `IdempotencyIntentManager` to generate a stable `Idempotency-Key` per unchanged payload (rotating on payload change or reset after success) and `attachEvidenceApi` fetches a fresh `x-csrf-token` before `POST`.
