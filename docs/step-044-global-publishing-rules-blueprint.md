# STEP-044 Implementation Blueprint: Global Publishing Rules & Platform Coverage

**Document Status:** `Approved — Phase A Authorized` (`2026-12-31`)\
**Decision Date:** 2026-12-31\
**Governing ADR:** [ADR-030 Decision Brief](adr-030-decision-brief.md) (`Accepted` in [ADR Registry](architecture/18-architecture-decision-records.md))\
**Roadmap Position:** `STEP-044` (`Dependencies: 013, 018, OQ-005 [Closed], OQ-006 [Closed], ADR-030 [Accepted]` → gates `STEP-043` and `STEP-067`; see [Implementation Roadmap](architecture/17-implementation-roadmap.md) and [Living Design Document](DESIGN.md) §43)\
**Open Questions:** `OQ-005` (`Closed`), `OQ-006` (`Closed`)

> **Governance & Roadmap Preservation Notice:**
>
> 1. This blueprint preserves the approved `2026-12-30` `STEP-043`/`STEP-044` dependency correction (`013, 018, OQ-005, OQ-006` → `STEP-044` → `STEP-043`).
> 2. `STEP-001` through `STEP-067` numbering is untouched. Phases **A–D** are internal delivery phases within `STEP-044`, **not** new formal `STEP-XXX` IDs.
> 3. `STEP-043`, `STEP-067`, and [Definition of Done](architecture/22-definition-of-done.md) §14 remain intact and unweakened.
> 4. `STEP-044` Phase A is **authorized (`2026-12-31`)**; Phases B–D remain gated on prior phase completion.

---

## 1. Internal Delivery Phases (A–D) Objectives

| Phase       | Title                                      | Core Objective                                                                                                                                                                                                         | Hard Entry Gate                                 |
| ----------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Phase A** | Universal Rule Schema & Calculation Engine | Extend `@nimphy/domain`, `@nimphy/rules` (`v2` discriminated unions + bounds), and `@nimphy/calc-engine` (`v0.3.0` typed waterfall, FX snapshots, bounded BigInt `Rational` evaluator) while preserving `v1`.          | Owner approval of `ADR-030`, `OQ-005`, `OQ-006` |
| **Phase B** | Global Platform & Source Registry          | Add PG `16.16`/`18.6`-compatible forward-only Migration `010` (`platform_registry`, `source_registry`, `distribution_routes`, `contractual_agreements`, `rule_packs` metadata, `ADR-026` publisher update).            | Phase A green                                   |
| **Phase C** | Platform Coverage & Verification           | Reconcile Wave 1 candidates (KDP, IngramSpark, D2D, Apple Books, Kobo) against first-party sources, author `v2` packs, and pass all 10 verification suites (including waterfall reconciliation & replay).              | Phase B green                                   |
| **Phase D** | Production Governance & Publication        | Enable `TEST_*` production quarantine, 90-day/14-day freshness monitoring, supersession workflows, `ADR-026` publication, and coverage/provenance/estimate surfacing in `apps/web`, `@nimphy/ai`, `@nimphy/documents`. | Phase C green + `STEP-018`                      |

---

## 2. Package & Application Boundaries

Dependency arrows continue pointing strictly inward toward `@nimphy/domain` (`pnpm boundaries:check`):

- **`@nimphy/domain`:** Pure types, branded IDs (`PlatformId`, `RouteId`, `SourceId`, `AgreementId`, `AmendmentId`, `TerritoryCode`), `BOOK_FORMATS` (`+ 'audiobook'`), `PUBLISHING_CURRENCIES` separated from `SUPPORTED_PAYMENT_CURRENCIES` (with payment currency support governed by versioned `ProviderCapabilitySpec`, account context, and effective dates), ISO 4217 `minorUnitExponent` (`0`, `2`, `3`, etc.), `FxRateSnapshot`, `BusinessModel`, `CoverageStatus`. Zero dependencies.
- **`@nimphy/rules`:** `RulePackContentV2` discriminated unions, `v1`/`v2` schema validators with pre-evaluation structural/DAG/resource-bound validation, `selectRulePackV2` (matching extensible coverage dimensions + `asOf`), `computeRulePackContentHash` (RFC 8785 JCS), `TEST_*` quarantine guard. Depends **only** on `@nimphy/domain`.
- **`@nimphy/calc-engine`:** `v0.3.0` pure evaluator dispatching on `RoyaltyFormulaSpec.kind` and `PrintCostFormulaSpec.kind` using bounded `Rational` BigInt arithmetic, stage-validated deduction waterfall, explicit `FxRateSnapshot` entries, `CalculationExecutionManifest` generation, and `v0.2.0` legacy path for `v1` packs. Zero I/O, zero network, zero AI. Depends **only** on `@nimphy/domain`.
- **`@nimphy/persistence`:** Forward-only Migration `010`, `PgPlatformRegistryRepository`, `PgSourceRegistryRepository`, `PgContractualAgreementRepository`, `PgContractualAmendmentRepository` (strict `userId` scoping per `P-06`), updated `PgRulePackRepository`, and `ADR-026` `finalize-rule-publisher.ts` support. Depends **only** on `@nimphy/domain`.
- **`@nimphy/ai` & `@nimphy/documents`:** Surface `platformId`, `routeId`, `territory`, `coverageStatus`, `sourceRef`, `sourceRetrievedAt`, `valueKind` (`documented` vs `estimated`), and `isEstimatePoolRate` warnings verbatim without performing arithmetic.
- **`apps/web`:** Thin API handlers (`EP-014` metadata, coverage-status filtering, contractual agreement CRUD scoped to authenticated `userId`, fail-closed rejection of unsupported combinations) and UI provenance/estimate badges, freshness warnings, and `CaseRevision` override inputs.

