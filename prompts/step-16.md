# STEP-016 — Case List/Create and Input Form (Prompt Archive)

**Authorization Date:** 2026-11-30
**Status:** Implemented — Awaiting Formal Owner Review

## Authorized Scope & Owner Decisions

1. **Marketplace:** Free-text input, maximum 100 characters, matching the existing server contract. No marketplace catalogue invented.
2. **Base scenario price:** Automatically synchronized with `listPrice.value.amountMinor`. Not independently editable.
3. **E2E testing:** Install `@playwright/test`, configure Playwright (`playwright.config.ts`, `pnpm test:e2e`), and implement the browser-level case-flow happy path (`tests/e2e/case-flow.spec.ts`).
4. **Form state:** Local React `useReducer` (`apps/web/components/cases/case-inputs-state.ts`). No global client store or third-party form library.
5. **Currency:** Use `SUPPORTED_CURRENCIES` from `@nimphy/domain`. Never silently convert or reinterpret entered amounts when currency changes; clear affected monetary fields with an accessible explanation while preserving non-monetary state.
6. **Validation:** Reuse canonical server validation logic through a genuinely browser-safe shared dependency (`apps/web/lib/cases/shared-validation.ts`) without duplicating financial validation rules.
7. **Evidence:** Preserve existing `evidenceRefs` when loading and saving revisions (including across fixed-cost additions/removals). Evidence editing belongs to STEP-017.

## Routes & Modules Implemented

- `apps/web/app/cases/page.tsx` & `apps/web/app/cases/loading.tsx`
- `apps/web/app/cases/new/page.tsx`
- `apps/web/app/cases/[id]/inputs/page.tsx`
- `apps/web/components/cases/case-list-view.tsx`, `create-case-form.tsx`, `case-inputs-form.tsx`, `case-inputs-state.ts`
- `apps/web/components/shell/app-header.tsx` (signed-in `/cases` link)
- `apps/web/lib/cases/shared-validation.ts` & `apps/web/lib/cases/validation.ts`
- `apps/web/lib/forms/money.ts`, `percent.ts`, `index.ts`
- `apps/web/lib/api/client.ts`
- `playwright.config.ts`, `tests/e2e/case-flow.spec.ts`
