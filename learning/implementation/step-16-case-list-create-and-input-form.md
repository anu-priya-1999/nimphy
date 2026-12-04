# STEP-016 Implementation Record: Case List/Create and Input Form

**Date:** 2026-11-30
**Status:** Implemented — Awaiting Formal Owner Review

## 1. Summary of Changes

STEP-016 delivers the authenticated case management and structured input form UI on top of STEP-012 APIs/use-cases and STEP-015 UI primitives:

- **Authenticated Routes:**
  - `/cases` (`apps/web/app/cases/page.tsx` + `loading.tsx`): Server Component using `requirePageUser` and `listCasesUseCase`, rendering `CaseListView` with status filtering (`all`, `active`, `archived`), cursor pagination, archive/restore (`PATCH /api/v1/cases/{id}`), and empty/loading/error/unauthorized states.
  - `/cases/new` (`apps/web/app/cases/new/page.tsx`): Server Component using `requirePageUser` and `CreateCaseForm` calling `POST /api/v1/cases` (EP-001) with CSRF + `Idempotency-Key`, redirecting to `/cases/{id}/inputs`.
  - `/cases/[id]/inputs` (`apps/web/app/cases/[id]/inputs/page.tsx`): Server Component validating `caseId` (`parseCaseId`), enforcing ownership (`getCaseUseCase`, returning 404 via `notFound()` for non-owned or `pending_deletion` cases), loading the latest revision (`getRevisionUseCase`), and rendering `CaseInputsForm`.
- **Navigation (`AppHeader`):** Exposes `/cases` inside `<Show when="signed-in">` only; anonymous visitors and unconfigured Clerk environments never see authenticated navigation links.

## 2. Key Technical Decisions & Trade-offs

1. **Browser-Safe Shared Validation (`apps/web/lib/cases/shared-validation.ts`):**
   - `apps/web/lib/cases/validation.ts` previously imported `../api/errors` (`node:crypto`, `next/server`) and `@nimphy/persistence` types, making it unsafe for client bundles.
   - Pure validation functions and DTO contracts were extracted to `shared-validation.ts` (importing only `@nimphy/domain`), while `validation.ts` wraps those functions to throw `ApiProblemError` on the server. Zero validation rules are duplicated.
2. **Locale-Aware Money & Percentage Parsing (`apps/web/lib/forms/`):**
   - `parseLocalizedMoney` uses `Intl.NumberFormat(locale).formatToParts(1234567.89)` to resolve locale decimal and grouping separators (`en-US`, `de-DE`, `fr-FR`, `ja-JP`), validates strict 3-digit grouping, rejects scientific notation and excess fraction digits (including `JPY` 0-exponent), and converts via `Money.fromDecimal()` without `parseFloat()` or `Number * 100`.
   - `parseLocalizedPercent` normalizes locale decimal separators without floats and enforces the canonical `-100` lower boundary via `BigInt`.
3. **Base Scenario Price Synchronization & Currency Switching:**
   - `scenarios.base.listPriceMinor` is strictly synchronized with `listPrice.value.amountMinor` in `caseInputsReducer` and rendered as a disabled/read-only field.
   - Changing currency clears all monetary input strings (preserving non-monetary state) and displays an accessible `Callout` explanation so amounts are never silently converted or reinterpreted.
4. **Evidence Reference Preservation:**
   - Each monetary field (`listPrice`, `unitProductionCost`, and each `fixedCosts` row keyed by stable `clientId`) tracks `baselineAmountMinor`, `baselineCurrency`, and `evidenceRefs`. Unchanged amounts retain their `evidenceRefs` across saves and fixed-cost additions/removals.
5. **Playwright E2E, Origin Parity, & Database Isolation (`playwright.config.ts`, `tests/e2e/`):**
   - Added `@playwright/test` (`^1.65.1`), `@clerk/testing` (`2.2.50`), and `pnpm test:e2e`. Includes unauthenticated redirect verification and the full authenticated case-flow happy path gated on `E2E_CLERK_USER_EMAIL` and `E2E_CLERK_USER_PASSWORD`.
   - **Clerk Testing Setup:** `tests/e2e/clerk.setup.ts` runs `clerkSetup()` in a serial `clerk-setup` project dependency before `chromium`, and `playwright.config.ts` forwards `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to `CLERK_PUBLISHABLE_KEY` so `clerk.signIn` authenticates without brittle UI password flows.
   - **E2E Origin Parity & CSRF Validation:** `buildWebServerEnv` in `tests/e2e/playwright-env.ts` injects `APP_BASE_URL` matching the Playwright-managed `webServer` origin (`http://localhost:${e2ePort}`, default `3100`) only for the managed E2E server process. Server-side `resolveCsrfConfig` and `verifyCsrfRequest` in `apps/web/lib/security/csrf.ts` remain unchanged and continue enforcing strict `https:` and constant-time Origin checks in production.
   - **Database Isolation:** `resolveE2eDatabaseUrl` requires `E2E_DATABASE_URL` to target `nimphy_e2e` explicitly (never falling back to `DATABASE_URL` or allowing `nimphy_dev`) and injects it as `DATABASE_URL` into the managed `webServer`.
   - **Accessible, Unambiguous Locators:** `tests/e2e/case-flow.spec.ts` uses `getByRole('textbox', { name: /^List price/i })` and `getByRole('textbox', { name: /^Unit production cost/i })` so Playwright targets the monetary inputs rather than matching adjacent provenance `<select>` controls (`List price provenance`, `Unit production cost provenance`).
6. **Deterministic SSR Date Formatting (`apps/web/components/cases/case-list-view.tsx`):**
   - `formatDate` uses `new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })` instead of host/browser-dependent `toLocaleDateString()`, preventing React SSR/client hydration mismatches when server and browser locales or timezones differ.
7. **Separate Non-Blocking Investigation (Windows `UV_HANDLE_CLOSING`):**
   - A Windows-specific Node/`libuv` `UV_HANDLE_CLOSING` teardown issue has been observed during Playwright process shutdown on Windows and is recorded separately as a non-blocking investigation outside STEP-016 functional acceptance.