---

## 3. Proposed Files and Modules

### `@nimphy/domain`

- `packages/domain/src/publishing/platform.ts` — `PlatformId`, `ProviderRole`, `BusinessModel`, `CoverageStatus`, `TerritoryCode`, `ContractualEligibility`.
- `packages/domain/src/publishing/route.ts` — `DistributionRoute`, `FeeBasis`, `CalculationBasis`, `FormatVariant`, `CoverageDimensions`.
- `packages/domain/src/publishing/contract.ts` — `ContractualAgreement`, `ContractualAmendment`, `AgreementId`, `AmendmentId`, `VerificationStatus`, `CalculationExecutionManifest`.
- `packages/domain/src/money/currency.ts` — Additive `PUBLISHING_CURRENCIES` (`INR`, `BRL`, `MXN`, `NZD`, `ZAR`, `CHF`, `SEK`, `NOK`, `DKK`, `PLN`, `SGD`, `HKD`, etc., supporting `0`, `2`, `3` ISO 4217 minor-unit exponents), `ProviderCapabilitySpec` (versioned payment support by provider, account, and effective dates), and `FxRateSnapshot` while preserving `CurrencyCode`, `Money`, and `PaymentCurrencyCode` (single `Money` class; no separate currency-role brands).

### `@nimphy/rules`

- `packages/rules/src/schema/v2-types.ts` — `RulePackV2`, `RoyaltyFormulaSpec`, `PrintCostFormulaSpec`, `DeductionStepSpec`, `EligibilityPredicate`, `TaxAndDeductionPolicy`.
- `packages/rules/src/schema/v2-validator.ts` — Structural, cycle-rejection, and bounded-resource validation (depth `<= 4`, AST nodes `<= 64`, hops `<= 4`, brackets/tiers `<= 16`, decimal len `<= 50`, zero arbitrary code/expression strings).
- `packages/rules/src/loader/v2-selector.ts` — Multi-dimensional `selectRulePackV2(...)` with effective-date inclusivity and SemVer tie-breaking.
- `packages/rules/src/registry/types.ts` — `PlatformRegistryEntry`, `SourceRegistryEntry`, `DistributionRouteEntry`.

### `@nimphy/calc-engine`

- `packages/calc-engine/src/v2/waterfall-evaluator.ts` — Ordered typed deduction waterfall separating `grossRetailListPrice`, `taxExcludedListPrice`, `retailerReceipts`, `wholesaleReceipts`, `productionOrDeliveryCosts`, and `netPublisherProceeds`; enforces stage-by-stage `calculationBasis`, `precedence`, `Money.assertSameCurrency`, explicit FX entries, `ADR-005` rounding + residual tracking, and `valueKind` (`documented` vs `estimated`).
- `packages/calc-engine/src/v2/route-calculator.ts` — Single-route-per-sale `DistributionRoute` evaluator enforcing DAG cycle rejection, exactly-once deduction semantics, anti-double-counting `feeBasis`, per-stage conservation, per-op BigInt `256`/`512`-bit guards, and deterministic op/scenario/route budgets.
- `packages/calc-engine/src/v2/fx-converter.ts` — Explicit `FxRateSnapshot` conversion (never silent; fails closed on missing snapshot when `publishingCurrency !== calculationCurrency`).
- `packages/calc-engine/src/v2/tax-subsystem.ts` — Evidence-gated VAT-exclusive/inclusive pre-deduction and optional illustrative withholding/returns hooks.
- `packages/calc-engine/src/per-unit/per-unit-calc.ts` — Versioned dispatcher preserving `v0.2.0` behavior for `v1` packs and delegating `v2` packs to `v2/route-calculator.ts`.

### `@nimphy/persistence`

- `packages/persistence/migrations/010_global_publishing_rules.sql` — Forward-only schema migration (see §4).
- `packages/persistence/src/rules/pg-platform-registry-repository.ts`
- `packages/persistence/src/rules/pg-source-registry-repository.ts`
- `packages/persistence/src/rules/pg-contractual-agreement-repository.ts`
- `packages/persistence/src/rules/pg-contractual-amendment-repository.ts`
- `packages/persistence/src/rules/pg-rule-pack-repository.ts` (extended selection queries).

