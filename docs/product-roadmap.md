# Nimphy — Master Product Roadmap

**Document Status:** Canonical Master Product Roadmap (Owner-approved subscription-only commercial model and six-pillar product direction recorded **2026-12-21**; unimplemented milestones remain gated on dependencies, ADRs, and owner sign-off)

**Governing Strategy:** [Product Strategy](product-strategy.md)

**Authoritative Engineering Step Sequence:** [17 — Implementation Roadmap](architecture/17-implementation-roadmap.md) (`STEP-001`–`STEP-067`)

**Current Implementation State:** [Nimphy Living Design Document](DESIGN.md) (`STEP-001`–`STEP-024` implemented; `STEP-025` target revised to Subscription-First Commercial Foundation)

---

## 1. Three-Dimensional Roadmap Architecture

Nimphy's roadmap separates three distinct dimensions so commercial capabilities, product pillars, and platform foundations evolve cleanly:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                       COMMERCIAL DIMENSION — COMMERCIAL & MONETISATION LAYER                    │
│     (Cross-Cutting Platform Capability — NOT a 7th Pillar and NOT a 7th Sequential Stage)       │
│  Three-Plan Catalogue (Free · Creator · Publisher) · Monthly/Annual Subscriptions Only          │
│  Provider Adapters (India UPI AutoPay + International PayPal Subscriptions) · Billing Records   │
│  Shared Entitlements & Usage Metering · Access Enforcement · Renewal/Expiry · Reconciliation    │
└───────┬──────────────────┬──────────────────┬──────────────────┬──────────────────┬─────────────┘
        │                  │                  │                  │                  │
        ▼                  ▼                  ▼                  ▼                  ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                              PRODUCT DIMENSION — SIX PRODUCT PILLARS                            │
│    DISCOVER    ───►   VALIDATE   ───►   CALCULATE   ───►    CREATE    ───►   PRODUCE  ───► OPTIMISE
│  (046–048)           (049–051)        (004–009, 015–023,   (052–055)        (056–059)     (060–062)
│                                        044–045; UNDERWRITE)
│   * Independent entry points at every pillar; explicit, provenance-preserving optional hand-offs *
└───────┬──────────────────┬──────────────────┬──────────────────┬──────────────────┬─────────────┘
        │                  │                  │                  │                  │
        ▼                  ▼                  ▼                  ▼                  ▼
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                         TECHNICAL FOUNDATION & PRODUCTION-READINESS DIMENSION                   │
│  Monorepo & Domain (001–003) · Persistence, Auth & Audit (010–014) · Two-Phase Deletion (040)   │
│  Hardening & Observability (041–043) · Security, Legal, DR, Runbooks & Launch Gates (063–067)   │
└─────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 1.1 Evolution Rules

1. **Independent pillar velocity:** Once shared foundations and commercial entitlements are ready, pillars may progress in parallel or sequence according to validated customer demand and dependency gates.
2. **Subscription-only commercial discipline:** No pillar may introduce one-time purchases, per-dossier payments, pay-per-export fees, or provider-specific billing logic. All paid access flows through the shared Commercial & Monetisation Layer.
3. **No invented commercial terms:** Final pricing, Free calculation quotas, Creator vs Publisher boundaries, AI limits, trials, and discounts remain **OPEN** (`OQ-015`–`OQ-016`) until ratified in `STEP-027`.

---

## 2. Complete Programme & Engineering Step Index (`STEP-001`–`STEP-067`)

