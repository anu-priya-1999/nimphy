# 02 — Product Scope and Requirements

Owner of: requirement IDs (FR/NFR), scope, exclusions, open product questions.

Priority key: **P0** = MVP-blocking, **P1** = MVP-desired, **P2** = post-MVP candidate (not scheduled).

## 1. Personas (all hypotheses — *Assumption — not yet validated*)

| ID | Persona | Goal | Pain (hypothesised) |
|---|---|---|---|
| PER-1 | Independent author-publisher | Decide whether a title is worth paying for editing, cover, and print | Unlabelled spreadsheet guesses |
| PER-2 | Small-imprint publisher / editor | Compare title proposals with consistent economics | Inconsistent assumptions across titles |
| PER-3 | Publishing consultant | Deliver a defensible business case to a client | Time spent assembling and formatting |

## 2. User journeys

**J-1 Create and evaluate (PER-1):** sign in → create case → enter inputs → review validation messages → run calculation → compare low/base/high → read break-even and sensitivity → read AI explanation.

**J-2 Subscribe and export (intended commercial model, `ADR-028` / `ADR-027`):** sign in → use `Free` tier with limited calculations or select `Creator` / `Publisher` monthly or annual subscription plan → complete provider mandate/subscription authorization (India: UPI AutoPay; International: PayPal Subscriptions, conditional on eligibility/approval) → backend verifies subscription activation/payment → access entitled capabilities and export eligible dossiers (PDF/Markdown) per subscription entitlement policy. *(Legacy `STEP-025` PayPal Orders v2 one-time checkout is unapproved and scheduled for reconciliation/retirement in `STEP-029` and `STEP-038`.)*

**J-3 Revise:** edit inputs → a new Case Revision is created → recalculate → compare to previous run. Old dossiers remain reproducible.

## 3. Use cases

| ID | Use case |
|---|---|
| UC-01 | Create a Business Case |
| UC-02 | Edit inputs (creates Case Revision) |
| UC-03 | Attach Evidence Items with provenance |
| UC-04 | Run Calculation (low/base/high) |
| UC-05 | View break-even and sensitivity |
| UC-06 | Generate AI explanation and Memo |
| UC-07 | Preview Dossier |
| UC-08 | Subscribe to Nimphy Plan (supersedes one-time dossier purchase for new offerings; `ADR-027`) |
| UC-09 | Export Dossier (PDF/Markdown) |
| UC-10 | View Rule Pack used for a run |
| UC-11 | Delete case and data |

## 4. Functional requirements