---

## 4. Database Migration & Compatibility Strategy (`010_global_publishing_rules.sql`)

### 4.1 Compatibility Review (001–009, ADR-024, ADR-026, PG 16.16 & 18.6)

- **Existing Migrations `001`–`009`:** `001` and `003` govern `rule_packs`, `calculation_runs`, `revision_rule_pack_selections`, and `nimphy_publish_rule_pack`. Migrations `002` and `004`–`009` govern idempotency keys, AI memos, dossiers, and payments/subscriptions with zero table/column collisions.
- **Populated Historical Tables (`ADR-024`):** Unlike `003` (which aborted on non-empty `rule_packs`/`calculation_runs`), Migration `010` **must run safely on populated databases** without mutating existing `v1` `rule_packs`, `calculation_runs`, or `revision_rule_pack_selections`. All new `rule_packs` columns carry safe `v1`-compatible `DEFAULT`s (`schema_version = 1`, `territory = 'GLOBAL'`, `business_model = 'retail_sale'`, `variant_key = 'default'`, `coverage_status = 'production_supported'`).
- **`ADR-026` & `finalize-rule-publisher.ts`:** Currently, `003` defines `public.nimphy_publish_rule_pack` with 13 parameters and `finalize-rule-publisher.ts` asserts **exactly 1** `nimphy_publish_rule_pack` function with that exact signature. To avoid breaking `v1` publishing or `finalize-rule-publisher.ts` invariants, Migration `010` will introduce `public.nimphy_publish_rule_pack_v2(...)` (with `REVOKE ALL FROM PUBLIC` in the same transaction) and Phase B will update `finalize-rule-publisher.ts` to transfer ownership and verify `ADR-026` ACLs for both `nimphy_publish_rule_pack` (`v1`) and `nimphy_publish_rule_pack_v2` (`v2`).
- **PostgreSQL `16.16` & `18.6` Compatibility:** Use standard PostgreSQL 16+ DDL (`gen_random_uuid()`, `jsonb`, `CHECK` constraints, `SECURITY DEFINER SET search_path = public, pg_temp`), avoiding PG-17/18-only features.

### 4.2 Forward-Only Schema Changes (`010_global_publishing_rules.sql`)

1. **Create `platform_registry`:** `platform_id text PK`, `display_name text`, `owner_entity text`, `provider_roles text[]`, `supported_formats text[]`, `supported_territories text[]`, `supported_currencies char(3)[]`, `status text`.
2. **Create `source_registry`:** `source_id uuid PK`, `platform_id text FK`, `first_party_url text`, `source_type text`, `license_type text`, `retrieved_at date`, `last_verified_at date`, `next_review_due_at date`, `effective_from date`, `effective_to date`, `superseded_by_source_id uuid FK`, `verification_notes text`.
3. **Create `distribution_routes`:** `route_id text PK`, `origin_platform_id text FK`, `downstream_platform_id text FK`, `hop_count int CHECK (hop_count BETWEEN 1 AND 4)`, `business_model text`, `fee_basis text CHECK (IN ('of_retail_list','of_downstream_net'))`, `coverage_status text CHECK (IN ('discovered','source_verified','model_validated','production_supported','pending_verification','unsupported_awaiting_evidence'))`.
4. **Create `contractual_agreements` & `contractual_amendments`:**
   - `contractual_agreements`: `id uuid PK`, `user_id uuid NOT NULL REFERENCES users(id)`, `platform_id text NOT NULL REFERENCES platform_registry(platform_id)`, `agreement_key text NOT NULL`, `agreement_version int NOT NULL`, `supersedes_agreement_id uuid REFERENCES contractual_agreements(id)`, `verification_status text NOT NULL CHECK (IN ('pending_verification','verified','expired','revoked'))`, `effective_from date NOT NULL`, `effective_to date`, `terms jsonb NOT NULL`, `content_hash text NOT NULL`, `source_ref text NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()` + immutability trigger once referenced by a `calculation_run`.
   - `contractual_amendments`: `id uuid PK`, `user_id uuid NOT NULL REFERENCES users(id)`, `agreement_id uuid NOT NULL REFERENCES contractual_agreements(id)`, `platform_id text NOT NULL REFERENCES platform_registry(platform_id)`, `amendment_key text NOT NULL`, `amendment_version int NOT NULL`, `supersedes_amendment_id uuid REFERENCES contractual_amendments(id)`, `verification_status text NOT NULL CHECK (IN ('pending_verification','verified','expired','revoked'))`, `effective_from date NOT NULL`, `effective_to date`, `coverage_scope jsonb NOT NULL`, `terms jsonb NOT NULL`, `content_hash text NOT NULL`, `executed_evidence_ref text NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()` + immutability trigger once referenced by a `calculation_run`.
