# ADR-030 Decision Brief: Universal Global Publishing Economics Rules Engine

**Document Status:** `Accepted` (Owner approved `2026-12-31`)\
**Decision Date:** 2026-12-31\
**Target ADR:** `ADR-030` (`Accepted` in [ADR Registry](architecture/18-architecture-decision-records.md))\
**Related Roadmap Step:** `STEP-044` (Global Publishing Rules & Platform Coverage — see [STEP-044 Blueprint](step-044-global-publishing-rules-blueprint.md))\
**Related Open Questions:** `OQ-005` (`Closed`), `OQ-006` (`Closed`) in [Product Scope & Requirements](architecture/02-product-scope-and-requirements.md)\
**Governing Principles:** [Architecture Principles](architecture/03-architecture-principles.md) (`P-01`–`P-10`), [Living Design Document](DESIGN.md) §43

> **Governance Notice:** `ADR-030`, `OQ-005`, and `OQ-006` were formally approved on `2026-12-31`, authorizing `STEP-044` Phase A (`@nimphy/domain`, `@nimphy/rules` v2, `@nimphy/calc-engine` `v0.3.0`). Historical `v1` calculation behavior (`v0.2.0`) remains preserved and unchanged.

---

## 1. Context and Problem

Nimphy's `CALCULATE` pillar (`UNDERWRITE` programme) provides deterministic, auditable unit-economics, scenario, break-even, and sensitivity modelling for publishing business cases. Under `STEP-003`–`STEP-008` and `STEP-013`, Nimphy established a pure BigInt rational calculation engine (`@nimphy/calc-engine` `v0.2.0`), a frozen v1 Rule Pack schema (`@nimphy/rules`), and immutable calculation/selection pinning (`ADR-023`, `ADR-024`, `ADR-026`).

However, the current v1 Rule Pack and calculation model were designed around a simplified single-retailer assumption:

- A flat `marketplace` string paired with one `BookFormat` (`ebook`, `paperback`, `hardcover`) and one of six `CurrencyCode` values (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`).
- A single-tier-lookup + linear-cost formula (`royaltyRate * listPrice - cost`).

If `STEP-044` is implemented by patching v1 around Amazon KDP US alone, **Amazon KDP will become the implicit architectural boundary** of Nimphy's calculation system. Real-world publishing economics span:

- **Direct ebook retailers:** Amazon KDP, Apple Books, Kobo Writing Life, Barnes & Noble Press, Google Play Books, Smashwords, and direct-to-consumer (D2C) storefronts.
- **Print-on-demand (POD) and publishing networks:** Amazon KDP Print, IngramSpark, Lulu, BookVault, Blurb, and BookBaby.
- **Distribution aggregators:** Draft2Digital (D2D), PublishDrive, and StreetLib.
- **Additional publishing models:** Audiobook distribution (ACX, Findaway Voices / INaudio), subscription reading and royalty pools (Kindle Unlimited / KDP Select, Kobo Plus, Everand), library lending (OverDrive/Libby, Hoopla, cloudLibrary, BorrowBox under OCOU and CPC models), and institutional/wholesale distribution.

_(Note: These platforms represent the **platform-discovery target universe** for architectural design, not claims of current or Wave 1 production support.)_

---

## 2. Existing Architecture Limitations (Verified Facts)

Direct inspection of `@nimphy/domain`, `@nimphy/rules`, `@nimphy/calc-engine`, and `@nimphy/persistence` confirms the following hard structural limitations:

| Layer                                                         | Current Implementation                                                                                                                                                                                                                                                                            | Verified Architectural Gaps                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`@nimphy/domain`** (`types.ts`, `currency.ts`)              | `BOOK_FORMATS = ['ebook', 'paperback', 'hardcover']`; `SUPPORTED_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY']`; `SUPPORTED_PAYMENT_CURRENCIES` adds `'INR'`; `MarketplaceKey = string`.                                                                                                | 1. Missing `'audiobook'` (and variant/binding metadata).<br>2. Missing global publishing currencies (`INR`, `BRL`, `MXN`, `NZD`, `ZAR`, `CHF`, `SEK`, `NOK`, `DKK`, `PLN`, `SGD`, `HKD`, etc.).<br>3. No `PlatformId`, `DistributionRoute`, `TerritoryCode`, `BusinessModel`, or `FxRateSnapshot` primitives.                                                                                                                                                                                                                                                                                                   |
| **`@nimphy/rules`** (`schema/types.ts`, `loader/selector.ts`) | `RulePack` binds `(marketplace, format, currency, effectiveFrom, effectiveTo)`. `content` has `royalty.tiers[]`, integer `printCost` (`baseCostMinor`, `costPerPageMinor`, `pageThreshold?`), integer `deliveryCost` (`costPerMbMinor`), and `limits`. `customParameters` is untyped and ignored. | 1. Integer `costPerPageMinor` cannot represent fractional-cent rates (e.g., `$0.012`/page).<br>2. Single `printCost` cannot represent piecewise brackets (e.g., 24–110pp flat vs 111–828pp linear) or ink/paper/trim variants.<br>3. Overlapping price tiers (e.g., KDP `$2.99–$12.99` 35% vs 70% author choice) always pick the first matching tier.<br>4. No territory, exclusivity, public-domain, wholesale discount, market-access-fee, aggregator commission, tax/VAT, or pool/library models.<br>5. `selectRulePack(marketplace, format, asOf)` ignores `currency`, `territory`, `route`, and `variant`. |
| **`@nimphy/calc-engine`** (`per-unit-calc.ts`, `v0.2.0`)      | Pure BigInt `Rational` math + `ADR-005` rounding. Hardcodes `grossRoyalty = listPrice * rate` and `netContribution = grossRoyalty - applicableCost`.                                                                                                                                              | 1. **KDP 70% eBook delivery bug:** Deducts `100%` of `deliveryCost` from `grossRoyalty` instead of `rate * deliveryCost` (`0.70 * (List - VAT - Delivery)`).<br>2. Cannot model VAT/GST pre-deduction (`List - VAT`).<br>3. Cannot model wholesale compensation (`List - WholesaleDiscount - PrintCost - MarketAccessFee`), net profit splits (Lulu), aggregator pass-through, or subscription/library pools.<br>4. No typed deduction waterfall, no FX snapshot support, and no distinction between documented values and pool estimates.                                                                      |
| **`@nimphy/persistence`** (`001`, `003`)                      | `rule_packs` table and `nimphy_publish_rule_pack` (`ADR-026`) enforce `format IN ('ebook','paperback','hardcover')` and `currency IN ('USD','EUR','GBP','CAD','AUD','JPY')`.                                                                                                                      | 1. SQL `CHECK` constraints block `'audiobook'` and additional currencies.<br>2. No `platform_registry`, `source_registry`, `distribution_routes`, `contractual_agreements`, or `coverage_status` tables.<br>3. `PgRulePackRepository` queries `(marketplace, format, currency, status, asOf)` without territory, route, or business model.                                                                                                                                                                                                                                                                      |

---

## 3. Considered Alternatives

### Alternative 1: Extend Rule Pack v1 Incrementally

Patch `RulePackContent` v1 in place with optional fields (e.g., `fractionalCostPerPageDecimal`, `deliveryDeductionFactor`, `wholesaleDiscountRate`) and conditional `if/else` branches inside `calculatePerUnitEconomics` `v0.2.0`.

- **Migration Complexity:** Low initially, but quickly creates an unmaintainable tangle of optional nullable fields and conflicting precedence rules.
- **Testability:** Poor; combinatorial explosion of optional flags weakens branch-coverage guarantees and risks silent regression of v1 behavior.
- **Security & Determinism:** Moderate risk of ambiguous fallback behavior when optional fields are omitted.
- **Long-Term Maintenance:** High cost; every new business model (wholesale, aggregator, library CPC, pool) forces another ad-hoc patch to a retail-centric schema.

### Alternative 2: Separate Hardcoded Platform Adapters in TypeScript

Keep `@nimphy/rules` minimal (metadata + effective dates) and implement dedicated TypeScript functions per platform (`calculateKdpEbook`, `calculateIngramSparkPrint`, `calculateD2DEbook`, etc.).

- **Migration Complexity:** Medium; requires code releases for every new platform or formula tweak.
- **Testability:** High per-adapter, but difficult to cross-verify or govern uniformly without duplicating validation and tracing logic.
- **Security & Determinism:** Deterministic in TypeScript, but blurs the `P-01`/`ADR-006` boundary where business rules live in versioned, content-hashed `rule_packs` rather than application deployments.
- **Long-Term Maintenance:** High cost; adding a new marketplace, territory, or contractual override requires code changes, deployments, and engine version bumps instead of data-driven Rule Pack publication.

### Alternative 3: Versioned Universal Rule Pack v2 (Typed Discriminated-Union Formula DSL) with Backward-Compatible v1 Support _(Recommended)_

Introduce `schemaVersion: 2` in `@nimphy/rules` using **strongly typed discriminated unions** for declarative formula families (`RoyaltyFormulaSpec`, `PrintCostFormulaSpec`, `EligibilityPredicate`, `TaxAndDeductionPolicy`, `DistributionRouteSpec`), evaluated by a bounded, pure BigInt `Rational` engine (`@nimphy/calc-engine` `v0.3.0`), while **preserving `v1` and `v0.2.0` semantics intact** for legacy fixtures and historical replay.

- **Migration Complexity:** Moderate, cleanly staged across four internal phases (A–D) in `STEP-044` with zero impact on existing v1 tests or historical `calculation_runs`.
- **Testability:** High; every formula family is a pure function with exhaustive `switch (spec.kind)` type checking, enabling 100% branch and StrykerJS mutation coverage.
- **Security & Determinism:** Maximum; zero `eval()`, zero expression strings, zero arbitrary JS execution. Bounded AST/bracket/hop/operation limits prevent DoS. Content hashes (RFC 8785 JCS) remain canonical.
- **Long-Term Maintenance:** Low; new platforms using existing formula families (e.g., Apple Books, Kobo, Google Play, BookVault) are onboarded via verified `v2` Rule Pack JSON + `ADR-026` publication without changing `@nimphy/calc-engine` code.

**Recommendation:** **Alternative 3** — it upholds `P-01` (deterministic core), `P-03` (traceability), `P-04` (immutability), and `P-10` (reversibility) while eliminating KDP-specific coupling.

---

## 4. Proposed Decision

If approved by the owner, `ADR-030` establishes the following eight architectural pillars:

### A. Extensible Coverage Identity (Platform-Independent Core)

Nimphy's calculation architecture models publishing economics around an **extensible coverage identity** rather than a flat `(marketplace, format)` pair or a rigid fixed-string composite key:

- **Core Dimensions:** `platformId`, `routeId`, `territory`, `format`, `currency`, `variantKey`, `businessModel`, and `contractualEligibility` (`public_standard` | `requires_exclusivity` | `requires_contractual_agreement`).
- **Extensibility:** Stored as indexed structured columns + an extensible `eligibilityPredicate` / `dimensions` payload so future platforms and attributes (e.g., print-run tier, subscription tier, library license term) can be onboarded without breaking schema keys.
- **Wave 1 Candidates:** Amazon KDP, IngramSpark, Draft2Digital, Apple Books, and Kobo Writing Life, onboarded gradually per `(platform, route, territory, format, currency, variant)` configuration.

### B. Typed Distribution Financial Waterfall & Accounting Invariants

Every `v2` calculation executes an **explicit, ordered deduction waterfall** in exact BigInt `Rational` arithmetic, separating distinct economic quantities rather than collapsing all models into a single list-price equation:

- **Separated Economic Quantities:**
  - `grossRetailListPrice`: Consumer-facing list price in `publishingCurrency`.
  - `taxExcludedListPrice`: List price after statutory VAT/GST pre-deduction (when `vatHandling === 'inclusive_deducted_before_royalty'`).
  - `retailerReceipts`: Amount retained or received at the retail storefront level.
  - `wholesaleReceipts`: Gross wholesale proceeds (e.g., `taxExcludedListPrice - wholesaleDiscount`) before distributor fees and production costs.
  - `productionOrDeliveryCosts`: Print manufacturing (`printCost`) or digital `deliveryCost` (with explicit `deliveryDeductionFactorDecimal`).
  - `netPublisherProceeds`: Final net proceeds payable to the publisher/author in `calculationCurrency` (`documented` or `estimated`).

**Ordered Waterfall Stages:**

1. **Stage 1 — Gross Retail List Price:** Input `listPriceMinor` in `publishingCurrency`.
2. **Stage 2 — Statutory Tax Pre-Deduction (Tax Subsystem):** Subtract verified VAT/GST when `vatHandling === 'inclusive_deducted_before_royalty'` to produce `taxExcludedListPrice`.
3. **Stage 3 — Downstream Retailer / Channel Deduction:** Applied only when `feeBasis === 'of_downstream_net'` or a `net_profit_split` channel fee applies, producing `retailerReceipts` / `downstreamNet`.
4. **Stage 4 — Wholesale Trade Discount:** e.g., IngramSpark 40%–55% wholesale discount (`of_tax_excluded_list`), producing `wholesaleReceipts`.
5. **Stage 5 — Distributor / Market Access Fees:** e.g., IngramSpark `1.875%` Market Access Fee (`of_tax_excluded_list` or `of_wholesale_receipts`, per contract/rule).
6. **Stage 6 — Manufacturing / Delivery Costs:** POD `printCost` or digital `deliveryCost` with explicit `deliveryDeductionFactorDecimal` (e.g., KDP 70% applies `rate * (taxExcludedList - delivery)` while KDP Print applies `rate * taxExcludedList - printCost`).
7. **Stage 7 — Aggregator Commission / Author Share:** `aggregator_pass_through` with explicit `feeBasis` (`of_retail_list` vs `of_downstream_net`).
8. **Stage 8 — Documented Other Deductions & Explicit FX Conversion:** Evidence-gated `returnsReserveRateDecimal` / `withholdingTaxRateDecimal` (tax/reserve subsystem), plus an explicit **FX conversion entry** (`FxConversionStep`) if `publishingCurrency !== calculationCurrency`.
9. **Stage 9 — Net Publisher Proceeds:** Final per-unit proceeds (`documented` or `estimated`) in `calculationCurrency`, rounded per `ADR-005` with residual recorded.

**Stage-by-Stage Accounting Invariants:**

- **Explicit Basis & Precedence:** Every deduction declares its exact `calculationBasis`, `precedence`, `applicability`, `currency`, and `rounding` (`ADR-005` `mode` and `point`), ensuring percentages apply only to their declared stage base.
- **Currency Validation Before Arithmetic:** Every stage enforces `Money.assertSameCurrency` before arithmetic; mismatched currencies fail closed (`CalcCurrencyMismatchError`).
- **Explicit FX Conversion & Rounding Residuals:** Cross-currency transitions require an explicit FX conversion entry (`FxConversionStep`) pinned to an immutable `FxRateSnapshot` (recording exact `rateDecimal`, `source`, `effectiveTimestamp`, source/target `minorUnitExponent`, `roundingMode`, and exact/rounded conversion result). Intermediate rational math stays exact within a same-currency stage; rounding occurs only at declared boundaries with the exact `roundingResidual = exactRational - roundedMinorUnits` recorded in `formulaEvaluationTrace`. Deductions are non-negative magnitudes subtracted from stage input (`stageInput - stageDeductions - fxAdjustment - roundingResidual === stageOutput`), and FX conversion obeys `sourceAmount * fxRate === targetExactAmount` (`targetExactAmount - roundingResidual === targetRoundedAmount` when rounded at FX boundary). Stage conservation is verified per stage and per FX conversion rather than requiring one universal `sum(deductions) + net === listPrice` equation across different currencies or bases.
- **One Selected Route & Exactly-Once Deductions:** Each modeled sale selects **exactly one** `DistributionRoute` (cycles rejected, max `4` hops), and each deduction category applies **at most once** per sale (no double-counting across direct and aggregator routes; `of_retail_list` aggregators forbid a second downstream retailer cut).

### C. Contractual Precedence vs. CaseRevision Scenario Inputs

Commercial authority and user scenario inputs are strictly separated. **No user assumption may silently supersede a binding agreement.**

**Commercial Rule Precedence (Binding Authority):**

1. **Transaction-Specific Executed Contractual Amendments (`ContractualAmendment`):** Highest binding precedence when `verificationStatus === 'verified'`, active at `selectedAsOf`, and matching its explicit `agreementId` (an amendment **must** identify the exact `ContractualAgreement` it amends, carry its own effective period and configuration scope, and can **never** act as a globally applicable override).
2. **Publisher / Account-Level Verified Contractual Agreements (`ContractualAgreement`):** Binding negotiated terms matching `(userId/publisherAccountId, platformId, coverage dimensions, selectedAsOf)` with `verificationStatus === 'verified'`.
3. **Platform-Published Public Rules (`RulePack`):** Default baseline when no verified amendment or agreement applies.

**Deterministic Conflict Handling:** If multiple verified `ContractualAgreement` records overlap for the same `(userId, scope, selectedAsOf)`, or multiple verified `ContractualAmendment` records overlap for the same `(agreementId, scope, selectedAsOf)`, evaluation **fails closed** with an explicit conflict error (`CalcContractConflictError`).

**`CaseRevision` Scenario Inputs (Non-Binding Modeling Layer):**

- `CaseRevision` inputs may only supply **scenario parameters** (list price, page count, KENP estimate, wholesale discount tier selection) or **user-supplied cost quotes** into explicitly permitted open slots (e.g., `quote_required`). They cannot silently override binding commercial rates in an active `ContractualAmendment`, `ContractualAgreement`, or `RulePack`.

| Category                                                                      | Ownership & Scope                                 | Verification Status                                                                          | Effective Dates & Versioning                                                           | Immutable Historical Snapshot                                    |
| ----------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| **User Assumptions** (`CaseRevision`, `assumption`)                           | Case owner (`userId`); single `CaseRevision`      | Unverified scenario estimate                                                                 | Bound to `CaseRevision` (`trg_case_revisions_immutability`)                            | `canonicalInputSnapshot` + `requestParamsHash`                   |
| **User-Supplied Cost Quotes** (`CaseRevision`, `user_input`)                  | Case owner (`userId`); single `CaseRevision`      | User-attested (`quote_required` slot only)                                                   | Bound to `CaseRevision`                                                                | `canonicalInputSnapshot` + `requestParamsHash`                   |
| **Negotiated Publisher Agreements** (`ContractualAgreement`, `official_fact`) | `userId` / `publisherAccountId` (`P-06` isolated) | `pending_verification` \| `verified` \| `expired` \| `revoked` (must be `verified` to apply) | `effectiveFrom` / nullable `effectiveTo`; `agreementVersion` + `supersedesAgreementId` | `(agreementId, agreementVersion, contentHash)` in manifest       |
| **Verified Contractual Amendments** (`ContractualAmendment`, `official_fact`) | `userId` / `publisherAccountId` (`P-06` isolated) | Must be `verified` with executed evidence ref                                                | `effectiveFrom` / nullable `effectiveTo`; `amendmentVersion` + `supersedesAmendmentId` | `(amendmentId, amendmentVersion, contentHash)` in manifest       |
| **Platform-Published Public Rules** (`RulePack`, `official_fact`)             | Platform-owned (shared read, `ADR-026` write)     | `production_supported` + `source_id` verified                                                | `effectiveFrom` / nullable `effectiveTo`; SemVer + `supersedesPackId`                  | `(rulePackId, rulePackVersion, rulePackContentHash)` in manifest |

### D. Currency, Minor-Unit Precision & Provider Capabilities

1. **Canonical ISO 4217 Minor-Unit Precision:** Every currency carries validated ISO 4217 metadata (`code`, `minorUnitExponent` — `0` for `JPY`, `2` for `USD`/`EUR`/`INR`/etc., `3` where applicable — never hardcoding `100`). Scaling and `ADR-005` rounding targets derive strictly from `minorUnitExponent`.
2. **Three Separated Currency Roles:**
   - **`PublishingCurrencyCode`:** Marketplace/list-price currencies (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`, `INR`, `BRL`, `MXN`, `NZD`, `ZAR`, `CHF`, `SEK`, `NOK`, `DKK`, `PLN`, `SGD`, `HKD`, etc.).
   - **`CalculationCurrencyCode`:** Reporting/calculation currency of a `CaseRevision` and `CalculationRun`.
   - **`PaymentCurrencyCode`:** Retained separately for Nimphy's own subscription billing. Payment currency support depends on **versioned provider capabilities** (`ProviderCapabilitySpec` / `providerCapabilityVersion`), including **merchant/account context** and **effective-date context** (`effectiveFrom` / `effectiveTo`)—never a static global list. Global publishing support never depends on payment-provider capability.
3. **Explicit Conversion & No Incompatible Arithmetic:** Implicit currency conversion and arithmetic between incompatible `Money` values are forbidden (`Money.assertSameCurrency` fails closed with `CalcCurrencyMismatchError`). Cross-currency conversion requires an explicit `FxConversionStep` using an immutable `FxRateSnapshot` (`baseCurrency`, `quoteCurrency`, `rateDecimal`, `source`, `provenance`, `retrievedAt`, `effectiveFrom`, `effectiveTo`), computing in exact BigInt `Rational` math before `ADR-005` rounding to the target `minorUnitExponent`.
4. **Branded Currency Type Evaluation:** Creating separate `Money<Publishing>` vs `Money<Calculation>` vs `Money<Payment>` classes was evaluated and **rejected as unnecessary complexity**. A single `Money` value object backed by validated `Iso4217CurrencyCode` metadata, paired with distinct semantic domain fields and runtime boundary assertions, provides full safety without duplicate arithmetic wrappers.

### E. Bounded Formula Evaluation & Security

- **Zero Arbitrary Code Execution:** Never `eval()`, `new Function()`, dynamic regexes, or expression-string parsing from Rule Pack JSON. Only typed discriminated-union ASTs are permitted.
- **Pre-Evaluation Validation & Cycle Detection:** `@nimphy/rules` (and defensive entry checks in `@nimphy/calc-engine`) validate schemas, bracket disjointness, DAG acyclicity (route hops and dependency references), and resource bounds **before** any evaluation executes.
- **Initial Candidate Resource & Complexity Budgets (Fail-Closed):**
  - Max formula tree depth: `4` levels; max AST nodes per Rule Pack: `64`.
  - Max distribution-route hops: `4` (DAG); max piecewise brackets / royalty tiers: `16` each.
  - Max decimal string length: `50` characters (`/^-?\d+(\.\d+)?$/`).
  - **Intermediate Rational & Normalization Limits:** Numerator and denominator bit lengths are checked **after every intermediate operation** (`<= 256` bits reduced; `<= 512` bits unreduced pre-normalization, failing closed with `CalcOverflowError`).
  - **Deterministic Operation & Fan-Out Budgets:** Max `256` rational ops per unit evaluation, max `16,384` total rational ops per calculation request, max `32` scenarios and `16` routes per request (`CalcBudgetExceededError` on breach). Every `Rational` arithmetic, comparison, decimal-parse, rounding, or FX-conversion operation counts as `1` op toward the budget. Nimphy **never** relies exclusively on wall-clock timeouts (`P-01` determinism).
- **Threshold Validation Before Final Acceptance:** All initial candidate thresholds will be empirically benchmarked in Phase C against real Wave 1 and Wave 2+ platform workloads (multi-bracket print tables, multi-hop routes, FX conversions, sensitivity grids) to verify `2x–4x` headroom above legitimate workloads before locking final bounds.

### F. Historical Reproducibility & Execution Manifest

Every `CalculationRun` persists an immutable **Calculation Execution Manifest** (`CalculationExecutionManifest`) containing:

- `engineVersion` (`0.2.0` for `v1`, `0.3.0` for `v2`) and `formulaEvaluatorVersion` (`v1-legacy` | `v2-rational-1.0`).
- `rulePackSchemaVersion` (`1` | `2`), `rulePackId`, `rulePackVersion`, and `rulePackContentHash` (`sha256:...` RFC 8785 JCS).
- `canonicalInputSnapshot` and `requestParamsHash` (`sha256:...`).
- `fxSnapshot` (nullable immutable `FxRateSnapshot` + hash, when FX is used).
- `contractualAgreementSnapshot` and `contractualAmendmentSnapshot` (nullable immutable IDs, versions, content hashes, and effective terms, when applicable).
- `formulaEvaluationTrace` (ordered waterfall steps, exact rational intermediates, FX entries, and `ADR-005` rounding operations + residuals).

**Strict Replay Guarantee:** `v1` calculations remain 100% replayable under `@nimphy/calc-engine` `v0.2.0`. No new evaluator (`v0.3.0+`) may silently reinterpret historical `v1` or earlier `v2` runs; replay dispatches strictly by `(rulePackSchemaVersion, engineVersion, formulaEvaluatorVersion)`.

### G. Data & Source Governance

- **Authoritative Sources:** First-party platform documentation (`official_help_doc`, `official_rate_card`), official partner APIs (`partner_api` with snapshot timestamp), and verified `contractual_agreement` / `contractual_amendment` records.
- **Third-Party Dataset Policy:** Community/third-party JSON compilations remain **reference/cross-check inputs only** with verified `license_type` audits—never treated as official platform sources.
- **Freshness, Effective-Date Evaluation & Coverage Demotion:** Quarterly scheduled review (90-day staleness threshold) and **14-calendar-day** event-triggered review SLA on announced platform rate changes are proposed governance targets. Material rule changes must be evaluated against their **announced effective dates**. If existing published rules are no longer demonstrably valid (e.g., an announced effective date passes without a verified replacement or source verification fails), affected coverage **must transition to `pending_verification` or `unsupported_awaiting_evidence`** before incorrect results can be published.
- **Immutable Lineage & Historical Applicability:** Corrections publish a new SemVer `rule_pack` linked via `supersedes_pack_id` / `superseded_by_source_id` (`ADR-026`); published rows are never mutated in place. **A newer SemVer version alone never invalidates historical `RulePack` applicability** within its `[effectiveFrom, effectiveTo]` window or `ADR-024`-pinned `CalculationRun`s.

### H. Tax & Estimation Boundaries

- **Tax Subsystem Isolation:** Tax/VAT/withholding calculations remain a separately governed subsystem (`OQ-009` alignment). Nimphy never invents statutory tax rates; tax deductions require verified territory evidence or explicit `user_input`.
- **Documented vs. Estimated Separation:** Every financial output and trace step is tagged `valueKind: 'documented' | 'estimated'` with explicit `provenance`.
- **Pool & Lending Estimates:** Subscription-pool and variable lending earnings (Kindle Unlimited KENP, Kobo Plus, Everand, ACX Member Value, variable library pools) **must be explicitly marked `estimated` (`provenance: 'estimate'`)** with prominent disclaimers unless actual verified royalty statements (`official_fact`) are supplied.

---

## 5. Consequences and Risks

| Risk Category                            | Description                                                                                                                                         | Mitigation                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Circular / Package Boundary Risks**    | Coupling `@nimphy/calc-engine` or `@nimphy/rules` to `@nimphy/persistence` or `@nimphy/payments`.                                                   | Strict `P-01`/doc 03 boundary enforcement (`pnpm boundaries:check`); `@nimphy/rules` and `@nimphy/calc-engine` depend **only** on `@nimphy/domain`.                                                                                                                                                      |
| **Cross-Platform Double-Counting**       | Applying both downstream retailer margin and aggregator commission to list price.                                                                   | Explicit `feeBasis` (`of_retail_list` vs `of_downstream_net`), single selected route per sale, and stage-by-stage conservation invariants.                                                                                                                                                               |
| **Contractual & Tenant Data Leakage**    | Private publisher agreements/amendments leaking into shared `rule_packs` or across user accounts, or user assumptions overriding binding contracts. | Separate `contractual_agreements` & `contractual_amendments` tables with strict `userId` scoping (`P-06`), binding precedence above `CaseRevision` inputs, and immutable manifest snapshots.                                                                                                             |
| **Tax & Pool Estimate Misuse**           | Presenting estimated KENP/pool rates or guessed VAT rates as guaranteed contractual facts.                                                          | Tax isolated as evidence-gated subsystem; pool/lending outputs tagged `valueKind: 'estimated'` + `provenance: 'estimate'`.                                                                                                                                                                               |
| **Data Licensing & ToS (`RISK-027`)**    | Scraping gated retailer portals or treating third-party JSON compilations as official sources.                                                      | Operator-curated first-party verification only; third-party datasets restricted to reference cross-checks with explicit license audit.                                                                                                                                                                   |
| **Formula Complexity & DoS**             | Deeply nested brackets, huge decimal strings, bit-growth explosions, or cyclic routes exhausting CPU/memory.                                        | Pre-evaluation validation + DAG cycle detection, depth `<= 4`, nodes `<= 64`, hops `<= 4`, brackets `<= 16`, decimal len `<= 50`, per-op BigInt `<= 256`/`512` bits, deterministic op/scenario/route budgets (`<= 256`/unit, `<= 16,384`/req), fail-closed; validated against real workloads in Phase C. |
| **Schema Evolution, Migration & Replay** | Changing `v2` semantics, breaking `ADR-026` ACLs, or conflating Rule Pack retirement with SQL rollback.                                             | Immutable `CalculationExecutionManifest`, versioned evaluator dispatch, forward-only Migration `010` preserving `v1` data/behavior/`ADR-024`/`ADR-026`, tested on populated PG `16.16` & `18.6`.                                                                                                         |

---

## 6. Owner Approval & Execution Status

`ADR-030`, `OQ-005`, and `OQ-006` were **approved on `2026-12-31`**:

1. `ADR-030` is **Accepted** in [18-architecture-decision-records.md](architecture/18-architecture-decision-records.md).
2. `OQ-005` and `OQ-006` are **Closed** in [02-product-scope-and-requirements.md](architecture/02-product-scope-and-requirements.md).
3. `STEP-044` Phase A is **Authorized** (`@nimphy/domain`, `@nimphy/rules` v2, `@nimphy/calc-engine` `v0.3.0`), while preserving `v1` (`v0.2.0`) historical behavior and keeping `STEP-043` and `STEP-067` production release gates intact.