| ID | Requirement | Pri | Acceptance criteria (summary) |
|---|---|---|---|
| FR-001 | Create, list, read, archive, delete Business Cases owned by the user | P0 | Another user's case returns 404; deletion is two-phase (doc 06 §8, doc 07 §6): immediate hide (404), asynchronous purge of content and stored files, payment records retained in minimised form; refused while a payment is in flight (`ERR-LIFE-001`); paid access loss needs explicit acknowledgement (`ERR-LIFE-002`) |
| FR-002 | Structured input form: concept (title, genre/category, notes), format(s), marketplace, currency, list price in integer minor units, page count for physical books, exact decimal string file size in MB (`fileSizeMb`) for ebooks, production costs, quotes, references | P0 | Schema-validated server-side; rejects non-string/zero/negative/malformed file sizes and out-of-bounds prices; field-level errors with codes (doc 07) |
| FR-003 | Each input carries `provenance` ∈ {user_input, official_fact, estimate, assumption} and optional Evidence reference | P0 | Provenance visible in UI, API, calculation trace, and dossier |
| FR-004 | Inputs saved as immutable Case Revisions; calculations bind to one revision | P0 | Editing never mutates a prior revision |
| FR-005 | Deterministic calculation of per-unit economics (gross royalty, physical print cost, proportional ebook delivery cost without integer-MB ceiling, and net contribution by subtraction) per Rule Pack rounding semantics (ADR-005) | P0 | Golden fixtures pass bit-for-bit; 100% calc-engine branch coverage; exact rational intermediate arithmetic (doc 12) |
| FR-006 | Low/base/high scenarios defined by explicit user-editable scenario parameters (units sold, price, cost variance) | P0 | Scenario parameters stored with run; labelled "illustrative" |
| FR-007 | Break-even calculation (units and revenue); explicit "not reachable" result when unit contribution ≤ 0 | P0 | Boundary tests: exact break-even, zero, negative contribution |
| FR-008 | Sensitivity analysis: one-at-a-time perturbation of declared drivers; results ranked | P0 | Reproducible; perturbation sizes recorded |
| FR-009 | Versioned Rule Packs with source reference and effective dates; run records pack id + version + engine version | P0 | Run output includes both; superseded packs remain readable |
| FR-010 | Calculation trace: each output links to inputs and rule steps | P0 | Trace JSON available via API and in dossier appendix |
| FR-011 | Missing-evidence report: list fields lacking evidence or relying on estimates/assumptions | P0 | Appears in UI, memo, dossier |
| FR-012 | AI explanation and Memo grounded in Calculation Run output and Evidence Items | P0 | Output validator (doc 09) rejects ungrounded numbers |
| FR-013 | Dossier generation in Markdown and PDF from a specific run + memo | P0 | Deterministic section order; hash stored |
| FR-014 | Free preview of dossier (OQ-004 **Closed 2026-12-10**: executive summary, headline metrics, high-level break-even, missing-evidence warnings, disclaimers; excludes paid content server-side) | P1 | Preview never contains paid-only content and never triggers paid AI generation |
| FR-015 | Subscription checkout & mandate authorization: server creates subscription/mandate session with the regional PSP (India: UPI AutoPay via Cashfree/Razorpay; International: PayPal Subscriptions, conditional on approval); buyer authorizes on PSP; server grants access only after verified subscription/payment evidence (`ADR-027`). *(Legacy `STEP-025` Orders v2 capture flow is retired before subscription launch.)* | P0 | Doc 08 §12–§15; no client-trusted redirect success; no one-time order machine reuse |
| FR-016 | Webhook & event intake verifies provider signatures server-side **before storing** (PayPal postback/CRC32, Cashfree `x-webhook-signature`, Razorpay `X-Razorpay-Signature` HMAC-SHA256 on raw body), persists verified events, processes them atomically with explicit status/lease/retry, and grants/updates entitlements idempotently | P0 | Doc 08 §5, §12–§15; forged, duplicate-after-failure, concurrent, crash and poison-event tests |
| FR-017 | Export and paid-capability endpoints enforce subscription Entitlement and usage limits server-side (`Free`, `Creator`, `Publisher`) | P0 | 402/403 without active entitlement or when quota exceeded; historical `ADR-018` records handled per `OQ-017` |
| FR-018 | Authentication and per-user data isolation | P0 | Authorization tests (doc 12) |
| FR-019 | Subscription plans & billing intervals configurable server-side (monthly and annual; INR for India UPI AutoPay, foreign currency for PayPal Subscriptions; exact prices/quotas **OPEN** pending owner decision) | P1 | No price or quota hard-coded in UI or API |
| FR-020 | Subscription cancellation, renewal failure/grace, refund/reversal, and historical one-time refund/reversal (`ADR-018` for legacy orders; subscription policy **OPEN** pending `STEP-027` owner decision) | P1 | State machines in doc 08 §6 (legacy) and §12–§14 (subscription) |
| FR-021 | Audit log of security- and money-relevant actions | P0 | Doc 06 `audit_log` |
| FR-022 | Account data export and two-phase account deletion on request (tombstoned user row, content purge, minimised retained payment records, backups handled by ledger replay) | P1 | Doc 06 §8; retention periods and legal basis **OPEN — requires legal review** |
| FR-023 | Admin/operator tooling for Rule Pack publication and payment reconciliation, minimal and non-public | P1 | CLI or restricted route; **OPEN** form |
| FR-024 | Disclaimer text stating scenarios are illustrative and not guarantees | P0 | Present in UI, memo, dossier |

