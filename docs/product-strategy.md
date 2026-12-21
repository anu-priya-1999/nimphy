# Nimphy — Master Product Vision and Strategy

**Document Status:** Canonical Product Vision & Strategy (Owner-approved subscription-only commercial model and six-pillar product direction recorded **2026-12-21**; individual unimplemented pillar capabilities, detailed requirements, and commercial pricing/quotas remain **Proposed** or **OPEN** unless separately approved)

**Repository:** `anu-priya-1999/nimphy`

**Implementation Anchor:** `STEP-001`–`STEP-024` implemented (`docs/DESIGN.md`); `STEP-025` target scope revised to **Subscription-First Commercial Foundation** (`ADR-027` `Proposed`; `STEP-025`–`STEP-067` on the master engineering roadmap).

---

## 1. Product Vision, Mission, and Positioning

### 1.1 Vision & Mission

Nimphy is a **connected publishing intelligence platform** that helps independent authors, small-imprint publishers, and publishing consultants **discover** opportunities, **validate** them, **calculate** their economics, **create** books, **produce** publication-ready assets, and **optimise** publishing performance.

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                         COMMERCIAL & MONETISATION LAYER (Cross-Cutting)                         │
│   Three-Plan Catalogue (Free · Creator · Publisher) · Monthly & Annual Subscriptions Only         │
│   Provider Adapters (India UPI AutoPay + International PayPal Subscriptions) · Billing Records  │
│   Shared Entitlements & Metering · Access Enforcement · Renewal/Expiry · Reconciliation & Audit │
└───────┬──────────────────┬──────────────────┬──────────────────┬──────────────────┬─────────────┘
        │                  │                  │                  │                  │
        ▼                  ▼                  ▼                  ▼                  ▼
  ┌──────────┐       ┌──────────┐       ┌──────────┐       ┌──────────┐       ┌──────────┐       ┌──────────┐
  │ DISCOVER │ ───►  │ VALIDATE │ ───►  │CALCULATE │ ───►  │  CREATE  │ ───►  │ PRODUCE  │ ───►  │ OPTIMISE │
  └──────────┘       └──────────┘       └──────────┘       └──────────┘       └──────────┘       └──────────┘
   (Entry 1)          (Entry 2)          (Entry 3)          (Entry 4)          (Entry 5)          (Entry 6)
                                    [UNDERWRITE prog.]