5. **Extend `rule_packs` & `calculation_runs`:**
   - On `rule_packs`: widen `format` `CHECK` to include `'audiobook'` and `currency` `CHECK` to `char(3) ~ '^[A-Z]{3}$'`; add `schema_version int NOT NULL DEFAULT 1`, `platform_id text`, `route_id text`, `territory text NOT NULL DEFAULT 'GLOBAL'`, `business_model text NOT NULL DEFAULT 'retail_sale'`, `variant_key text NOT NULL DEFAULT 'default'`, `eligibility_mode text NOT NULL DEFAULT 'public_standard'`, `dimensions jsonb NOT NULL DEFAULT '{}'::jsonb`, `coverage_status text NOT NULL DEFAULT 'production_supported'`, `source_id uuid REFERENCES source_registry(source_id)`, `supersedes_pack_id uuid REFERENCES rule_packs(id)`. Update `nimphy_enforce_rule_pack_immutability` to lock these columns on `published`/`retired` rows.
   - On `calculation_runs`: add nullable `execution_manifest jsonb` (populated for all `v2` runs; preserves existing `v1` rows untouched) and optional `fx_snapshot_hash text`, `contractual_agreement_id uuid REFERENCES contractual_agreements(id)`, `contractual_amendment_id uuid REFERENCES contractual_amendments(id)`.
6. **Add `nimphy_publish_rule_pack_v2(...)` (`ADR-026`):** Validates `schema_version = 2`, `TEST_*` rejection in production, `coverage_status = 'production_supported'`, and `source_id` presence.

### 4.3 Domain Entity Relationships

```mermaid
erDiagram
  platform_registry ||--o{ source_registry : "evidenced by"
  platform_registry ||--o{ distribution_routes : "originates"
  platform_registry |o--o{ distribution_routes : "terminates at"
  source_registry ||--o{ rule_packs : "grounds"
  distribution_routes ||--o{ rule_packs : "governs"
  rule_packs |o--o| rule_packs : "supersedes"
  users ||--o{ contractual_agreements : "owns"
  users ||--o{ contractual_amendments : "owns"
  contractual_agreements |o--o{ contractual_amendments : "amended by"
  contractual_agreements |o--o{ calculation_runs : "snapshots"
  contractual_amendments |o--o{ calculation_runs : "snapshots"
  rule_packs ||--o{ calculation_runs : "used by"
  case_revisions ||--o| revision_rule_pack_selections : "pinned to"
  rule_packs ||--o{ revision_rule_pack_selections : "selected by"
```

---

## 5. Formula Specifications, Waterfall & Bounded Evaluation

### 5.1 Discriminated Union Sketch

```typescript
export type CalculationBasis =
  | 'of_retail_list'
  | 'of_tax_excluded_list'
  | 'of_downstream_net'
  | 'of_gross_profit'
  | 'fixed_per_unit'
  | 'per_consumption_unit';

export type RoyaltyFormulaSpec =
  | {
      readonly kind: 'direct_retail_rate';
      readonly rateDecimal: string;
      readonly calculationBasis: 'of_tax_excluded_list';
      readonly deliveryDeductionFactorDecimal: string; // "0.70" for KDP 70%, "0" for Apple/Kobo
    }
  | {
      readonly kind: 'direct_print_royalty';
      readonly rateDecimal: string;
      readonly calculationBasis: 'of_tax_excluded_list';
    }
  | {
      readonly kind: 'wholesale_publisher_compensation';
      readonly wholesaleDiscountRateDecimal: string;
      readonly marketAccessFeeRateDecimal: string; // e.g., "0.01875" for IngramSpark 1.875%
      readonly calculationBasis: 'of_tax_excluded_list';
    }
  | {
      readonly kind: 'net_profit_split';
      readonly channelFeeRateDecimal: string; // "0" direct, "0.50" Lulu global retail
      readonly creatorShareRateDecimal: string; // "0.80" Lulu print
      readonly calculationBasis: 'of_gross_profit';
    }
  | {
      readonly kind: 'aggregator_pass_through';
      readonly feeBasis: 'of_retail_list' | 'of_downstream_net';
      readonly authorShareRateDecimal: string; // e.g., "0.60" D2D of_retail_list, "0.85" StreetLib of_downstream_net
      readonly fixedMonthlyOverheadMinor?: number; // informational only (e.g., PublishDrive)
    }
  | {
      readonly kind: 'pool_consumption_share';
      readonly estimatedRatePerUnitDecimal: string; // valueKind: 'estimated', provenance: 'estimate'
      readonly unitLabel: 'kenp_page' | 'audio_minute' | 'listen_credit';
      readonly calculationBasis: 'per_consumption_unit';
    }
  | {
      readonly kind: 'library_lending';
      readonly model: 'ocou' | 'cpc';
      readonly rateDecimal: string;
      readonly cpcDivisor?: number; // e.g., 10 for 1/10th list per checkout
      readonly calculationBasis: 'of_retail_list';
    };

export type PrintCostFormulaSpec =
  | { readonly kind: 'flat'; readonly fixedCostDecimal: string }
  | {
      readonly kind: 'linear';
      readonly fixedCostDecimal: string;
      readonly perPageCostDecimal: string;
      readonly pageThreshold?: number;
    }
  | {
      readonly kind: 'piecewise_brackets'; // max 16 brackets
      readonly brackets: readonly {
        readonly minPages: number;
        readonly maxPages: number | null;
        readonly formula: {
          readonly kind: 'flat' | 'linear';
          readonly fixedCostDecimal: string;
          readonly perPageCostDecimal?: string;
        };
      }[];
    }
  | { readonly kind: 'quote_required'; readonly reason: string };
```