## 5. Non-functional requirements

| ID | Requirement | Target (*Assumption — not yet validated*) |
|---|---|---|
| NFR-001 | Calculation determinism | Same inputs + rule + engine version ⇒ identical output bytes |
| NFR-002 | Calculation latency | p95 < 500 ms server time (no I/O in engine) |
| NFR-003 | AI memo latency | p95 < 60 s; async-tolerant UI |
| NFR-004 | Availability during early stage | Best effort; no SLA promised |
| NFR-005 | Webhook processing | Retry-safe and idempotent; ack < 5 s; no verified event silently lost (persisted inbox, sweeper, reconciliation); stuck and terminal events detected by monitoring (doc 08 §5.11) |
| NFR-006 | Security baseline | Controls in doc 11 implemented before any real-money launch |
| NFR-007 | Accessibility | WCAG 2.2 AA as a target; audited before launch |
| NFR-008 | Test coverage | Engine: 100% branch coverage; overall gates in doc 22 |
| NFR-009 | Cost | Fixed infra at or near zero until validation passes; AI cost per dossier capped (doc 16) |
| NFR-010 | Observability | Structured logs with correlation IDs; no PII or full prompts in logs by default |
| NFR-011 | Maintainability | Module boundaries enforced by lint rules (doc 03) |
| NFR-012 | Privacy | Data minimisation; retention schedule defined (doc 11) |
| NFR-013 | Portability | No vendor-specific SQL beyond Postgres features documented in doc 06 |
| NFR-014 | Reproducibility | Any dossier can be regenerated from stored revision + run + memo |

## 6. MVP scope and explicit exclusions

**In MVP:** FR-001…FR-018, FR-021, FR-024 (P0 set) plus P1 items as capacity allows.

**Excluded (must not enter silently):**

| Excluded | Reason | Evidence status |
|---|---|---|
| External market-demand scoring | Unvalidated; needs data and methodology | No evidence of demand or method |
| Licensed market-data integrations | Cost and contractual risk | No evidence |
| Keyword research and clustering | Different product (predecessor free-tool idea, doc 01 R-2) | No evidence |
| KDP sales-report upload/import | Requires legal review first | **Legal uncertainty unresolved** (RISK-027) |
| Actual-sales tracking | Post-launch lifecycle, not the wedge | No evidence |
| Research-to-results tracking | Same | No evidence |
| Publishing project management | Out of wedge | **No confirmed demand** for broader publishing workflows |
| Agency/team features | Requires multi-user model | **No confirmed demand**; the predecessor agency tier was a pricing hypothesis only (doc 01 R-1) |
| One-time purchases, per-dossier payments, pay-per-export purchases, standalone one-time calculation purchases, and other one-time customer-payment products | **Explicitly prohibited** by owner-approved subscription-only commercial model (2026-12-21, `ADR-028`). Nimphy offers only `Free`, `Creator` (monthly/annual), and `Publisher` (monthly/annual). Legacy `STEP-025` Orders v2 code is unapproved and scheduled for reconciliation/retirement (`STEP-038`). | Owner commercial decision (2026-12-21, `ADR-028`) |
| Future product pillars (`DISCOVER`, `VALIDATE`, `CREATE`, `PRODUCE` beyond dossier export, `OPTIMISE`) | Planned on the master roadmap (`STEP-046`–`STEP-062`, [Product Roadmap](../product-roadmap.md)), but **out of current `CALCULATE` MVP scope** until each step is explicitly authorised. | Planned (`STEP-046`–`STEP-062`); implementation gated on authorization |
| Complex multi-tenant enterprise functionality | Premature | No evidence |

**Amendment process:** adding anything above requires a new ADR with rationale, an update to this section, and owner approval.

## 7. Assumptions