| Programme / Dimension                                   | Step Range                                   | Status                           | Summary                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------- | -------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Technical Foundations (Core)**                        | `STEP-001`–`STEP-003`, `STEP-010`–`STEP-014` | **Implemented**                  | Monorepo, boundaries, `@nimphy/domain`, PostgreSQL, Clerk auth, Cases/Calc API, logging & audit                                                                                                                                                                                             |
| **`CALCULATE` (MVP Core — `UNDERWRITE` prog.)**         | `STEP-004`–`STEP-009`, `STEP-015`–`STEP-023` | **Implemented**                  | `@nimphy/rules`, `@nimphy/calc-engine`, Calc/Evidence/Results UI, `@nimphy/ai` memo, `@nimphy/documents` PDF & S3/RustFS                                                                                                                                                                    |
| **Commercial Layer (Historical Payments Schema)**       | `STEP-024`                                   | **Implemented**                  | Migration `007`, pure state machines (`ADR-018` historical record)                                                                                                                                                                                                                          |
| **Commercial Layer (Subscription-First Foundation)**    | `STEP-025` _(Revised)_                       | **Pending (Revised Target)**     | Three-plan catalogue (`Free`, `Creator`, `Publisher`), subscription domain contracts, shared entitlement & billing boundaries                                                                                                                                                               |
| **Commercial Layer (Subscription Billing & Providers)** | `STEP-026`–`STEP-039`                        | **Planned (`ADR-027` Proposed)** | PSP onboarding (`026`), policy (`027`), schema (`028`), adapters (`029`), UPI AutoPay (`030`), PayPal Subscriptions (`031`), checkout (`032`), webhooks (`033`), renewals (`034`), entitlements (`035`), management (`036`), reconciliation (`037`), legacy retirement (`038`), E2E (`039`) |
| **Technical Foundations (Lifecycle & Initial Gate)**    | `STEP-040`–`STEP-043`                        | **Planned**                      | Two-phase deletion (`040`), security hardening (`041`), observability & restore drill (`042`), initial release readiness (`043`)                                                                                                                                                            |
| **`CALCULATE` (Remaining Enhancements)**                | `STEP-044`–`STEP-045`                        | **Planned**                      | Official Rule Pack sourcing (`044`), production AI provider evaluation & activation (`045`)                                                                                                                                                                                                 |
| **`DISCOVER` Programme**                                | `STEP-046`–`STEP-048`                        | **Planned**                      | Ideas & reader profiles (`046`), research & provenance (`047`), controlled AI ideation & hand-off (`048`)                                                                                                                                                                                   |
| **`VALIDATE` Programme**                                | `STEP-049`–`STEP-051`                        | **Planned**                      | Comparables & competition (`049`), market evidence & uncertainty (`050`), validation reports & hand-off (`051`)                                                                                                                                                                             |
| **`CREATE` Programme**                                  | `STEP-052`–`STEP-055`                        | **Planned**                      | Book blueprints & outlines (`052`), research binders (`053`), manuscript workflows & history (`054`), controlled AI writing & QC (`055`)                                                                                                                                                    |
| **`PRODUCE` Programme**                                 | `STEP-056`–`STEP-059`                        | **Planned**                      | Manuscript validation (`056`), EPUB 3 generation (`057`), print-ready PDF (`058`), metadata & channel preflight (`059`)                                                                                                                                                                     |
| **`OPTIMISE` Programme**                                | `STEP-060`–`STEP-062`                        | **Planned**                      | Legal-gated sales/royalty records (`060`), actual-vs-projected calibration (`061`), portfolio & backlist analytics (`062`)                                                                                                                                                                  |
| **Production-Readiness & Launch Gates**                 | `STEP-063`–`STEP-067`                        | **Planned**                      | Threat model & payment security (`063`), legal/regulatory compliance (`064`), CI/CD/DR (`065`), runbooks & support ops (`066`), prod smoke & rollback release gate (`067`)                                                                                                                  |

Detailed engineering specifications, dependencies, acceptance criteria, and Definition of Done for every step live in [17 — Implementation Roadmap](architecture/17-implementation-roadmap.md).

---

## 3. Product Programmes (Six Pillars)

### 3.1 `CALCULATE` — Publishing Economics & Title Business Case (`STEP-004`–`009`, `015`–`023`, `044`–`045`)

- **Status:** Core deterministic engine, Rule Packs, UI, AI memo (`FakeLlmAdapter` dev/test), and Markdown/PDF dossier foundation **Implemented** (engineered as `UNDERWRITE`). Remaining enhancements: `STEP-044` (official Rule Packs) and `STEP-045` (production AI provider).
- **Dependency Alignment:** `STEP-044` depends on `013`, `018`, `OQ-005`, and `OQ-006`, and can be implemented and technically verified independently of deferred payment steps (`STEP-026`–`STEP-039`). `STEP-043` (initial release gate) requires `STEP-039`, `STEP-040`–`042`, and `STEP-044`. `STEP-045` remains separately dependent on `021`, `035`, and `ADR-017`.
- **Commercial Alignment:** `Free` users receive meaningful calculation access within approved usage limits; `Creator` and `Publisher` unlock expanded calculation, AI memo, and dossier export capabilities via the shared entitlement system (`STEP-025`, `STEP-035`).
- **Release Gates:** `doc 22 §14`, `STEP-043`, `STEP-044` (no `TEST_*` packs in production), `STEP-045` (`ADR-017` provider approval).

### 3.2 `DISCOVER` — Ideas, Reader Problems, Research & Opportunities (`STEP-046`–`STEP-048`)