### 5.2 Bounded Evaluation Limits (Initial Candidates, Fail-Closed)

| Dimension                         | Initial Candidate Limit              | Enforcement Point                                                        |
| --------------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| Formula tree depth                | `<= 4` levels                        | `@nimphy/rules` `v2-validator.ts` (pre-evaluation)                       |
| Total AST / union nodes           | `<= 64` nodes                        | `@nimphy/rules` `v2-validator.ts` (pre-evaluation)                       |
| Distribution-route hops           | `<= 4` hops (DAG)                    | `@nimphy/rules` + `@nimphy/calc-engine` (cycle & dependency check)       |
| Piecewise brackets / tiers        | `<= 16` each                         | `@nimphy/rules` `v2-validator.ts` (disjointness & bound check)           |
| Decimal string length             | `<= 50` chars                        | `@nimphy/domain` + `@nimphy/rules` (`/^-?\d+(\.\d+)?$/`)                 |
| BigInt num/den bit length         | `<= 256` reduced / `<= 512` pre-norm | `@nimphy/calc-engine` (checked after every op; `CalcOverflowError`)      |
| Deterministic op budget (unit)    | `<= 256` ops/unit                    | `@nimphy/calc-engine` (deterministic counter; `CalcBudgetExceededError`) |
| Deterministic op budget (request) | `<= 16,384` ops/request              | `@nimphy/calc-engine` (request-level budget; no wall-clock reliance)     |
| Max scenarios / routes (request)  | `<= 32` scenarios / `<= 16` routes   | `@nimphy/calc-engine` (fail-closed before fan-out)                       |
| Arbitrary code / eval             | `0` (Forbidden)                      | Schema-only discriminated unions; no expression strings                  |

Exceeding **any** limit fails closed immediately. Before final `ADR-030` acceptance / Phase D, these initial candidate thresholds will be empirically validated against real Wave 1 and Wave 2+ platform workloads in Phase C.

### 5.3 Rational Evaluation Examples (Exact BigInt)

1. **Amazon KDP US eBook 70% (`$4.99` list, `2.0` MB, `$0.15/MB`):**
   - `deliveryCost = 2.0 * 15 = 30` cents.
   - `netPublisherProceeds = 0.70 * (499 - 30) = 0.70 * 469 = 328.3` cents → rounded per `ADR-005` (`328` cents = `$3.28`, residual `+0.3`, `valueKind: 'documented'`).
2. **Amazon KDP US Paperback (`$14.99` list, `200` pages, `111–828` bracket: `$1.00` + `$0.012`/page):**
   - `printCost = 100 + (200 * 1.2) = 340` cents (`$3.40`).
   - `netPublisherProceeds = (0.60 * 1499) - 340 = 899.4 - 340 = 559.4` cents → `$5.59` (residual `+0.4`).
3. **IngramSpark US Paperback (`$16.99` list, `55%` wholesale discount, `1.875%` Market Access Fee, `$4.20` print quote):**
   - `wholesaleDiscount = 1699 * 0.55 = 934.45` cents → `wholesaleReceipts = 764.55` cents.
   - `marketAccessFee = 1699 * 0.01875 = 31.85625` cents; `printCost = 420` cents.
   - `netPublisherProceeds = 764.55 - 420 - 31.85625 = 312.69375` cents → `$3.13` (residual `-0.30625`).
   - Stage conservation (single-currency USD): `1699 - 934.45 = 764.55`; `764.55 - 420 - 31.85625 = 312.69375` (exact prior to `ADR-005` rounding).