| ID | Assumption — not yet validated |
|---|---|
| A-1 | Users can supply reasonable production-cost quotes |
| A-2 | A single-currency-per-case model is acceptable at first |
| A-3 | Platform/marketplace coverage is tracked at configuration level under Wave 1 & Wave 2 discovery (**Closed**, OQ-005, ADR-030) |
| A-4 | Users accept AI-drafted memos if numbers are verifiably from the engine |
| A-5 | Regional recurring payment rails (India: UPI AutoPay via Cashfree/Razorpay under RBI's April 21, 2026 *Digital Payments – E-Mandate Framework, 2026*, where ₹15,000 is the general per-transaction threshold for recurring transactions without additional AFA—transactions above ₹15,000 require AFA, and the ₹1 lakh exceptions apply only to specified RBI categories rather than ordinary SaaS subscriptions; International: PayPal Subscriptions) are eligible and approved for Nimphy's individual-operated business (**UNVERIFIED — conditional on merchant onboarding, KYC, and API approval in `STEP-026`**) |

## 8. Open product questions

| ID | Question | Status |
|---|---|---|
| OQ-001 | Do the real repository, research register, and validation report exist elsewhere, and do they contradict this package? | OPEN — requires explicit decision |
| OQ-002 | Which persona is the primary buyer? | OPEN |
| OQ-003 | One dossier per case revision, or per case with unlimited regeneration? | **Closed (2026-12-10):** Immutable, versioned dossier snapshot associated with a specific calculation run (`calculation_runs.id`). Regeneration must create a distinct version and must never overwrite an existing dossier artifact. |
| OQ-004 | What is free vs paid (preview vs export)? | **Closed (2026-12-10):** Adopt the freemium split. Free preview includes the executive summary, headline financial metrics, high-level break-even information, missing-evidence warnings, and disclaimers. Paid content includes detailed scenarios, sensitivity analysis, calculation trace, full evidence, and memo content. Exclusion is enforced server-side; free preview must not trigger paid AI generation. |
| OQ-005 | Which marketplaces and formats are in MVP? | **Closed (2026-12-31, ADR-030):** Adopted universal multi-platform Rule Pack v2 discovery & validation strategy. **Wave 1 candidates:** Amazon KDP, IngramSpark, Draft2Digital, Apple Books, Kobo Writing Life. **Wave 2 discovery candidates:** Google Play Books, Barnes & Noble Press, Lulu, PublishDrive, StreetLib, ACX / Findaway Voices. Coverage is tracked at configuration level (platform, route, territory, format, currency, variant, business model, contractual eligibility); only verified configurations may be marked `production_supported`, and unsupported/unverified configurations fail closed (or are explicitly marked `estimated` where permitted). |
| OQ-006 | Source of truth and refresh cadence for official royalty/cost rules | **Closed (2026-12-31, ADR-030):** Official first-party platform documentation and authorized contractual data are authoritative; third-party datasets are reference/cross-check inputs only (license audited, reconciled against first-party evidence before production). Record source identity, retrieval date, effective dates, licensing/authority status, and verification history. Target **90-day** periodic review and **14-calendar-day** event-triggered review. Material announced/detected rule changes trigger `pending_verification` (or another safe unsupported state) before taking effect; SemVer alone never invalidates historical calculations. Never invent missing rules, contracts, tax treatment, or financial values (`OQ-009` tax boundary preserved). |
| OQ-007 | Refund policy and entitlement behaviour on refund/reversal | **Closed for historical one-time purchases (2026-12-13, ADR-018 Accepted); Superseded for new commercial offerings (2026-12-15, ADR-027 Proposed):** Historical per-case `dossier_export` entitlements (`orders`, `entitlements`) remain valid for previously purchased cases and governed by `ADR-018` (revoke on verified refund/reversal or case deletion with `acknowledgePaidLoss = true`, `settleCapture`-only grant). New commercial offerings are **subscription-only**; subscription refund, cancellation, grace-period, and entitlement policies are **OPEN** (`OQ-015`–`OQ-018`, `STEP-027`). |
| OQ-008 | Is a concierge phase (manual dossiers) run before building billing? | OPEN |
| OQ-009 | Tax/VAT handling for sales | OPEN — requires legal/tax advice |
| OQ-010 | Account model: required sign-in before calculation, or anonymous until checkout? | **Closed (2026-11-26):** Visitors may run non-persistent calculations anonymously without signing in; sign-in is required before creating/saving a persistent business case or accessing persistent user-specific data. |
| OQ-011 | How long must orders, payment events, entitlements, audit rows and the tombstone user row be retained after deletion, and do pseudonymous ids count as personal data? | OPEN — requires legal/tax review; no period is asserted |
| OQ-012 | Should deletion have an undo or cooling-off period? (Default proposal: none; explicit confirmation and paid-loss acknowledgement instead.) | OPEN |
| OQ-013 | Is the Apache-2.0 licence the owner approved for the hackathon repository (2026-11-01) confirmed for the Nimphy repository? | OPEN — requires explicit decision |
| OQ-014 | Confirm the carry-over candidates from the predecessor plan (AWS, Drizzle, row-level security, shadcn/ui; doc 01 R-3)? | OPEN — requires explicit decision |
| OQ-015 | Subscription plans, pricing, `Free` calculation quota, `Creator` vs `Publisher` feature/usage boundaries, AI limits, trial availability, and discounts (monthly/annual prices in INR/USD; exact quotas/policies) | **OPEN — Recommendations & decision register documented in `STEP-027` ([step-027-subscription-commercial-policy.md](../step-027-subscription-commercial-policy.md)); awaiting explicit owner approval** (`STEP-027`, `ADR-027`; do not invent prices or quotas) |
| OQ-016 | Subscription lifecycle policies: billing-period boundary timezone, renewal retry schedule, grace-period duration, cancellation timing (period-end vs immediate), upgrade/downgrade proration, refund policy, and account-deletion interaction? | **OPEN — Recommendations & decision register documented in `STEP-027` ([step-027-subscription-commercial-policy.md](../step-027-subscription-commercial-policy.md)); awaiting explicit owner approval** (`STEP-027`, `ADR-027`) |
| OQ-017 | Reconciliation and retirement of legacy `STEP-025` PayPal Orders v2 code and any historical `ADR-018` records under the subscription-only model (`ADR-028`, `STEP-038`)? | **OPEN — Policy recommendation documented in `STEP-027` ([step-027-subscription-commercial-policy.md](../step-027-subscription-commercial-policy.md)); awaiting explicit owner approval** (`STEP-027`, `STEP-038`) |
| OQ-018 | Provider onboarding & eligibility (`STEP-026` / `STEP-031` external gate): India UPI AutoPay PSP selection (Cashfree vs Razorpay, including annual UPI, retry-policy & QR confirmation) and International recurring evaluation (`ADR-029` `Accepted` 2026-12-29: Direct PSP first — Cashfree International #1, Razorpay International in parallel, Paddle Billing MoR fallback, PayPal Subscriptions optional future only with written approval, Lemon Squeezy disqualified) for India-based individual-operated business? | **OPEN — `STEP-026` research complete (`2026-12-22`, [step-026-provider-eligibility-report.md](../step-026-provider-eligibility-report.md)); `ADR-029` strategic direction `Accepted` (`2026-12-29`, [step-031-international-provider-disposition.md](../step-031-international-provider-disposition.md)); awaiting external owner KYC & written provider confirmations across all 9 `STEP-031` gates before production/international adapter authorization** (`STEP-026`, `STEP-031`, `ADR-027`, `ADR-029`) |

## 9. Prioritisation rationale

P0 is the minimal chain that produces a trustworthy, purchasable, verifiable dossier. Because validation is incomplete, billing automation (FR-015/016) is P0 for the hackathon slice but is flagged in doc 17 as deferrable behind a concierge phase if OQ-008 is decided that way.