```

- **Commercial & Monetisation Layer** sits **above and across** all six pillars as a shared platform capability—**not** a seventh product pillar and **not** a seventh sequential stage.
- **Independent entry points & optional hand-offs:** Customers may enter at **any** pillar relevant to their immediate need (e.g., entering directly at `PRODUCE` with an existing manuscript) and may optionally hand off validated outputs to subsequent pillars without being forced through a mandatory linear wizard.

### 1.2 Positioning & What Nimphy Is Not

Nimphy is **not** a generic one-click AI book generator, not an ungrounded chatbot, not a standalone keyword-scraping utility, and not a speculative "guaranteed income" calculator. Its differentiation hypothesis (`Assumption — not yet validated`) is connecting **evidence-backed publishing decisions**, **deterministic financial calculation**, **controlled human-in-the-loop book creation**, **standards-compliant asset production**, and **actual-versus-projected performance optimisation** on top of explicit provenance and reproducible numbers.

---

## 2. The Six Product Pillars

| #   | Pillar        | Product-Facing Definition                                                                                                            | Existing Engineering Mapping & Status                                                                                                                                                    |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **DISCOVER**  | Discover publishing ideas, reader problems, audience profiles, research, and opportunities.                                          | **Planned (`STEP-046`–`STEP-048`).** Not yet implemented; requires validated requirements and ADRs.                                                                                      |
| 2   | **VALIDATE**  | Investigate comparable titles, competition, market evidence, evidence quality/uncertainty, and opportunity viability.                | **Planned (`STEP-049`–`STEP-051`).** Not yet implemented; requires data-rights/ToS compliance and ADRs.                                                                                  |
| 3   | **CALCULATE** | Evaluate publishing economics through deterministic royalties, costs, scenarios, break-even, sensitivity, Rule Packs, and dossiers.  | **Active MVP Wedge.** Represented in existing engineering terminology by the **UNDERWRITE** programme (`STEP-001`–`STEP-023` implemented; remaining enhancements `STEP-044`–`STEP-045`). |
| 4   | **CREATE**    | Develop book blueprints, chapter outlines, research binders, manuscripts, controlled AI-assisted writing, and editorial quality.     | **Planned (`STEP-052`–`STEP-055`).** Not yet implemented; requires validated requirements and ADRs.                                                                                      |
| 5   | **PRODUCE**   | Validate manuscripts and generate publication-ready EPUB, print-ready PDF, metadata, assets, and channel preflight checks.           | **Planned (`STEP-056`–`STEP-059`)** beyond `CALCULATE` dossier PDF/Markdown generation in `@nimphy/documents`.                                                                           |
| 6   | **OPTIMISE**  | Compare actual performance with projections, manage sales/royalty records, and run portfolio, backlist, and calibration diagnostics. | **Planned (`STEP-060`–`STEP-062`).** Not yet implemented; external marketplace/KDP data ingestion remains legally gated (`RISK-027`, `doc 02 §6`).                                       |

### 2.1 Naming Convention & Engineering Continuity

- **Product-facing names:** Use **`CALCULATE`** (not `UNDERWRITE`) and **`OPTIMISE`** (not `OPTIMIZE`) in all product-facing strategy, roadmap, and user-facing documentation.
- **Engineering continuity:** Preserve existing engineering identifiers, package names, database schemas, and historical step records (`UNDERWRITE` programme references, `business_cases`, `@nimphy/calc-engine`, `ADR-001`–`ADR-027`, `STEP-001`–`STEP-024`) where renaming would create unnecessary churn. **The existing `UNDERWRITE` engineering programme represents the `CALCULATE` pillar.**

---

## 3. User Personas and Product Journeys

All personas and willingness-to-pay statements remain **hypotheses to validate** (`doc 01`, `doc 02 §1`):

| ID      | Persona                              | Primary Pain (Hypothesised)                                                                                            | Typical Entry Pillar(s)                         |
| ------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `PER-1` | **Independent author-publisher**     | Unlabelled spreadsheet guesses before spending on editing, cover, and print; fragmented creation and production tools. | `DISCOVER`, `CALCULATE`, `CREATE`, or `PRODUCE` |
| `PER-2` | **Small-imprint publisher / editor** | Inconsistent assumptions across competing title proposals; lack of standardised economics and portfolio tracking.      | `VALIDATE`, `CALCULATE`, or `OPTIMISE`          |
| `PER-3` | **Publishing consultant**            | Time spent assembling defensible, evidence-cited business cases and production specs for clients.                      | `VALIDATE`, `CALCULATE`, or `PRODUCE`           |

Which persona is the primary commercial buyer remains **OPEN** (`OQ-002`).

---

## 4. Independent Entry Points Into Each Pillar

Nimphy must **not** force users through a mandatory six-step wizard. Every pillar must remain independently useful when entered directly:

- **Enter at `DISCOVER`:** Explore reader problems, audience profiles, research, and opportunity hypotheses from scratch.
- **Enter at `VALIDATE`:** Bring an existing book idea or working title to test comparables, competition, market evidence, and evidence gaps.
- **Enter at `CALCULATE`:** Enter a title concept, format, marketplace, list price, and cost structure directly to run deterministic economics, AI-narrated memo synthesis, and dossier export (the active Title Business Case wedge).
- **Enter at `CREATE`:** Bring a validated concept or personal outline to build structured chapter blueprints, research binders, and controlled manuscript drafts.
- **Enter at `PRODUCE`:** Bring an existing manuscript to validate, format into EPUB/print-ready PDF, prepare metadata, and run channel preflight checks.
- **Enter at `OPTIMISE`:** Bring existing published titles, user-supplied royalty/sales records (subject to legal/ToS restrictions), and optional prior projections to compare actuals vs projections and analyse backlist portfolios.

---

## 5. Explicit, Optional Hand-Offs Between Pillars

When a user chooses to connect work across pillars, hand-offs must be **explicit, user-initiated, and provenance-preserving**:

1. **No silent mutation between pillars:** A downstream or upstream pillar must never silently overwrite inputs, revisions, or assumptions in another pillar.
2. **Provenance travels with accepted data:** Every datum transferred across pillars carries its origin and provenance classification (`user_input`, `official_fact`, `estimate`, `assumption`).
3. **User approval before business-case adoption:** Any values suggested by `DISCOVER`, `VALIDATE`, `PRODUCE`, or AI assistance require explicit user review and approval before becoming inputs to a `CALCULATE` `Case Revision`.
4. **Reproducibility preserved:** `CALCULATE` runs remain immutably bound to their `Case Revision`, `Rule Pack` semver, and `calc-engine` version (`P-03`, `P-04`, `ADR-023`, `ADR-024`).

---

## 6. Evidence, Provenance, and Trust Principles

- **Strict provenance taxonomy (`P-07`):** Domain provenance remains strictly `{ user_input, official_fact, estimate, assumption }`. Machine-generated or external-source metadata is recorded in separate attributes without altering the provenance enum.
- **Honest uncertainty (`INV-10`–`INV-12`):** Missing evidence is surfaced explicitly; illustrative scenarios are never presented as guaranteed outcomes; disclaimers appear across UI, memos, and dossiers.
- **No fabricated metrics:** Neither `VALIDATE` nor `OPTIMISE` may manufacture market data, demand scores, search volumes, competitor sales, or royalty actuals.
- **Source & legal compliance:** External data collection and retailer/KDP report imports (`RISK-027`) remain gated on legal and terms-of-service review; Nimphy must never require unlawful or unsupported marketplace data access.

---

## 7. Deterministic Engineering vs AI Responsibilities

- **Deterministic core, probabilistic edge (`P-01`):** Pure functions in `@nimphy/calc-engine` compute all financial numbers with zero I/O, zero floating-point money math (`ADR-005`), and zero AI imports.
- **AI boundaries (`doc 09`, `AIR-01`–`AIR-11`):** AI may explain verified results, draft structured memos using number-token grounding (`{{N:...}}`), assist with structured ideation/drafting under human editorial control, and suggest questions to investigate. AI **must never** compute, alter, round, or invent financial numbers, sales figures, or verified facts.
- **Fail-closed validation (`ADR-007`):** All AI outputs are treated as untrusted until schema-validated and number-grounded; production AI provider selection remains **OPEN** (`ADR-017`, `STEP-045`).

---

## 8. Shared Commercial & Monetisation Layer

The **Commercial & Monetisation Layer** is a shared, cross-cutting platform capability governing how customers subscribe to and access capabilities across all six pillars. It is **not** a seventh pillar.

### 8.1 Target Architecture Responsibilities

1. **Plans & Product Catalogue:** Server-authoritative definitions for `Free`, `Creator`, and `Publisher` plans across monthly and annual billing intervals.
2. **Subscription Lifecycle:** Independent state management (`CREATED`, `AUTHORIZATION_PENDING`, `ACTIVE`, `RENEWAL_DUE`, `PAST_DUE`, `RETRY_PENDING`, `GRACE_PERIOD`, `CANCELLED_AT_PERIOD_END`, `EXPIRED`, `SUSPENDED_OR_REVOKED`).
3. **Payment Processing:** Server-side recurring charge/mandate execution and verification.
4. **Billing Records:** Immutable subscription, recurring-payment, invoice/receipt, and settlement records.
5. **Provider Adapters:** Pluggable adapters behind `SubscriptionProviderPort` (India UPI AutoPay via approved PSP; International PayPal Subscriptions subject to eligibility).
6. **Provider Events:** Signature-verified, persist-then-process webhook inbox (`RECEIVED`, `FAILED_RETRYABLE`, `PROCESSED`, `IGNORED`, `REJECTED`, `FAILED_TERMINAL`).
7. **Customer Entitlements:** One shared, provider-independent entitlement system (`entitlement_grants` / `subscription_entitlements`) governing capability access across all six pillars.
8. **Usage Metering & Limits:** Server-side tracking and enforcement of calculation quotas, AI usage caps, and plan limits.
9. **Access Enforcement:** Fail-closed server-side entitlement and quota checks on every protected route and export.
10. **Reconciliation & Audit:** Automated settlement reconciliation, invariant monitoring, and append-only `audit_log`.

### 8.2 Non-Negotiable Commercial Invariants

- **Server-side verification (`INV-13`, `P-05`):** A successful browser redirect never grants an entitlement by itself. Access follows verified, persisted application state.
- **Provider independence:** Product pillars must **not** implement their own payment systems or contain provider-specific billing logic (no PayPal, Cashfree, or Razorpay coupling inside `DISCOVER`, `VALIDATE`, `CALCULATE`, `CREATE`, `PRODUCE`, or `OPTIMISE`).
- **Settlement independence (`doc 08 §15.1`):** Customer entitlement follows verified subscription/payment state, never merchant bank-settlement payout timing.

---

## 9. Subscription-Only Commercial Model (Owner-Approved)

Nimphy's commercial model is **subscription-only** with **exactly three plans**:

| Plan          | Commercial Model                    | Core Access & Boundaries                                                                                                           |
| ------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Free**      | Permanent free tier                 | Meaningful access to `CALCULATE` with limited calculations (exact quota **OPEN** pending `STEP-027`).                              |
| **Creator**   | Paid monthly or annual subscription | Paid individual subscription unlocking expanded capabilities across Nimphy pillars (exact boundaries **OPEN** pending `STEP-027`). |
| **Publisher** | Paid monthly or annual subscription | Paid higher-tier subscription for multi-title/advanced publishing workflows (exact boundaries **OPEN** pending `STEP-027`).        |

### 9.1 Explicitly Prohibited Commercial Products

The following are **explicitly prohibited** in Nimphy's product offering:

- One-time purchases.
- Per-dossier payments.
- Pay-per-export purchases.
- Standalone one-time calculation purchases.
- Other one-time customer-payment products.

### 9.2 Historical `STEP-025` PayPal Orders v2 Reconciliation

- The existing uncommitted/historical PayPal Orders v2 implementation (`EP-015`, `EP-016`, `EP-017`, `DossierCheckoutPanel`, `orders` one-time flow) was built under the superseded one-time dossier model (`ADR-018`) and is **not** approved as Nimphy's subscription product.
- `STEP-025` target scope is revised to **Subscription-First Commercial Foundation**. Existing historical Orders v2 code is preserved untouched during roadmap planning and reconciled/retired in `STEP-029` and `STEP-038`.

---

## 10. Open Commercial & Policy Decisions (Do Not Invent)

The following commercial parameters remain **OPEN** (`OQ-015`, `OQ-016`, `OQ-018`, `STEP-026`, `STEP-027`) until researched and explicitly approved by the owner:

- Final monthly and annual prices (USD, INR, or other currencies) for `Creator` and `Publisher`.
- Exact `Free` plan calculation quota and reset cadence.
- Exact feature and usage-limit boundaries between `Free`, `Creator`, and `Publisher`.
- AI credit/usage caps, trial availability, and discount/promotional policies.
- Renewal retry, grace-period duration, cancellation, proration, and refund policies.
- Provider selection for India UPI AutoPay (Cashfree vs Razorpay) and PayPal Subscriptions eligibility (`STEP-026`).

---

## 11. Security, Privacy, and Data Governance

- **Least privilege & ownership (`P-06`):** Every query scopes to the authenticated `userId`; `pending_deletion` resources return `404`.
- **Two-phase deletion & financial preservation (`ADR-021`, `STEP-040`):** User content is purged on deletion while minimised financial/audit records remain valid via `RESTRICT`/`SET NULL` foreign keys and tombstoned user rows.
- **Webhook security:** Raw-body signature verification occurs before persistence; verified events use a retry-safe inbox (`ADR-019`).
- **Legal & tax boundaries (`OQ-009`, `OQ-011`, `RISK-025`):** Retention periods, VAT/GST/export tax handling, and terms/privacy notices remain **OPEN** pending legal/tax review (`STEP-064`).

---

## 12. Delivery Horizons & Production Readiness

| Horizon                                          | Scope                                                                                                                                                                                                                         | Engineering Steps                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **Foundations & `CALCULATE` Core**               | Foundations, `@nimphy/calc-engine`, `@nimphy/rules`, Persistence/Auth, Calc UI, `@nimphy/ai`, `@nimphy/documents`, Payments schema (`STEP-024`)                                                                               | `STEP-001`–`STEP-024` (Implemented) |
| **Commercial & Subscription Billing**            | Revised `STEP-025` Subscription-First Foundation, Provider Onboarding (`STEP-026`), Policy (`STEP-027`), Schema/Adapters/UPI AutoPay/PayPal Subscriptions/Webhooks/Renewals/Entitlements/Reconciliation/Legacy Retirement/E2E | `STEP-025`–`STEP-039`               |
| **Technical Foundations & Initial Release Gate** | Two-phase deletion (`STEP-040`), Security hardening (`STEP-041`), Observability/restore (`STEP-042`), Initial release gate (`STEP-043`)                                                                                       | `STEP-040`–`STEP-043`               |
| **`CALCULATE` Enhancements**                     | Official Rule Pack sourcing (`STEP-044`), Production AI provider (`STEP-045`)                                                                                                                                                 | `STEP-044`–`STEP-045`               |
| **Multi-Pillar Expansion**                       | `DISCOVER` (`046`–`048`), `VALIDATE` (`049`–`051`), `CREATE` (`052`–`055`), `PRODUCE` (`056`–`059`), `OPTIMISE` (`060`–`062`)                                                                                                 | `STEP-046`–`STEP-062`               |
| **Production-Readiness & Launch Gates**          | Threat model/payment security (`063`), Legal/regulatory (`064`), CI/CD/DR (`065`), Runbooks/ops (`066`), Production smoke/rollback/go-live (`067`)                                                                            | `STEP-063`–`STEP-067`               |
