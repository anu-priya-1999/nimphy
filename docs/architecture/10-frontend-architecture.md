# 10 — Frontend Architecture

Related: [07](07-api-architecture.md), [11](11-security-and-privacy-architecture.md). Framework names are **Proposed** (ADR-002): React with Next.js App Router, TypeScript, Tailwind CSS. Not established by any repository.

## 1. Application structure

Single web app inside the monolith (`apps/web`). Server components for data-light pages; client components for forms and interactive results. UI code never performs financial arithmetic: it formats values returned by the API (INV-01, P-01).

## 2. Route organisation

| Route | Page | Auth |
|---|---|---|
| `/` | Landing + value + disclaimer | public |
| `/pricing` | Price points (from API) | public |
| `/sign-in` | Provider hand-off | public |
| `/cases` | List cases | user |
| `/cases/new` | Create case | user |
| `/cases/[id]` | Overview: latest revision, runs, status | owner |
| `/cases/[id]/inputs` | Structured input form | owner |
| `/cases/[id]/evidence` | Evidence and provenance | owner |
| `/cases/[id]/runs/[runId]` | Results: scenarios, break-even, sensitivity, trace | owner |
| `/cases/[id]/runs/[runId]/memo` | Memo view/generate | owner |
| `/cases/[id]/runs/[runId]/dossier` | Preview, buy, export | owner |
| `/checkout/return` | Legacy one-time checkout return (superseded by `ADR-027`; unimplemented in `STEP-025`, `EP-023` not built) | user |
| `/account` | Data export, account deletion (confirmation, paid-loss acknowledgement) | user |
| `/legal/terms`, `/legal/privacy` | Content **OPEN** (legal) | public |

## 3. Component architecture

- **Primitives (`apps/web/components/ui/`):** `Button`, `Field`, `MoneyInput`, `PercentInput`, `Select`, `Table` (`TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`), `Badge`, `Callout`, `Dialog`.
  - `MoneyInput` and `PercentInput` are strictly presentational primitives (no financial parsing, rounding, or arithmetic per P-01).
  - `Dialog` implements `role="dialog"`, `aria-modal="true"`, Escape dismissal, Tab/Shift+Tab focus trapping, and focus restoration on close.
- **State components (`apps/web/components/states/`):** `ErrorBanner` (safe user-facing message + optional correlation ID), `LoadingState`, `EmptyState`, `UnauthorizedState`.
- **Shell components (`apps/web/components/shell/`):** `AppShell` (skip-to-content link, `main#main-content` landmark), `AppHeader` (responsive navigation, conditional Clerk auth controls), `AppFooter`.
- **Domain components (`apps/web/components/domain/`):** `ProvenanceBadge` (canonical `user_input` / `official_fact` / `estimate` / `assumption` from `@nimphy/domain`, always pairing distinct styling with visible text), `DisclaimerBanner` (canonical `SCENARIO_DISCLAIMER_TEXT` from `@nimphy/domain`), `MissingEvidenceList` (STEP-017: combines immutable revision `evidenceRefs` with `evidence_items.fieldPath` via `computeMissingEvidenceFields`), `ScenarioTable` (STEP-018: Low/Base/High scenario presentation with responsive mobile tabs, desktop table, and server ordering indicators), `BreakEvenCard` (STEP-018: reachable break-even metrics and explicit `ZERO_CONTRIBUTION` / `NEGATIVE_CONTRIBUTION` states without fabricated zeros), `SensitivityChart` (STEP-018: server-ranked diverging SVG bar visualization with accessible table alternative), `TraceViewer` (STEP-018: lazy-loaded EP-010 `?include=trace` inspector for scenarios, break-even, and sensitivity), `RulePackChip` (STEP-018: immutable `ruleRef` identity with optional EP-014 metadata lookup), plus planned STEP-021…028 components (`MemoView`, `DossierPreview`, `PaymentStatus`).
- **Forms & API (`apps/web/lib/forms/`, `apps/web/lib/cases/shared-validation.ts`, `apps/web/lib/api/client.ts`):**
  - Locale-aware money parsing (`parseLocalizedMoney`) and percentage parsing (`parseLocalizedPercent`) using `Intl.NumberFormat.formatToParts()` and `Money.fromDecimal()` without floating-point arithmetic.
  - Shared browser-safe validation (`shared-validation.ts`) reused by both client forms and server API route handlers (`validation.ts`).
  - Typed browser API client (`client.ts`) attaching `x-csrf-token` from `GET /api/auth/csrf`, stable `Idempotency-Key` per submission intent, and RFC 7807 `ApiProblemBody` / `correlationId` parsing.
- Components are presentational; data loading in route-level server functions; API client in one module.

## 4. State management

Server state via fetch + cache invalidation (e.g., a query library — **OPEN**); form state local to the form; no global client store at MVP. URL carries navigational state (case, run).

## 5. Forms and validation

- Schema shared with the server (Zod, Proposed): same rules, same error codes.
- Money inputs parse decimal text to minor units via a single util (locale-safe, rejects > allowed scale); display via `Intl.NumberFormat`. No floating-point money arithmetic.
- Every numeric field has a provenance selector and optional evidence link; defaults to `user_input`.
- Client validation is a convenience; the server is authoritative.
- Autosave drafts to local state only; **Save** creates a Case Revision (so history is explicit).

## 6. API communication

Typed client; attaches CSRF token; sends `Idempotency-Key` for EP-001/006/008/011/016; maps ERR codes to user messages; never retries non-idempotent calls automatically.

## 7. Loading and error states

