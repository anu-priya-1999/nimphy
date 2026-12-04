# STEP-016 Technical Interview Guide: Case List/Create and Input Form

1. **Why couldn't `apps/web/lib/cases/validation.ts` be imported directly into Client Components?**

   - It imported `ApiProblemError` from `../api/errors.ts` (which imports `node:crypto` and `next/server`) and used `Buffer.from` for cursor encoding. Extracting pure validators into `shared-validation.ts` (depending only on `@nimphy/domain`) gives 100% client/server validation parity without pulling Node/server modules into the browser bundle.

2. **How does `parseLocalizedMoney` avoid IEEE-754 floating-point errors across locales?**

   - It inspects `Intl.NumberFormat(locale).formatToParts(1234567.89)` to identify `group` and `decimal` separators, validates grouping and currency exponent (`getMinorUnitExponent(currency)`) purely on strings, constructs a canonical decimal string (e.g., `"19.99"`), and delegates to `Money.fromDecimal()`, which uses integer string manipulation and `BigInt`/`Number.isSafeInteger` checks.

3. **Why does switching currency clear monetary fields instead of converting them?**

   - Converting amounts client-side would introduce hidden FX assumptions and potential rounding discrepancies (violating P-01 and P-07). Clearing monetary fields with an explicit accessible notice forces intentional user entry in the selected currency while preserving non-monetary fields.

4. **How are `evidenceRefs` preserved when fixed-cost items are added or removed?**

   - Each fixed-cost row in `caseInputsReducer` has a stable `clientId` (`fc-1`, `fc-2`, ...) and stores its loaded `baselineAmountMinor`, `baselineCurrency`, and `evidenceRefs`. Removing row 0 does not shift or drop row 1's `evidenceRefs`. Only when a field's amount or currency changes are its stale `evidenceRefs` omitted.

5. **How are CSRF and Idempotency-Key handled in the browser API client?**

   - Mutations (`POST`, `PATCH`, `DELETE`) fetch a fresh signed token from `GET /api/auth/csrf` and send it in `x-csrf-token` with `credentials: 'same-origin'`. EP-001 and EP-006 use `IdempotencyIntentManager` to attach a stable `Idempotency-Key` per unchanged payload and rotate it if the payload changes or after a successful submission.

6. **How does the Playwright E2E harness align `APP_BASE_URL` for CSRF without weakening production validation?**

   - `buildWebServerEnv` in `tests/e2e/playwright-env.ts` strips any inherited `APP_BASE_URL` and injects `http://localhost:${e2ePort}` (default `3100`) solely into Playwright's managed Next.js `webServer` environment. `apps/web/lib/security/csrf.ts` is untouched, so production `resolveCsrfConfig` still requires `https:` and `verifyCsrfRequest` still enforces strict constant-time Origin matching.

7. **Why does `CaseListView` format dates with `Intl.DateTimeFormat('en-US', { ..., timeZone: 'UTC' })`?**

   - Calling `toLocaleDateString()` without an explicit locale and timezone can produce different strings during SSR vs. browser hydration, triggering React hydration mismatches. Pinning `'en-US'` and `timeZone: 'UTC'` guarantees identical SSR and client output.

8. **Why do the Playwright tests use `getByRole('textbox', { name: /^List price/i })` instead of `getByLabel`?**
   - Both the monetary input (`List price`) and its adjacent provenance `<select>` (`List price provenance`) share the `List price` prefix. Scoping by `textbox` role unambiguously targets the numeric text field while preserving accessibility-first locators.
