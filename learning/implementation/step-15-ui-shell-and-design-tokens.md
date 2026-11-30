# STEP-015 Implementation Record: UI Shell & Design Tokens

**Status:** Implemented — Awaiting Formal Owner Review (2026-11-30)

## Summary of Changes

1. **Design Tokens & Accessibility Baseline**

   - `apps/web/app/globals.css`: Added light-mode semantic CSS custom properties (`--color-background`, `--color-surface*`, `--color-foreground*`, `--color-primary*`, `--color-secondary*`, `--color-accent*`, `--color-border*`, `--color-ring`, `--color-success-*`, `--color-warning-*`, `--color-danger-*`, `--color-info-*`, `--color-provenance-*`, `--radius-*`, `--shadow-*`), global `:focus-visible` outline, and `@media (prefers-reduced-motion: reduce)` rule.
   - `apps/web/tailwind.config.ts`: Mapped semantic tokens into Tailwind CSS `3.4.17` theme colors, borderRadius, and boxShadow utilities.

2. **UI Primitives & State Components**

   - `apps/web/components/ui/`: Implemented `Button`, `Field`, `MoneyInput`, `PercentInput`, `Select`, `Table` (`TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`), `Badge`, `Callout`, and `Dialog`.
   - `apps/web/components/states/`: Implemented `ErrorBanner`, `LoadingState`, `EmptyState`, and `UnauthorizedState`.

3. **Domain Components & Application Shell**

   - `apps/web/components/domain/`: Implemented `ProvenanceBadge` (consuming `PROVENANCE_VALUES` and `PROVENANCE_DESCRIPTIONS` from `@nimphy/domain`) and `DisclaimerBanner` (consuming `SCENARIO_DISCLAIMER_TEXT` from `@nimphy/domain`).
   - `apps/web/components/shell/`: Implemented `AppShell`, `AppHeader`, and `AppFooter` with skip-to-content link, semantic landmarks, responsive layout, and existing Clerk auth controls.
   - `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`, `apps/web/app/sign-in/[[...sign-in]]/page.tsx`, `apps/web/app/sign-up/[[...sign-up]]/page.tsx`: Migrated to semantic tokens, `AppShell`, and `DisclaimerBanner`, removing obsolete STEP-001/Phase 0 placeholders while preserving conditional `ClerkProvider` and anonymous access.

4. **Testing & Linting**
   - Added `axe-core` (`^4.14.1`) to root `devDependencies` for automated accessibility checks.
   - Added Vitest + React Testing Library + `axe-core` test suites in `apps/web/components/{ui,states,domain,shell}/` and updated `apps/web/app/page.test.tsx`.
   - Updated `apps/web/package.json` `lint` script to lint `.` instead of only `app`.