- **Status:** **Planned** (`STEP-046`–`STEP-048`).
- **Capabilities:** Independent entry point; publishing ideas and opportunities; reader problems and audience profiles; research management with source provenance; opportunity exploration; controlled discovery AI ideation; optional user-approved hand-off to `VALIDATE` or `CALCULATE`.
- **Non-Goals:** Autonomous book generation; fabricated demand or search-volume scores.

### 3.3 `VALIDATE` — Comparables, Competition & Market Evidence (`STEP-049`–`STEP-051`)

- **Status:** **Planned** (`STEP-049`–`STEP-051`).
- **Capabilities:** Independent entry point; comparable-title research; competition analysis; market evidence capture with retrieval timestamps; evidence quality and uncertainty reporting; validation reports; optional user-approved hand-off to `CALCULATE` or `CREATE`.
- **Non-Goals:** Manufacturing market data or opaque demand scores; unauthorized scraping or ToS-violating data ingestion.

### 3.4 `CREATE` — Blueprints, Research Binders & Controlled Manuscripts (`STEP-052`–`STEP-055`)

- **Status:** **Planned** (`STEP-052`–`STEP-055`).
- **Capabilities:** Independent entry point; book blueprints; structure and chapter outlines; research binders; manuscript workflows with immutable/auditable version history; controlled AI-assisted writing preserving author control and source attribution; editing and quality control.
- **Non-Goals:** Ungrounded one-click full-book generation; bypassing author approval.

### 3.5 `PRODUCE` — Validation, EPUB, Print PDF & Channel Preflight (`STEP-056`–`STEP-059`)

- **Status:** **Planned** (`STEP-056`–`STEP-059`) beyond `CALCULATE` dossier rendering.
- **Capabilities:** Independent entry point for existing manuscripts; manuscript structural validation; EPUB 3 generation and conformance validation; print-ready PDF production; metadata and publication assets; channel-specific preflight checks; optional user-approved feedback of final page count/file size to `CALCULATE`.
- **Non-Goals:** Guaranteeing retailer acceptance; pay-per-export fees.

### 3.6 `OPTIMISE` — Actuals vs Projections & Portfolio Intelligence (`STEP-060`–`STEP-062`)

- **Status:** **Planned** (`STEP-060`–`STEP-062`); external marketplace/KDP ingestion remains legally gated (`RISK-027`).
- **Capabilities:** Independent entry point; user-supplied sales and royalty records; actual-versus-projected performance comparison; forecast calibration; portfolio and backlist analytics; strictly evidence-backed improvement recommendations.
- **Non-Goals:** Automated retailer scraping, credential bypass, or unlawful/unsupported KDP data ingestion.

---

## 4. Commercial Programme — Shared Commercial & Monetisation Layer (`STEP-024`–`STEP-039`)

- **Status:** `STEP-024` **Implemented** (historical schema/state machines); `STEP-025` **Revised Target** (Subscription-First Commercial Foundation); `STEP-026`–`STEP-039` **Planned (`ADR-027` Proposed)**.
- **Three-Plan Architecture:** `Free` (permanent free tier with limited `CALCULATE` access), `Creator` (monthly/annual), and `Publisher` (monthly/annual). One-time purchases, per-dossier payments, and pay-per-export products are **prohibited**.
- **Shared Capabilities:** Plans & product catalogue, subscription lifecycle, payment processing, billing records, provider adapters (India UPI AutoPay + International PayPal Subscriptions conditional on `STEP-026`), provider events (verified webhook inbox), customer entitlements, usage metering & limits, access enforcement, and reconciliation & audit.
- **Open Decisions:** `OQ-015` (pricing, Free quota, Creator/Publisher boundaries, trials/discounts), `OQ-016` (renewal/grace/cancellation/refund policies), `OQ-018` (India PSP & PayPal Subscriptions eligibility).

---

## 5. Technical Foundations & Production-Readiness Programme (`STEP-040`–`STEP-043`, `STEP-063`–`STEP-067`)

- **Platform Foundations (`STEP-040`–`STEP-043`):** Two-phase deletion & ledger (`040`), security & privacy hardening (`041`), observability & restore drill (`042`), and initial release readiness (`043`). None of `040`–`043` is misclassified as subscription implementation.
- **Production-Readiness Gates (`STEP-063`–`STEP-067`):** Security/threat-modelling & payment audit (`063`), legal/regulatory/compliance sign-off (`064`), CI/CD separation, performance & disaster recovery (`065`), operational runbooks, incident response & billing/support ops (`066`), and production smoke testing, rollback verification & final go-live gate (`067`).
