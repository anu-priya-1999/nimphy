# STEP-015 Interview Preparation: UI Shell & Design Tokens

## Key Architectural & Engineering Questions

1. **Why keep `MoneyInput` and `PercentInput` strictly presentational in STEP-015?**

   - Per Principle P-01, UI components must not perform financial arithmetic or business calculations. `MoneyInput` and `PercentInput` provide accessible decimal-entry affordances (`inputMode="decimal"`, currency/percent adornments, `aria-invalid` styling), while locale-safe parsing to integer minor units and Zod schema parity belong to STEP-016.

2. **How does `ProvenanceBadge` satisfy Principle P-07 and WCAG 2.2 AA?**

   - Each of the four canonical `@nimphy/domain` provenance values (`user_input`, `official_fact`, `estimate`, `assumption`) pairs distinct semantic color tokens (`bg-provenance-*`, `border-provenance-*`, `text-provenance-*`) with a short code badge and an explicit human-readable text label, ensuring color is never the sole information carrier.

3. **How does `Dialog` implement accessible keyboard and focus behavior without an external modal library?**

   - On open, `Dialog` captures `document.activeElement`, moves focus to the first focusable descendant (or panel), traps `Tab`/`Shift+Tab` within the dialog's focusable elements, closes on `Escape` or backdrop click, and restores focus to the trigger element on close.

4. **Why preserve conditional `ClerkProvider` in `RootLayout`?**

   - CI builds and local environments without Clerk secrets must still compile and pass `next build` without crashing on missing `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`.

5. **Why use `axe-core` directly instead of a wrapper library?**
   - `axe-core` directly provides programmatic WCAG rule evaluation inside Vitest + jsdom with zero extra wrapper dependencies and minimal lockfile footprint.