4. **Draft2Digital eBook → Kobo (`$4.99` list, `feeBasis: 'of_retail_list'`, `0.60` author share):**
   - `netPublisherProceeds = 499 * 0.60 = 299.4` cents → `$2.99` (single selected route; zero double-counting of Kobo's 30% cut).

---

## 6. Production Coverage Lifecycle (6 States, Fail-Closed)

| State                                    | Definition                                                                                                           | Transition Requirements                                                         | Production `CALCULATE` Access                                                                                                                     |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. `Discovered`**                      | Platform/route/format identified in inventory.                                                                       | Initial catalog entry created.                                                  | **Blocked** (fail-closed).                                                                                                                        |
| **2. `Source verified`**                 | Every rate, bracket, currency, and territory rule reconciled against first-party documentation.                      | `source_registry` entry with `firstPartyUrl`, `retrievedAt`, and license audit. | **Blocked** (fail-closed).                                                                                                                        |
| **3. `Model validated`**                 | Encoded in `v2` Rule Pack; passes golden, boundary, route-reconciliation, and adversarial tests.                     | 100% pass on Phase C verification suite.                                        | **Staging / QA only.**                                                                                                                            |
| **4. `Production supported`**            | Published via `ADR-026` least-privilege workflow; `TEST_*` quarantine and freshness monitoring active.               | `nimphy_publish_rule_pack_v2` succeeds + owner/operator sign-off.               | **Permitted** in production.                                                                                                                      |
| **5. `Pending verification`**            | Previously supported coverage whose rules are no longer demonstrably valid (effective-date change or failed review). | Triggered automatically on announced effective-date lapse or source divergence. | **Blocked** for new `Production supported` runs until re-verified.                                                                                |
| **6. `Unsupported / awaiting evidence`** | Opaque/dynamic rates (e.g., B&N Quick Quote print, unverified regional terms, private contracts).                    | Marked explicitly in `distribution_routes` / matrix.                            | **Blocked** unless user supplies `user_input` quote in permitted `quote_required` slot or verified `ContractualAgreement`/`ContractualAmendment`. |

**Granular Configuration & Historical Applicability:** A platform may reach `Production supported` for `(KDP, direct, US, ebook, USD)` while `(KDP, direct, JP, paperback, JPY)` remains `Discovered` or `Unsupported / awaiting evidence`. Unsupported or `Pending verification` combinations **must fail closed**. Publishing a newer SemVer `RulePack` or demoting current coverage never invalidates historical `RulePack` applicability for past `selectedAsOf` dates.

---

## 7. Phase C Platform Coverage Matrix

### 7.1 Wave 1 Candidates (Initial Production Targets)

| Platform              | Target Markets & Currencies                                                  | Ebook                                                     | Paperback / Hardcover                                            | Audiobook / Library                                                 | Formula Families                                                                        | Official Source                         | Contractual / Override Dependencies                                       |
| --------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------- |
| **Amazon KDP**        | US (`USD`) first; UK (`GBP`), EU (`EUR`), CA (`CAD`), AU (`AUD`), JP (`JPY`) | **Wave 1 Target** (35%/70% + delivery)                    | **Wave 1 Target** (Standard 60% & Expanded 50%, piecewise print) | KU KENP (`pool_consumption_share` — `estimated` only)               | `direct_retail_rate`, `direct_print_royalty`, `piecewise_brackets`                      | `kdp.amazon.com/help`                   | Author choice 35% vs 70%; KDP Select exclusivity                          |
| **IngramSpark**       | US (`USD`), UK (`GBP`), EU (`EUR`), AU (`AUD`), CA (`CAD`)                   | Deferred (`Unsupported` until verified)                   | **Wave 1 Target** (40–55% wholesale + `1.875%` MAF)              | Library wholesale via Ingram                                        | `wholesale_publisher_compensation`, `quote_required` or rate-card                       | `ingramspark.com` Help & Rate Cards     | Selectable wholesale discount; returnable copy risk; print quote override |
| **Draft2Digital**     | Global (`USD` payout)                                                        | **Wave 1 Target** (60% list schedule; 75%/40% Smashwords) | **Wave 1 Target** (D2D Print 45% - print cost)                   | Library OCOU (46%) / CPC; Audio partnered (`Unsupported` initially) | `aggregator_pass_through` (`of_retail_list`), `direct_print_royalty`, `library_lending` | `draft2digital.com/faq` & Royalty Chart | Downstream store selection; library CPC vs OCOU                           |
| **Apple Books**       | Global 50+ markets (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`, etc.)          | **Wave 1 Target** (Flat 70%, 0 delivery fee)              | N/A                                                              | Direct/partner (`Unsupported` initially)                            | `direct_retail_rate`                                                                    | `authors.apple.com`                     | Paid Books Agreement; VAT-inclusive territory handling                    |
| **Kobo Writing Life** | Global (`USD`, `GBP`, `EUR`, `CAD`, `AUD`, `NZD`, `INR`, `JPY`, etc.)        | **Wave 1 Target** (70% ≥ threshold / 45% below / 20% PD)  | N/A                                                              | Kobo Plus (`pool_consumption_share` — `estimated`), OverDrive (50%) | `direct_retail_rate`, `library_lending`, `pool_consumption_share`                       | `kobowritinglife.com` Help Center       | Kobo Plus opt-in; OverDrive library pricing                               |

### 7.2 Subsequent Candidates (Wave 2+)

- **Google Play Books** (`ebook` 70% vs legacy 52% ToS; `audiobook` — requires territory ToS verification).
- **Barnes & Noble Press** (`ebook` 70% flat; `paperback`/`hardcover` 55% minus dynamic Quick Quote → `quote_required` / `Unsupported / awaiting evidence` unless user supplies quote).
- **Lulu** (`net_profit_split` 80% direct vs global retail + API print quotes).
- **PublishDrive** (`aggregator_pass_through` 0% commission on fixed monthly/annual subscription plans; legacy 10%).
- **StreetLib** (`aggregator_pass_through` `of_downstream_net` 85% Pro / 70% Basic).
- **ACX / Findaway Voices** (`audiobook` — ACX Member Value opaque pool → `estimated` / `Unsupported` without user rate).

---

## 8. Evidence Register & Testing Strategy

### Evidence Register Requirements

- Every `Source verified` / `Production supported` pack must record `firstPartyUrl`, `retrievedAt` (UTC `YYYY-MM-DD`), `licenseType`, `lastVerifiedAt`, and `verificationNotes`.
- Third-party JSON/CSV datasets (e.g., community KDP calculators) are **reference-only**; their license must be documented and every rate reconciled against first-party docs.

### Required Verification Test Suites (10 Suites)

1. **Formula Correctness:** Hand-derived golden fixtures per `(platform, route, format, territory, formula_family)`.
2. **Financial Boundary Conditions:** Tier edges (`$2.98` vs `$2.99`), print page brackets (`24`, `110`, `111`, `828`), minimum price floors, negative compensation (IngramSpark), `JPY` `0`-decimal and `3`-decimal rounding.
3. **Effective-Date & Contractual Precedence:** Overlapping `effectiveFrom`/`effectiveTo`, `ADR-024` pinning, binding precedence (`ContractualAmendment` > `ContractualAgreement` > `RulePack`), rejection of `CaseRevision` assumptions attempting to override binding contracts, and cross-publisher isolation.
4. **Cross-Platform Comparison:** Identical book evaluated across KDP Direct vs IngramSpark vs D2D vs Apple/Kobo.
5. **Multi-Currency, Provider Capabilities & FX Snapshot Handling:** `CalcCurrencyMismatchError`, ISO 4217 `minorUnitExponent` (`0`, `2`, `3`), explicit `FxConversionStep` + `FxRateSnapshot` pinning, and decoupled payment-provider capability checks.
6. **Distribution-Route Accounting & Cycle Rejection:** Regression tests proving single-route-per-sale, exactly-once deductions, zero double-counting (`D2D -> Kobo`, `StreetLib -> Apple`), per-stage conservation + rounding residuals, and DAG cycle rejection.
7. **Historical Reproducibility & Manifest Replay:** Bit-for-bit replay of `v1` (`v0.2.0`) and `v2` (`v0.3.0`) `calculation_runs` via `CalculationExecutionManifest`, plus proof that newer SemVer packs never invalidate historical `RulePack` applicability.
8. **Source, Freshness & Quarantine Integrity:** RFC 8785 JCS hash verification, `TEST_*` production block, missing `source_id` rejection, and automatic demotion to `pending_verification` / `unsupported_awaiting_evidence` when rules lapse past announced effective dates.
9. **Populated-DB Migration & PG Compatibility:** Seeded `v1` databases (`001`–`009` with existing `v1` `rule_packs`, `calculation_runs`, and `revision_rule_pack_selections`) upgraded via Migration `010` on both **PostgreSQL `16.16`** and **`18.6`**, verifying zero `v1` data mutation, `v1` replay, `ADR-024` pinning, and `ADR-026` `finalize-rule-publisher.ts` ACLs.
10. **Bounded Evaluation, Workload Benchmarking & Adversarial Inputs:** 100% branch + StrykerJS mutation coverage on `@nimphy/calc-engine`; pre-evaluation validation, per-op BigInt `256`/`512`-bit overflow checks, deterministic unit/request op & scenario/route budgets, workload benchmarking against Wave 1/2+ corpora, and `customParameters`/expression-injection rejection.

---

## 9. Dependency Graph, Rollout & Rollback Plan

```mermaid
flowchart LR
  G0["Owner Sign-Off: ADR-030 + OQ-005 + OQ-006"] --> PA["STEP-044 Phase A: Domain, Rules v2, Calc-Engine v0.3.0"]
  S13["STEP-013: Calculation API"] --> PB["STEP-044 Phase B: PG Migration 010 + Registry"]
  PA --> PB
  PB --> PC["STEP-044 Phase C: Wave 1 Verification & Golden Suite"]
  PC --> PD["STEP-044 Phase D: Prod Publish, Quarantine & Freshness UI"]
  S18["STEP-018: Results UI"] --> PD
  PD --> R43["STEP-043: Initial Release Gate"]
  R43 --> G67["STEP-067: Final Production Launch Gate"]
```

- **Rollout:** Phase A → Phase B (forward-only Migration `010` + `pnpm db:finalize-rule-publisher` verified on populated PG `16.16` & `18.6`) → Phase C (`Model validated` in staging + workload-threshold validation) → Phase D (`ADR-026` production publication, `TEST_*` quarantine active).
- **Migration, Rollback & Recovery (Strictly Distinguished):**
  - **Application Feature Rollback:** Revert or feature-flag-disable `v2` UI/API/selection routing in `apps/web` so new cases route exclusively to `v1` (`v0.2.0`) while `v2` DB structures remain harmlessly dormant.
  - **Rule Pack Retirement:** Retire a faulty `v2` `RulePack` via `status = 'retired'` / `effective_to` and publish a corrected SemVer `RulePack` (`supersedes_pack_id`) via `ADR-026`. Retiring Rule Packs corrects rule data only—it **never** reverses a SQL schema migration.
  - **Forward-Only SQL Migration (`010`):** Strictly forward-only, preserving `v1` data, `v1` calculation behavior (`v0.2.0`), `ADR-024` pinning, and `ADR-026` security (`nimphy_publish_rule_pack` intact alongside `nimphy_publish_rule_pack_v2`). Populated `calculation_runs` are never `DROP`ped; schema adjustments require a new forward-only migration (`011+`).
  - **Failed Deployment Recovery:** If `010` fails mid-transaction, PostgreSQL rolls back the DDL cleanly. If `010` succeeds but app deploy or `finalize-rule-publisher` fails, keep the DB at `010` (`v1`-compatible), roll back the application release, and complete/re-verify `ADR-026` ACLs before re-enabling `v2`.

---

## 10. Definition of Done (`STEP-044`)

`STEP-044` is complete only when all applicable criteria in [Definition of Done](architecture/22-definition-of-done.md) §§1–4, 8, 12, 14(4) are satisfied:

- Zero `v1` regressions; 100% branch and StrykerJS mutation coverage on `@nimphy/calc-engine`.
- Migration `010` + `ADR-026` DBA finalization verified on PG `16.16` and `18.6`.
- All Wave 1 `Production supported` packs grounded in first-party `source_registry` records.
- `TEST_*` packs blocked in production; unsupported combinations fail closed.
- `docs/DESIGN.md` and `STEP-044` learning deliverables (`prompts/step-044.md`, `learning/*/step-044-*`) completed upon authorized execution.

---

## 11. Resolved `OQ-005` & `OQ-006` Owner Decisions (`Closed`)

### `OQ-005` — Global Publishing Coverage (`Closed 2026-12-31`)

- **Intended Platform Universe:** Platform-independent architecture covering direct retailers, POD/wholesale networks, distribution aggregators, audiobooks, subscription pools, and library lending across global territories and publishing currencies.
- **Initial Wave 1 Candidates:** Amazon KDP (US first, then UK/EU/CA/AU/JP), IngramSpark, Draft2Digital, Apple Books, and Kobo Writing Life.
- **Format & Configuration Coverage:** Extensible per `(platform, route, territory, format, currency, variant, businessModel, contractualEligibility)` tuple; a platform may ship `ebook` before `paperback`/`hardcover`/`audiobook`.
- **Coverage Maturity Criteria:** Must progress `Discovered` → `Source verified` → `Model validated` → `Production supported`; all other states fail closed.
- **Future Platform Onboarding:** Wave 2+ (Google Play Books, B&N Press, Lulu, PublishDrive, StreetLib, ACX/Findaway) onboarded via `v2` Rule Packs + first-party `source_registry` verification without engine rewrites.

### `OQ-006` — Universal Source and Freshness Governance (`Closed 2026-12-31`)

- **First-Party Official Sources:** Required for every `Production supported` pack (`source_id` + `retrievedAt`).
- **Third-Party Dataset Policy:** Reference/cross-check only; licenses verified; never authoritative.
- **Contractual Evidence:** Account-specific `ContractualAgreement` and transaction-specific `ContractualAmendment` records stored in dedicated `userId`-scoped tables (`official_fact`, `verificationStatus = 'verified'`), taking binding precedence over public `RulePack`s; `CaseRevision` assumptions/quotes (`assumption` / `user_input`) never silently supersede binding contracts or mutate shared `rule_packs`.
- **Effective-Date Semantics:** `effectiveFrom` required; `effectiveTo` nullable until superseded; `supersedesPackId` links lineage; `ADR-024` revision pinning preserves historical runs, and a newer SemVer version alone never invalidates historical `RulePack` applicability.
- **Refresh Cadence & Event Changes:** Quarterly scheduled review (90-day staleness warning in UI) + event-triggered updates within 14 calendar days of announced platform rate changes are proposed governance targets. Material rule changes must be evaluated against announced effective dates; if existing rules are no longer demonstrably valid, affected coverage transitions to `pending_verification` or `unsupported_awaiting_evidence` before incorrect results can be published.
- **Supersession & Corrections:** Immutable SemVer increments (`ADR-026`); never mutate published rows in place.
