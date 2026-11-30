# STEP-015 — UI Shell & Design Tokens

**Authorized:** 2026-11-30

## Objective

Implement the STEP-015 UI shell, semantic design tokens, reusable UI primitives, state components, domain components (`ProvenanceBadge`, `DisclaimerBanner`), and automated accessibility verification (`axe-core`) in `apps/web`, while preserving Tailwind CSS 3.4.17, conditional `ClerkProvider` builds, anonymous home page access, and strict P-01 separation (no financial arithmetic or parsing in UI components).

## Scope

- **Phase A:** Semantic CSS custom properties in `apps/web/app/globals.css` and Tailwind mappings in `apps/web/tailwind.config.ts`, `:focus-visible` treatment, and `prefers-reduced-motion` support.
- **Phase B:** Reusable UI primitives (`Button`, `Field`, `MoneyInput`, `PercentInput`, `Select`, `Table`, `Badge`, `Callout`, `Dialog`) under `apps/web/components/ui/` and state components (`ErrorBanner`, `LoadingState`, `EmptyState`, `UnauthorizedState`) under `apps/web/components/states/`.
- **Phase C:** `ProvenanceBadge` and `DisclaimerBanner` under `apps/web/components/domain/`, `AppShell`/`AppHeader`/`AppFooter` under `apps/web/components/shell/`, and updates to `apps/web/app/layout.tsx`, `apps/web/app/page.tsx`, and sign-in/sign-up pages.
- **Phase D:** Vitest + React Testing Library + `axe-core` tests and `apps/web/package.json` lint coverage expansion.
- **Phase E:** Updates to `docs/architecture/10-frontend-architecture.md`, `docs/DESIGN.md`, and mandatory `prompts/` + `learning/` artifacts.