| State | Treatment |
|---|---|
| Calculation | Fast; spinner < 1 s; skeleton for results |
| Memo generation | Progress state with "this can take up to a minute"; polling/stream; cancel-safe |
| Payment confirming | Persistent "Confirming your payment…" with polling backoff, timeout copy with order id and support route |
| Errors | Inline field errors; page-level `ErrorBanner` showing correlation id; AI failure shows numbers without memo; PayPal failure offers retry |
| Empty states | Guidance to add evidence; explicit "No evidence provided" markers |

## 8. Accessibility (target WCAG 2.2 AA — NFR-007)

Semantic HTML; labelled inputs; error summary with focus management; colour never the sole carrier (provenance badges use text); keyboard-operable charts with table alternative; reduced-motion respect; focus-visible styles; automated checks in CI plus manual screen-reader pass before launch (doc 22).

## 9. Responsive behaviour

Mobile-first layouts; tables collapse to stacked cards; results use tabs for Low/Base/High on narrow screens; PDF preview downloads rather than embeds on small screens.

## 10. Design system

Light-mode baseline established in STEP-015 using Tailwind CSS 3.4.17 with semantic CSS custom properties in `apps/web/app/globals.css` mapped in `apps/web/tailwind.config.ts`:

- **Surfaces & foregrounds:** `--color-background`, `--color-surface`, `--color-surface-muted`, `--color-surface-subtle`, `--color-foreground`, `--color-foreground-muted`, `--color-foreground-subtle`.
- **Actions & focus:** `--color-primary` / `--color-secondary` / `--color-accent`, `--color-border` / `--color-border-strong`, `--color-ring` with global `:focus-visible` outline and `prefers-reduced-motion` support.
- **Feedback & provenance:** semantic `success`, `warning`, `danger`, `info`, and `provenance` (`user`, `official`, `estimate`, `assumption`) tokens, plus `--radius-*` and `--shadow-*`.
- Dark-mode toggle is deferred (**OPEN**). Visual identity and brand assets remain **OPEN**. `docs/DESIGN.md` records the living snapshot of what is implemented.

## 11. Authentication flows

Sign-in via provider (ADR-011 OPEN); post-sign-in redirect to intended page; session expiry returns to sign-in with a preserved return path; sign-out clears session. Anonymous use before checkout is **OPEN** (OQ-010).

## 12. Payment UX

> **Subscription-Only Commercial Notice (`ADR-028` `Accepted`, 2026-12-21; `ADR-027` `Proposed`):** Items 1–7 below document the legacy **`STEP-025` PayPal Orders v2 one-time checkout UX**, which is **unapproved** under the subscription-only commercial model (`Free`, `Creator`, `Publisher`; one-time purchases prohibited). `STEP-025` target scope is revised to **Subscription-First Commercial Foundation**, and legacy one-time checkout (`DossierCheckoutPanel`, `EP-015`, `EP-016`) is scheduled for retirement in `STEP-038` in favour of subscription checkout (`STEP-032`).

1. User sees price from `GET /price-points/active`; no price is hard-coded.
2. Click **Buy** → EP-016 (with `Idempotency-Key`) → redirect to the PayPal approval URL (order status `APPROVAL_PENDING`). A JS-SDK button that still calls EP-016 and EP-023 identically is possible (**OPEN** UI detail).
3. Return to `/checkout/return?orderId=<local id>`: the page **ignores every PayPal-appended parameter**, calls `POST /orders/{id}/capture` (EP-023) exactly once, and shows the server's answer; it never shows success on its own.
4. States follow the doc 08 §1 order vocabulary: `200 COMPLETED` → **paid** (entitlement active, export enabled); `202 CAPTURE_REQUESTED` → **confirming** (poll EP-017 with backoff using `retryAfterMs`; never re-issue capture with a new request); `409 ERR-PAY-005` → "You have not finished approving the payment at PayPal" with a button back to the approval URL; `FAILED` / `EXPIRED` → start a new order; `REFUNDED` / `REVERSED` → access revoked notice; long `CAPTURE_REQUESTED` → "still confirming; we will update your dossier page" with the order id for support.
5. Abandoned approval (tab closed): the dossier page shows **Complete payment** while the order is `APPROVAL_PENDING`/`APPROVED` and within its TTL; it calls EP-023 for the same order, because the buyer is present. After expiry the user starts a new order.
6. Copy never says "payment successful" until the server reports `COMPLETED`.
7. **STEP-025 scope boundary & `ADR-027` disposition:** In `STEP-025`, `DossierCheckoutPanel` implemented steps 1–2 (`EP-015` price display, `EP-016` with `Idempotency-Key`, redirect to PayPal approval URL, and **Resume PayPal Approval** for an existing `APPROVAL_PENDING` order). Under the pre-pivot plan, `/checkout/return`, `EP-023` capture, and `EP-017` polling UI were originally deferred to the former `STEP-026`; `ADR-027` superseded that unimplemented one-time capture/polling plan in favor of subscription-only billing (`STEP-026` onboarding gate, `STEP-032` subscription UX, `STEP-035` subscription entitlement gating, and `STEP-038` retirement of `DossierCheckoutPanel`, `EP-015`, and `EP-016`).

## 13. Dossier preview and export

Preview renders the Markdown dossier with the disclaimer banner and rule/engine versions; paid-only sections are excluded from the preview payload server-side (not merely hidden by CSS). Export buttons (Markdown, PDF) call EP-019; 402 triggers the purchase CTA. Each export shows the content hash and generation timestamp for traceability.
