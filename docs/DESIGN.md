# Nimphy Living Design Document

This document is the living record of the system state, architecture decisions, and implementation progression. It is updated at the conclusion of **every step** per `docs/architecture/22-definition-of-done.md`. There is only ONE `docs/DESIGN.md` in the repository.

---

## 1. System Status & Roadmap Position

- **Architecture Package Version:** 0.4.0
- **Current Phase:** Phase 6S (Subscription-First Commercial Foundation, `ADR-028` Accepted on 2026-12-21, `ADR-027` Proposed)
- **Current Step:** `STEP-031` is the **current active workstream** (`ADR-029` `Accepted` `2026-12-29` for strategic direction & evaluation sequence only: **Direct PSP first, Paddle Merchant of Record fallback** — `1.` Cashfree International priority 1, `2.` Razorpay International in parallel, `3.` Paddle Billing MoR fallback, `4.` PayPal Subscriptions optional future only with written approval, `5.` Lemon Squeezy disqualified; **not implementation-complete** and no international adapter is authorized or implemented pending the 9 written/tax gates in [step-031-international-provider-disposition.md](step-031-international-provider-disposition.md)) (§42). **Agreed execution order:** `STEP-030` residual validation tracking → `STEP-031` active work → `STEP-032` completion → `STEP-033` completion. `STEP-030` (India UPI AutoPay integration) **sandbox implementation (`2026-12-26`) and sandbox API verification (`2026-12-28`–`2026-12-29`) are completed, with residual validation outstanding** (real-device UPI authorization, ₹1 authorization refund verification, and production eligibility/activation under `OQ-018`/`STEP-026`, which do not block `STEP-031`) (§40). `STEP-032` (Checkout & mandate-authorisation UX) has **partial local implementation** (`POST /api/v1/subscriptions/cashfree/return`, `return-handler.ts`, `/subscriptions/status`, and unit tests) **but is incomplete** and its learning documentation has **not yet been created** (§41). `STEP-033` (Recurring webhook processing) has **partial local implementation and local learning documentation** (`POST /api/v1/webhooks/upi-autopay`, `webhook-intake.ts`, signature verification/normalization, durable `webhook_events` persistence, and unit tests) **but is incomplete** (the local learning records are not evidence of completion) (§41). `STEP-029` (Reusable provider contracts, hardening and utilities) **implemented & verified (`2026-12-24`)** (§39). `STEP-028` (Subscription Domain and Persistence Model — Remaining Schema Expansion) **implemented & verified (`2026-12-23`)** (§38). `STEP-027` (Subscription Product, Pricing, Quota & Lifecycle Policy Ratification) **policy & owner-decision package complete (`2026-12-22`)** ([step-027-subscription-commercial-policy.md](step-027-subscription-commercial-policy.md)); **awaiting explicit owner approval** of `OQ-015`–`OQ-017` (`ADR-027` remains `Proposed`). `STEP-026` (External Provider Onboarding & Eligibility Gate) research, eligibility matrix, outreach drafts & onboarding checklist complete (`2026-12-22`) ([step-026-provider-eligibility-report.md](step-026-provider-eligibility-report.md)); external owner KYC and written provider confirmations remain pending before production `STEP-030`/`STEP-031`. `STEP-025` (Subscription-First Commercial Foundation) is **implemented & verified** (`ADR-028` Accepted on 2026-12-21).
- **Actual Implementation Status:** `STEP-001`–`STEP-025`, `STEP-028`, `STEP-029` implemented (`STEP-010`, `012`, `014`, `015` formally accepted; `STEP-011`, `013`, `016`–`025`, `028`, `029` implemented and verified); `STEP-026` research & decision gate documented (`2026-12-22`); `STEP-027` commercial policy & owner-decision package documented (`2026-12-22`, pending owner ratification); `STEP-030` sandbox implementation & API verification completed (`2026-12-26` / `2026-12-28`–`2026-12-29`, residual validation outstanding); `STEP-031` active evaluation (`ADR-029` strategic direction accepted `2026-12-29`, not implementation-complete); `STEP-032` & `STEP-033` partial local slices only (incomplete).
- **Strategic Alignment:** Six-pillar product vision (`DISCOVER → VALIDATE → CALCULATE → CREATE → PRODUCE → OPTIMISE`, where `UNDERWRITE` represents `CALCULATE`), shared cross-cutting `Commercial & Monetisation Layer` (**subscription-only**: `Free`, `Creator`, `Publisher`; one-time purchases prohibited per `ADR-028`), and complete master roadmap (`STEP-001`–`STEP-067`) are documented in [product-strategy.md](product-strategy.md), [product-roadmap.md](product-roadmap.md), and [17-implementation-roadmap.md](architecture/17-implementation-roadmap.md).
- **Next Authorized Step:** Complete `STEP-031` international provider evaluation and close the 9 written/tax gates under `ADR-029` (`OQ-018` / [step-031-international-provider-disposition.md](step-031-international-provider-disposition.md)), alongside explicit owner sign-off on `STEP-027` Decision Register (`OQ-015`–`OQ-017` → `ADR-027` Acceptance), before authorizing any international adapter, then complete `STEP-032` (full checkout UX & learning deliverables) and `STEP-033` (sweeper, transactional processing, PostgreSQL integration tests, live HTTPS webhook delivery). `STEP-030` residual validation tasks are tracked independently and do not block `STEP-031`. **Parallel / Decoupled `CALCULATE` Workstream (`STEP-044` Phase A Authorized `2026-12-31`):** `ADR-030` is `Accepted` and `OQ-005` & `OQ-006` are `Closed`, authorizing **`STEP-044` Phase A** (universal Rule Pack v2 schema in `@nimphy/rules`, expanded publishing/contract primitives in `@nimphy/domain`, and pure BigInt/rational waterfall evaluator in `@nimphy/calc-engine` `v0.3.0`, preserving `v1` `v0.2.0` historical behavior). `ADR-017` production AI provider selection remains `OPEN`.

---

## 2. Stack & Pinned Tooling Versions

All versions confirmed against repository manifests and `pnpm-lock.yaml`:

| Layer / Tool               | Technology                     | Pinned Version   | Installation Level & Notes                                                                                                                                                                        |
| -------------------------- | ------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runtime**                | Node.js                        | `24.18.0`        | Active LTS; pinned in `.nvmrc` and root `engines` (`>=24.18.0 <25`)                                                                                                                               |
| **Package Manager**        | pnpm                           | `10.34.5`        | Pinned in `packageManager` and GitHub Actions workflow                                                                                                                                            |
| **Frontend Framework**     | Next.js (App Router)           | `16.4.5`         | App Router with Turbopack in `apps/web` (`transpilePackages` configured)                                                                                                                          |
| **UI Library**             | React                          | `19.3.1`         | Server and client component support (`apps/web` & root `devDependencies`)                                                                                                                         |
| **DOM Renderer**           | React DOM                      | `19.3.1`         | React DOM bindings (`apps/web` & root `devDependencies`)                                                                                                                                          |
| **Language**               | TypeScript                     | `5.8.3`          | Strict mode enabled across all 8 workspace projects                                                                                                                                               |
| **Linter**                 | ESLint                         | `10.14.0`        | Direct flat config with local `@nimphy/architecture-boundaries` plugin rule                                                                                                                       |
| **Next.js Lint Config**    | eslint-config-next             | `16.4.5`         | Core web vitals and TypeScript lint rules                                                                                                                                                         |
| **Styling**                | Tailwind CSS                   | `3.4.17`         | Utility-first CSS in `apps/web` with PostCSS `8.5.3` & Autoprefixer `10.4.20`                                                                                                                     |
| **Test Runner**            | Vitest                         | `3.0.8`          | Monorepo test harness with path aliases and jsdom environment                                                                                                                                     |
| **Test Coverage**          | @vitest/coverage-v8            | `3.0.8`          | V8 code coverage provider pinned in root `devDependencies` for `pnpm test:coverage`                                                                                                               |
| **Mutation Testing**       | @stryker-mutator/core          | `10.1.1`         | StrykerJS mutation testing framework pinned in root `devDependencies` for `pnpm test:mutation:calc-engine`                                                                                        |
| **Mutation Test Runner**   | @stryker-mutator/vitest-runner | `10.1.1`         | Official Vitest test runner plugin for StrykerJS                                                                                                                                                  |
| **Test Environment**       | jsdom                          | `26.0.0`         | Headless browser environment simulating DOM for Vitest                                                                                                                                            |
| **React Testing**          | React Testing Library          | `16.2.0`         | `@testing-library/react` for component and accessibility testing                                                                                                                                  |
| **Accessibility Testing**  | axe-core                       | `^4.14.1`        | Automated WCAG accessibility checks in Vitest component and shell suites                                                                                                                          |
| **E2E Testing**            | @playwright/test               | `^1.65.1`        | Browser-level E2E test runner (`playwright.config.ts`, `pnpm test:e2e`)                                                                                                                           |
| **DOM Testing**            | DOM Testing Library            | `10.4.0`         | `@testing-library/dom` query utilities                                                                                                                                                            |
| **Vite React Plugin**      | @vitejs/plugin-react           | `4.3.4`          | Vite plugin providing React JSX compilation for Vitest                                                                                                                                            |
| **Code Formatter**         | Prettier                       | `3.5.3`          | Code formatting with LF line endings; architecture docs ignored                                                                                                                                   |
| **Git Hooks**              | Native Git Hooks               | Git core         | `.githooks/commit-msg` configured locally via `pnpm setup:hooks` (`git config --local core.hooksPath .githooks`)                                                                                  |
| **Type Definitions**       | @types/node                    | `24.19.2`        | TypeScript definitions for Node.js runtime                                                                                                                                                        |
| **Type Definitions**       | @types/react                   | `19.3.0`         | TypeScript definitions for React 19                                                                                                                                                               |
| **Type Definitions**       | @types/react-dom               | `19.3.0`         | TypeScript definitions for React DOM 19                                                                                                                                                           |
| **Database Engine**        | PostgreSQL                     | `18.6` / `16.16` | Relational system of record; `18.6` is primary local dev/test; CI verifies `18.6` (primary) and `16.16` (backward-compatibility); production version undecided until hosting decision (`ADR-010`) |
| **Database Driver**        | pg                             | `8.23.1`         | Official Node PostgreSQL client pinned in `packages/persistence` for migrations & pool                                                                                                            |
| **Database Type Defs**     | @types/pg                      | `8.23.1`         | TypeScript definitions for pg driver pinned in `packages/persistence`                                                                                                                             |
| **PDF Renderer**           | pdfkit                         | `0.21.0`         | Server-side programmatic PDF renderer (`apps/web/lib/dossiers/pdfkit-adapter.ts`, MIT license; `ADR-012`)                                                                                         |
| **PDF Type Defs**          | @types/pdfkit                  | `0.17.7`         | TypeScript definitions for `pdfkit` pinned in `apps/web` `devDependencies`                                                                                                                        |
| **PDF Font Bundle**        | dejavu-fonts-ttf               | `2.37.3`         | Locally bundled Unicode TTF fonts (`apps/web/assets/fonts/dejavu-2.37.3/`, DejaVu license)                                                                                                        |
| **Object Storage SDK**     | @aws-sdk/client-s3             | `3.1189.0`       | Official AWS SDK v3 S3 client (`apps/web/lib/dossiers/s3-storage-adapter.ts`, Apache-2.0; `ADR-013`)                                                                                              |
| **Local Object Storage**   | RustFS                         | `1.0.7`          | Optional local S3-compatible storage (`docker-compose.yml` `--profile storage` & `pnpm test:storage`)                                                                                             |
| **Continuous Integration** | GitHub Actions                 | `ci.yml`         | Full history checkout (`fetch-depth: 0`), multi-commit PR/push validation, format, typecheck, lint, tests                                                                                         |

---

## 3. Workspace Packages

All packages established as valid TypeScript workspaces. Dependency arrows point strictly inward toward `@nimphy/domain`:

| Package Name              | Location               | Responsibility & Scope                                                               | Current Package Status                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------- | ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`@nimphy/domain`**      | `packages/domain`      | Pure domain types, value objects, branded primitives, scenario contracts, errors     | **Complete & hardened; 0 workspace dependencies; 0 external dependencies; 167 tests across 10 test files; 100% Stmt / 100% Br / 100% Func / 100% Line Cov (903/903 stmts, 366/366 br)**                                                                                                                                                                                                                            |
| **`@nimphy/calc-engine`** | `packages/calc-engine` | Pure financial calculation engine (P-01: zero I/O, zero AI, exact rational math)     | **Complete, hardened & cross-verified; depends only on `@nimphy/domain`; zero I/O, zero AI; 322 unit/golden/property tests across 17 test files + 39 differential tests (1,024 vectors across 3 test files); 100% Stmt / 100% Br / 100% Func / 100% Line Cov (1,675/1,675 stmts, 464/464 branches, 43/43 functions, 1,675/1,675 lines); verified with zero drift**                                                 |
| **`@nimphy/rules`**       | `packages/rules`       | Rule Pack schema, synthetic loader, date-based selection, cryptographic content hash | **Complete & frozen v1 schema (hardened); depends only on `@nimphy/domain`; zero external deps; 106 tests across 10 test files; 99.84% Stmt / 98.16% Br / 100% Func / 99.84% Line Cov (1,239/1,241 stmts, 374/381 br)**                                                                                                                                                                                            |
| **`@nimphy/ai`**          | `packages/ai`          | Narrative memo synthesis, provider ports, schema validation, deterministic eval      | **STEP-021 implemented & audit-remediated (2026-12-09); depends only on `@nimphy/domain`; zero network/DB/vendor SDKs; exports `LlmPort`, `FakeLlmAdapter`, `NumberTokenRegistry`, `buildModelContext`, `PromptRegistry` (`memo_draft@1.0.0`), `validateMemoDraft`/`validateMemoDraftResult`, `runMemoEvaluation`/`MEMO_EVAL_CORPUS` (`1.0.0`, 32 cases), and `AiError` hierarchy; 103 tests across 9 test files** |
| **`@nimphy/documents`**   | `packages/documents`   | Dossier assembly and Markdown/PDF document generation                                | **STEP-022A partial foundation implemented (2026-12-10); depends only on `@nimphy/domain`; pure `assembleDossier` (`1.0.0`), adversarial-safe `renderDossierMarkdown` (`1.0.0`), canonical `computeDossierContentHash`, and `DocumentError` hierarchy; 34 tests across 5 test files; persistence/PDF/storage/EP-013 deferred**                                                                                     |
| **`@nimphy/payments`**    | `packages/payments`    | Subscription & payment state machines, entitlements, provider ports                  | `STEP-024`, `STEP-025`, `STEP-028`, & `STEP-029` implemented; depends only on `@nimphy/domain`; pure subscription, recurring-payment, and settlement state machines, plan catalogue, entitlement resolver, provider-neutral errors/UUIDv5, hardened `SubscriptionProviderPort`, and regional fake adapters (`FakeUpiAutoPayAdapter`, `FakePayPalSubscriptionsAdapter`)                                             |
| **`@nimphy/persistence`** | `packages/persistence` | PostgreSQL client, schema migrations, repositories                                   | **Complete database foundation (Migrations `001`–`009`); depends only on `@nimphy/domain`; zero ORM dependencies; exports pool manager, migration runner, bootstrap helpers, subscription/billing repositories, generalized webhook inbox, and allow-list audit writer**                                                                                                                                           |
| **`@nimphy/web`**         | `apps/web`             | Next.js App Router application shell and UI                                          | **STEP-015 accepted / complete (2026-11-30); semantic design tokens (`globals.css`, `tailwind.config.ts`), 9 UI primitives, 4 state components, `ProvenanceBadge`, `DisclaimerBanner`, `AppShell`/`AppHeader`/`AppFooter`, conditional `ClerkProvider`, 25 component/shell/a11y tests with `axe-core`**                                                                                                            |

---

## 4. Repository Structure

```
nimphy/
├── .editorconfig                          # Editor formatting settings (indent, charset, LF)
├── .env.example                           # Verified template of environment variables
├── .gitattributes                         # LF line endings & text handling rules (* text=auto eol=lf)
├── .githooks/                             # Native Git hooks directory
│   └── commit-msg                         # Cross-platform conventional commit validation hook
├── .github/
│   └── workflows/
│       └── ci.yml                         # GitHub Actions CI pipeline (fetch-depth: 0, format, typecheck, lint, docs, boundaries, multi-commit check, tests, build)
├── .gitignore                             # Ignore rules for artifacts, env, and dependencies
├── .nvmrc                                 # Pinned Node.js version (24.18.0)
├── .prettierignore                        # Prettier ignore paths (including architecture docs)
├── .prettierrc                            # Prettier configuration (printWidth: 100, LF)
├── AGENTS.md                              # Permanent engineering instructions for coding agents
├── README.md                              # Project overview, onboarding instructions (setup:hooks), and quickstart guide
├── apps/
│   └── web/                               # Next.js App Router application
│       ├── app/
│       │   ├── globals.css                # Tailwind base and theme directives
│       │   ├── layout.tsx                 # Root HTML layout with metadata
│       │   ├── page.tsx                   # Minimal Nimphy home page with disclaimer banner
│       │   └── page.test.tsx              # Component smoke tests (2 tests passed)
│       ├── next.config.mjs                # Next.js configuration with transpilePackages
│       ├── package.json                   # Web workspace manifest (@nimphy/web)
│       ├── postcss.config.mjs             # PostCSS configuration with Tailwind & Autoprefixer
│       ├── tailwind.config.ts             # Tailwind design tokens and content globs
│       └── tsconfig.json                  # TypeScript configuration for web app
├── docs/
│   ├── architecture/                      # 23 canonical architecture specification documents (00–22)
│   ├── DESIGN.md                          # This single living design record
│   └── product-strategy.md                # Canonical master product vision, strategy, and capability framework
├── eslint.config.mjs                      # ESLint 10 direct flat configuration with local @nimphy plugin
├── fixtures/                              # Repository test fixtures
│   ├── calc-engine/                       # Calculation engine test fixtures
│   │   ├── golden-break-even-cases.json   # 21 hand-derived golden fixture cases for break-even economics
│   │   ├── golden-per-unit-cases.json     # 32 hand-derived golden fixture cases for per-unit economics
│   │   ├── golden-scenario-cases.json     # 25 hand-derived golden fixture cases for scenario totals
│   │   └── golden-sensitivity-cases.json  # 21 hand-derived golden fixture cases for sensitivity analysis
│   └── rules/                             # Synthetic Rule Pack fixtures (doc 12 §4)
│       ├── TEST_EBOOK_STANDARD/1.0.0/     # pack.json, cases.json, README.md
│       ├── TEST_HARDCOVER_GLOBAL/1.0.0/   # pack.json, cases.json, README.md
│       ├── TEST_PAPERBACK_US/1.0.0/       # pack.json, cases.json, README.md
│       └── TEST_PAPERBACK_US/2.0.0/       # pack.json, cases.json, README.md
├── learning/
│   ├── implementation/
│   │   ├── step-01-project-scaffolding.md # Detailed STEP-001 implementation record
│   │   ├── step-02-docs-and-boundaries.md # Detailed STEP-002 implementation record
│   │   ├── step-03-correctness-review.md  # Detailed STEP-003 correctness audit & hardening record
│   │   ├── step-03-domain-primitives.md   # Detailed STEP-003 implementation record
│   │   ├── step-04-rule-pack-schema-and-loader.md # Detailed STEP-004 implementation record
│   │   ├── step-05-per-unit-economics.md  # Detailed STEP-005 implementation record
│   │   ├── step-06-scenarios-and-totals.md# Detailed STEP-006 implementation record
│   │   ├── step-07-break-even.md          # Detailed STEP-007 implementation record
│   │   └── step-08-sensitivity.md         # Detailed STEP-008 implementation record
│   ├── interviews/
│   │   ├── step-01-project-scaffolding.md # STEP-001 technical interview preparation
│   │   ├── step-02-docs-and-boundaries.md # STEP-002 technical interview preparation
│   │   ├── step-03-domain-primitives.md   # STEP-003 technical interview preparation (18 senior topics)
│   │   ├── step-04-rule-pack-schema-and-loader.md # STEP-004 technical interview preparation (8 senior topics)
│   │   ├── step-05-per-unit-economics.md  # STEP-005 technical interview preparation (10 senior topics)
│   │   ├── step-06-scenarios-and-totals.md# STEP-006 technical interview preparation (7 senior topics)
│   │   ├── step-07-break-even.md          # STEP-007 technical interview preparation (11 senior topics)
│   │   └── step-08-sensitivity.md         # STEP-008 technical interview preparation (7 senior topics)
│   └── notes/
│       ├── step-01-project-scaffolding.md # STEP-001 engineering reference notes
│       ├── step-02-docs-and-boundaries.md # STEP-002 engineering reference notes
│       ├── step-03-domain-primitives.md   # STEP-003 engineering reference notes (Hardened)
│       ├── step-04-rule-pack-schema-and-loader.md # STEP-004 engineering reference notes
│       ├── step-05-per-unit-economics.md  # STEP-005 engineering reference notes
│       ├── step-06-scenarios-and-totals.md# STEP-006 engineering reference notes
│       ├── step-07-break-even.md          # STEP-007 engineering reference notes
│       └── step-08-sensitivity.md         # STEP-008 engineering reference notes
├── package.json                           # Monorepo root manifest and orchestration scripts (includes test:coverage)
├── packages/
│   ├── ai/                                # Vendor-independent LLM port, context, prompts & fake adapter
│   ├── calc-engine/                       # Pure financial calculation engine (Module M-02)
│   │   ├── README.md                      # Comprehensive calc-engine package documentation
│   │   ├── package.json                   # Calc-engine manifest (depends only on @nimphy/domain)
│   │   ├── tsconfig.json                  # TypeScript configuration
│   │   └── src/
│   │       ├── errors/
│   │       │   ├── calc-error.ts          # Typed error hierarchy (CalcEngineError, etc.)
│   │       │   ├── calc-error.test.ts     # Calc error tests (7 tests)
│   │       │   └── index.ts
│   │       ├── golden/
│   │       │   └── golden.test.ts         # Parity tests against 32 per-unit golden cases (33 registered Vitest tests)
│   │       ├── math/
│   │       │   ├── rational.ts            # BigInt rational arithmetic & ADR-005 rounding
│   │       │   ├── rational.test.ts       # Rational unit tests (31 tests)
│   │       │   └── index.ts
│   │       ├── per-unit/
│   │       │   ├── per-unit-calc.ts       # calculatePerUnitEconomics pure function
│   │       │   ├── per-unit-calc.test.ts  # Per-unit economics unit & boundary tests (38 tests)
│   │       │   ├── trace.test.ts          # Deterministic trace tests (4 tests)
│   │       │   ├── types.ts               # Structural CalcRulePack and trace interfaces
│   │       │   └── index.ts
│   │       ├── scenarios/
│   │       │   ├── determinism.test.ts    # Canonical JSON equality and scenario independence tests (4 tests)
│   │       │   ├── golden-scenarios.test.ts # Fixture runner for 25 hand-derived golden scenario cases (26 executed tests across 25 cases)
│   │       │   ├── per-total-regression.test.ts # ADR-005 per_unit vs per_total divergence tests (7 tests)
│   │       │   ├── properties.test.ts     # Property-based testing with Mulberry32 PRNG (6 tests)
│   │       │   ├── scenario-calc.ts       # calculateSingleScenario, calculateTriadScenarios, evaluateScenarioOrdering
│   │       │   ├── scenario-calc.test.ts  # Unit, boundary, overflow, trace, and rounding tests (39 executed tests across 33 source declarations)
│   │       │   ├── types.ts               # Input, trace, result, and ordering contracts
│   │       │   └── index.ts
│   │       ├── break-even/
│   │       │   ├── break-even-calc.ts     # calculateBreakEven pure function
│   │       │   ├── break-even-calc.test.ts # Unit, boundary, overflow, and trace tests (26 tests)
│   │       │   ├── golden-break-even.test.ts # Parity runner for 21 golden break-even cases (22 tests)
│   │       │   ├── properties.test.ts     # Property-based testing with Mulberry32 PRNG (5 tests)
│   │       │   ├── types.ts               # Input, result, unreachable reason, and trace types
│   │       │   └── index.ts
│   │       ├── sensitivity/
│   │       │   ├── sensitivity-calc.ts    # calculateSensitivity pure function
│   │       │   ├── sensitivity-calc.test.ts # Unit, boundary, overflow, sign, tie, and trace tests (37 tests)
│   │       │   ├── golden-sensitivity.test.ts # Parity runner for 21 golden sensitivity cases (22 tests)
│   │       │   ├── properties.test.ts     # Property-based testing with Mulberry32 PRNG (4 tests)
│   │       │   ├── types.ts               # Input, driver configs, results, and trace types
│   │       │   └── index.ts
│   │       ├── index.ts                   # Public barrel entrypoint
│   │       └── index.test.ts              # Public API barrel integration tests (9 tests)
│   ├── documents/                         # Dossier assembly & document generator stub
│   ├── domain/                            # Pure domain types & value objects
│   │   ├── README.md                      # Comprehensive domain package documentation
│   │   ├── package.json                   # Domain manifest (0 external dependencies)
│   │   ├── tsconfig.json                  # TypeScript configuration
│   │   └── src/
│   │       ├── canonical/
│   │       │   ├── canonical-json.ts      # Deterministic RFC 8785-compliant JCS serializer with domain extensions
│   │       │   ├── canonical-json.test.ts # Canonical JSON & RFC 8785 vectors (Appendix E, structures, french, unicode) (31 tests)
│   │       │   ├── sha256.ts              # Pure TypeScript FIPS 180-4 SHA-256 implementation
│   │       │   ├── sha256.test.ts         # NIST vectors & differential testing vs node:crypto (14 tests)
│   │       │   └── index.ts
│   │       ├── errors/
│   │       │   ├── domain-error.ts        # Typed domain error hierarchy
│   │       │   ├── domain-error.test.ts   # Domain error tests (13 tests)
│   │       │   └── index.ts
│   │       ├── identifiers/
│   │       │   ├── branded-ids.ts         # Type-safe nominal UUID identifiers
│   │       │   ├── branded-ids.test.ts    # Branded ID tests (9 tests)
│   │       │   └── index.ts
│   │       ├── money/
│   │       │   ├── currency.ts            # Supported ISO-4217 currencies and runtime-frozen metadata
│   │       │   ├── currency.test.ts       # Currency tests (11 tests)
│   │       │   ├── money.ts               # Immutable Money value object with exact BigInt rational math
│   │       │   ├── money.test.ts          # Money value object tests (49 tests)
│   │       │   └── index.ts
│   │       ├── provenance/
│   │       │   ├── provenance.ts          # Provenance classifications and createProvenanced factory
│   │       │   ├── provenance.test.ts     # Provenance tests (15 tests)
│   │       │   └── index.ts
│   │       ├── properties.test.ts         # Property-based testing with Mulberry32 PRNG (11 tests)
│   │       ├── types.ts                   # ScenarioName, BookFormat, MarketplaceKey, ScenarioParameters, ScenarioTotals
│   │       ├── types.test.ts              # Shared domain enum and scenario contract tests (7 tests)
│   │       ├── index.ts                   # Public domain entrypoint
│   │       └── index.test.ts              # Barrel export and public API integration tests (7 tests)
│   ├── payments/                          # PayPal port & payment state machine stub
│   ├── persistence/                       # Database client & schema migrations stub
│   └── rules/                             # Rule pack loader, schema, and validation
│       ├── README.md                      # Comprehensive rules package documentation
│       ├── package.json                   # Rules manifest (depends only on @nimphy/domain)
│       ├── tsconfig.json                  # TypeScript configuration
│       └── src/
│           ├── errors/
│           │   ├── rule-pack-error.ts     # Domain error subclasses (RULE_PACK_INVALID, RULE_PACK_NOT_FOUND)
│           │   ├── rule-pack-error.test.ts# Error inheritance tests (4 tests)
│           │   └── index.ts
│           ├── hashing/
│           │   ├── content-hash.ts        # Pure canonical SHA-256 content and envelope hashing
│           │   ├── content-hash.test.ts   # Deterministic hashing & tamper-detection tests (5 tests)
│           │   └── index.ts
│           ├── loader/
│           │   ├── fixtures.test.ts       # Fixtures directory integrity tests (6 tests)
│           │   ├── fs-loader.ts           # Filesystem loading & recursive directory scanning
│           │   ├── fs-loader.test.ts      # Filesystem loading tests (6 tests)
│           │   ├── loader.test.ts         # Registry and loader tests (11 tests)
│           │   ├── rule-pack-loader.ts    # In-memory registry with nominal UUID indexing
│           │   ├── selector.ts            # Date-based SemVer selector (selectRulePack, findRulePacks)
│           │   ├── selector.test.ts       # Date boundary, transition, and SemVer tests (13 tests)
│           │   └── index.ts
│           ├── schema/
│           │   ├── semver.ts              # SemVer 2.0.0 parsing, validation, and comparison
│           │   ├── semver.test.ts         # SemVer spec compliance tests (16 tests)
│           │   ├── types.ts               # Core RulePack, policy, and validation types
│           │   ├── validator.ts           # Pure TypeScript schema validator, parsers, and guards
│           │   ├── validator.test.ts      # Exhaustive schema validation tests (31 tests)
│           │   └── index.ts
│           ├── synthetic/
│           │   ├── test-packs.ts          # 4 built-in canonical synthetic test packs
│           │   ├── test-packs.test.ts     # Built-in synthetic test pack verification (6 tests)
│           │   └── index.ts
│           ├── index.ts                   # Public barrel entrypoint
│           └── index.test.ts              # Public API barrel integration tests (8 tests)
├── pnpm-lock.yaml                         # Frozen, reproducible dependency lockfile
├── pnpm-workspace.yaml                    # Monorepo workspace definition (apps/*, packages/*)
├── prompts/
│   ├── step-01.md                         # Canonical STEP-001 implementation prompt archive
│   ├── step-02.md                         # Canonical STEP-002 implementation prompt archive
│   ├── step-03.md                         # Canonical STEP-003 implementation prompt archive (preserved)
│   ├── step-03-correctness-review.md      # Canonical STEP-003 correctness review prompt archive
│   ├── step-04.md                         # Canonical STEP-004 implementation prompt archive
│   ├── step-05.md                         # Canonical STEP-005 implementation prompt archive
│   ├── step-06.md                         # Canonical STEP-006 implementation prompt archive
│   ├── step-07.md                         # Canonical STEP-007 implementation prompt archive
│   └── step-08.md                         # Canonical STEP-008 implementation prompt archive
├── scripts/
│   ├── check-boundaries.mjs               # Standalone architectural boundary & cycle checker
│   ├── check-commit.mjs                   # Conventional commit validator
│   ├── check-docs.mjs                     # Mechanical docs checker
│   ├── eslint-plugin-nimphy.mjs           # Local ESLint flat-config plugin
│   └── setup-hooks.mjs                    # Cross-platform Git hook setup utility
├── tests/
│   ├── boundaries.test.ts                 # Vitest suite for architectural boundaries (17 tests)
│   ├── check-commit.test.ts               # Vitest suite for conventional commits (24 tests)
│   ├── check-docs.test.ts                 # Vitest suite for docs inventory and links (13 tests)
│   └── setup-hooks.test.ts                # Vitest suite for hook setup (4 tests)
├── tsconfig.base.json                     # Shared base TypeScript strict configuration
├── tsconfig.json                          # Root TypeScript project reference and paths
└── vitest.config.ts                       # Workspace test runner configuration (includes V8 coverage)
```

---

## 5. Architecture Decisions & Open Questions

- **ADR-001 (Modular Monolith):** Adopted. Single deployable with isolated workspace packages.
- **ADR-002 (TypeScript Stack):** Adopted with verified pinned versions.
- **ADR-005 (Money as integer minor units; rounding in Rule Packs):** Status: **Accepted** — repository owner approved 2026-11-12. Implemented in `@nimphy/domain` and `@nimphy/calc-engine`. `Money` represents amounts strictly as integer minor units with ISO-4217 currency codes; zero floats; exact BigInt rational arithmetic via `Rational` class; four formal rounding modes (`round_half_up`, `round_half_even`, `round_down`, `round_up`); proportional ebook delivery cost without integer-MB ceiling via `fileSizeMb: string`; two-stage rounding sequence for `per_unit` (gross royalty rounded, fractional cost rounded with same mode, contribution by subtraction) and deferred rounding for `per_total` (unrounded `Rational`s preserved and scaled by $Q$ before separate component rounding in STEP-006 multi-unit aggregation).
- **ADR-006 (Immutable, versioned Rule Packs):** Implemented and verified in `@nimphy/rules`. v1 schema frozen with strict typing, nominal UUIDs, SemVer 2.0.0, calendar date validation (`effective_to > effective_from`), declarative parameter policies (`rounding`, `royalty` with exact decimal string rates `royaltyRateDecimal`, `printCost`, `deliveryCost`, `limits`), pure SHA-256 canonical content hashing, and in-memory registry loader. Synthetic test packs (`TEST_*`) and fixtures established under `fixtures/rules/`.
- **Open Questions Status:**
  - OQ-005: MVP marketplace/format scope (Resolved for synthetic packs in STEP-004: formats ebook, paperback, hardcover; marketplaces `TEST_MARKETPLACE` and `TEST_GLOBAL`).
  - OQ-006: Sourcing of official publisher data (Deferred to future operator ingestion steps; synthetic `TEST_*` data quarantined).
  - OQ-010: Closed (2026-11-26) — visitors may run non-persistent calculations anonymously; sign-in is required before creating/saving persistent cases or accessing user-specific data (see `docs/architecture/02-product-scope-and-requirements.md` §8).
  - OQ-011: Legal data retention requirements for financial records.
  - OQ-013: Project license determination (Pending).
  - OQ-014: Carry-over candidates from predecessor plans recorded.

---

## 6. Completed Work in STEP-003 (Including Correctness Review & Hardening)

1. **Immutable `Money` Value Object (`packages/domain/src/money/money.ts`):**
   - Pure value object storing `amountMinor: number` and `currency: CurrencyCode`.
   - Bounds: strictly within `[Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]`.
   - Rejects non-finite values (`NaN`, `Infinity`, `-Infinity`), non-numeric types, and fractional minor units.
   - Normalizes negative zero (`-0`) to `0`.
   - Immutability enforced via `Object.freeze(this)`.
   - Exact string parsing (`Money.fromDecimal`) converting human-readable decimal strings into minor units without floating-point math.
   - Exact integer multiplication (`multiply(factor: number)` strictly requires `Number.isInteger(factor)`).
   - Exact rational multiplication:
     - `multiplyDecimal(decimalString: string)` parses decimal without floats and performs BigInt integer rational multiplication; rejects fractional minor units with `InvalidMoneyError` (zero silent rounding).
     - `multiplyRatio(numerator, denominator)` performs exact rational scaling via BigInt arithmetic with safe-integer validation.
   - Exact arithmetic (`add`, `subtract`, `negate`, `abs`) with safe-integer overflow guards (`MoneyOverflowError`).
   - Strict currency matching across operations (`CurrencyMismatchError`).
   - Equality (`equals`), comparison (`compare`, `greaterThan`, `lessThan`, etc.), and predicates (`isZero`, `isPositive`, `isNegative`).
   - Deterministic decimal string (`toDecimalString`), symbol formatting (`toFormattedString`), and JSON serialization (`toJSON`).
2. **Approved Currency Codes & Runtime-Frozen Vocabularies (`packages/domain/src/money/currency.ts`):**
   - Explicit approved currency vocabulary: `USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`.
   - Runtime immutability guaranteed via `Object.freeze(SUPPORTED_CURRENCIES)` preventing array mutation in memory.
   - Complete metadata dictionary with variable minor-unit exponents (e.g. 2 for USD, 0 for JPY), symbols, and full names.
   - Unicode code point verification for `$`, `€` (`0x20AC`), `£` (`0xA3`), `CA$`, `A$`, `¥` (`0xA5`).
   - Boundary validation functions: `isSupportedCurrency`, `assertSupportedCurrency`, `parseCurrencyCode`, `getCurrencyMetadata`, `getMinorUnitExponent`.
3. **Canonical Provenance Vocabulary & Factory (`packages/domain/src/provenance/provenance.ts`):**
   - Preserves canonical terms: `user_input`, `official_fact`, `estimate`, `assumption`.
   - Runtime immutability guaranteed via `Object.freeze(PROVENANCE_VALUES)`.
   - Type guards, assertions, and parsers: `isProvenance`, `assertProvenance`, `parseProvenance`.
   - Uncertainty classification: `isUncertain(provenance)` returns true for `estimate` and `assumption` (Principle P-07).
   - `createProvenanced<T>` factory function: validates provenance enum, defensively shallow-copies and freezes `evidenceRefs` (`Object.freeze([...evidenceRefs])`), and freezes the outer envelope while preserving caller-owned generic `value: T`.
4. **Branded Nominal UUID Identifiers (`packages/domain/src/identifiers/branded-ids.ts`):**
   - Compile-time nominal branding via `Branded<string, BrandName>` with a unique symbol.
   - Covers all 12 authorized entity types: `UserId`, `CaseId`, `RevisionId`, `EvidenceId`, `RulePackId`, `RunId`, `MemoId`, `DossierId`, `PricePointId`, `OrderId`, `PaymentEventId`, `EntitlementId`.
   - Validates canonical 128-bit UUID textual layout (`8-4-4-4-12` hex layout, case-insensitive, normalized to lowercase). Direct alignment with PostgreSQL's native `uuid` column type across all versions (v4, v7, nil, synthetic test fixtures).
   - Exposes type guards (`isUserId`, etc.) and specialized parsers (`parseUserId`, etc.).
5. **Typed Domain Error Hierarchy (`packages/domain/src/errors/domain-error.ts`):**
   - Base `DomainError` inheriting from `Error`, setting prototype linkage and exposing `code` and structured `details`.
   - Distinct typed subclasses: `InvalidMoneyError`, `CurrencyMismatchError`, `MoneyOverflowError`, `UnsupportedCurrencyError`, `InvalidProvenanceError`, `InvalidIdentifierError`, `CanonicalSerializationError`.
6. **Deterministic Canonical JSON Serializer (`packages/domain/src/canonical/canonical-json.ts`):**
   - Rejects top-level `undefined`, functions, and symbols with `CanonicalSerializationError`.
   - Converts sparse array holes and `undefined` array elements to `null`, matching `JSON.stringify` and avoiding malformed JSON strings.
   - Evaluates custom `toJSON()` methods on domain entities (e.g. `Money`).
   - Enforces `isPlainObject(obj)` on objects without `toJSON()`, explicitly rejecting `Map`, `Set`, `Date`, `RegExp`, `ArrayBuffer`, and `TypedArray`.
   - Recursively sorts plain object keys lexicographically by UTF-16 code units.
   - Active call-path cycle detection via `activePath = new Set<object>()` with `finally` cleanup: reliably catches cyclic `toJSON()` calls and self-referential structures while correctly supporting Directed Acyclic Graphs (DAGs / diamond references).
7. **Pure SHA-256 Hashing & Differential Cryptography (`packages/domain/src/canonical/sha256.ts`):**
   - Pure TypeScript implementation of FIPS 180-4 SHA-256 with zero external dependencies.
   - Tested against official NIST FIPS 180-4 test vectors.
   - Verified via differential testing against Node.js native `node:crypto` (`crypto.createHash('sha256')`).
   - Hardened `utf8EncodeFallback`: encodes well-formed surrogate pairs to 4 UTF-8 bytes and safely replaces unpaired high or low surrogates with standard Unicode Replacement Character `U+FFFD` (`0xEF, 0xBF, 0xBD`) per WHATWG and RFC 3629.
   - `hashCanonicalJson`: Computes `sha256:<64-hex>` digests used for `inputs_hash`, `results_hash`, and `content_hash`.
8. **Shared Domain Enums & Scenario Types (`packages/domain/src/types.ts`):**
   - `ScenarioName`: `'low' | 'base' | 'high'` (runtime-frozen via `SCENARIO_NAMES`).
   - `BookFormat`: `'ebook' | 'paperback' | 'hardcover'` (runtime-frozen via `BOOK_FORMATS`).
   - `ScenarioParameters`: `units`, `listPriceMinor`, `costVariancePercent`.
   - `ScenarioTotals`: `units`, `revenueMinor`, `grossRoyaltyMinor`, `applicableCostMinor`, `netContributionMinor`, `currency`, `isIllustrative`.
   - Type guards: `isScenarioParameters`, `isScenarioTotals`.
   - Illustrative disclaimer constant: `SCENARIO_DISCLAIMER_TEXT`.
9. **Package Documentation & Public Exports:**
   - Authored and updated `packages/domain/README.md`.
   - Updated `packages/domain/src/index.ts` to export the approved public API including scenario contracts.
   - `packages/domain/src/index.test.ts` and `types.test.ts` verify all root and submodule barrel re-exports.

---

## 7. Completed Work in STEP-004 (Rule Pack Schema and Loader)

1. **Frozen v1 Rule Pack Schema (`packages/rules/src/schema/types.ts`):**
   - Direct 1-to-1 alignment with PostgreSQL `rule_packs` table in doc 06 §3.
   - Core fields: nominal UUID `id`, `packKey`, SemVer `version`, `status` (`'draft' | 'published' | 'retired'`), `marketplace`, `format` (`'ebook' | 'paperback' | 'hardcover'`), `currency` (`USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`), `effectiveFrom`, `effectiveTo` (with `effectiveTo > effectiveFrom` check), `sourceRef`, `sourceRetrievedAt`, declarative `content`, and SHA-256 `contentHash`.
   - Declarative parameter hierarchy (`RulePackContent`):
     - `rounding`: Explicit `mode` (`round_half_up`, `round_half_even`, `round_down`, `round_up`) and `point` (`per_unit`, `per_total`). Silent default rounding is strictly forbidden per ADR-005.
     - `royalty`: Tiered pricing with exact decimal string rates (`royaltyRateDecimal`, e.g. `"0.70"`, `"0.35"`) rather than integer basis points (`rateBps`) or floating-point percentages, preventing floating-point rounding errors and preserving exact rational rate definitions.
     - `printCost`: Base cost and per-page cost in integer minor units; required for physical formats (`paperback`, `hardcover`), forbidden for `ebook`.
     - `deliveryCost`: File distribution cost per megabyte in integer minor units.
     - `limits`: Minimum and maximum list prices (minor units) and page counts (required for physical, null for ebook).
     - `customParameters`: Optional extensibility record for synthetic test parameters.
2. **Pure Schema Validation (`packages/rules/src/schema/validator.ts`):**
   - Zero-dependency schema validation in pure TypeScript.
   - Strict format consistency enforcement: physical formats require print cost and positive page boundaries; ebooks reject print cost and page counts.
   - Exact calendar date verification: `isValidCalendarDate` checks calendar day counts per month, rejecting invalid dates (e.g. `2026-02-29` in non-leap years, `2026-04-31`).
   - Deep immutability: Evaluates `deepFreeze` on the resulting entity, guaranteeing that all levels of the object hierarchy are immutable (`Object.isFrozen`).
3. **SemVer 2.0.0 Specification Compliance (`packages/rules/src/schema/semver.ts`):**
   - Regex validation per official SemVer 2.0.0 specification.
   - Exact precedence comparator (`compareSemver`): compares major, minor, patch, and dot-separated prerelease tags per SemVer 2.0.0 §9–11; ignores build metadata per §10.
4. **Deterministic SHA-256 Content Hashing & RFC 8785 Conformance (`packages/rules/src/hashing/content-hash.ts`):**
   - Computes stable `sha256:<64-hex>` digest from the canonical JSON serialization of `content` via `@nimphy/domain`'s RFC 8785-compliant JCS serializer with domain extensions.
   - Automatic content hash calculation when omitted; validates bit-for-bit equality and rejects tampered content hashes with `CONTENT_HASH_MISMATCH`.
   - Full canonical envelope hashing via `computeRulePackEnvelopeHash`.
   - Verified against RFC 8785 (JCS) test vectors (Appendix E, structures, french, unicode) and UTF-8 surrogate replacements.
5. **Date-Based SemVer Selector (`packages/rules/src/loader/selector.ts`):**
   - `selectRulePack(packs, criteria)` accepts `marketplace`, `format`, `asOf` (string or Date), and optional `status` (defaults to `'published'`).
   - Inclusive range matching: `effectiveFrom <= asOf <= (effectiveTo ?? infinity)`.
   - SemVer descending resolution when versions overlap, with deterministic tie-breaking by `packKey`.
   - Throws `RulePackNotFoundError` (stable code `RULE_PACK_NOT_FOUND`) with full criteria when no pack matches.
6. **In-Memory Registry & Filesystem Loader (`packages/rules/src/loader/`):**
   - `RulePackLoader`: In-memory registry with nominal UUID and `(packKey, version)` indexing.
   - ADR-006 Immutability Enforcement: Overwriting an existing `(packKey, version)` with differing content hash is blocked with `IMMUTABLE_OVERWRITE_FORBIDDEN`. Identical re-registration is idempotent.
   - `loadRulePackFromFile` and `loadRulePacksFromDirectory`: Synchronous loading from disk with recursive directory scanning for `pack.json` files.
7. **Synthetic-Only Rule Pack Fixtures (`fixtures/rules/`):**
   - 4 complete fixture directories created under `fixtures/rules/`:
     - `TEST_EBOOK_STANDARD/1.0.0/` (USD ebook, 3 royalty tiers, delivery fee)
     - `TEST_PAPERBACK_US/1.0.0/` (USD paperback, historical 2025 window, 100 base cost)
     - `TEST_PAPERBACK_US/2.0.0/` (USD paperback, successor 2026 window, 120 base cost)
     - `TEST_HARDCOVER_GLOBAL/1.0.0/` (EUR hardcover, round_down, per_total)

---

## 8. Final Corrective Implementation in STEP-005 (Per-Unit Economics Engine & ADR-005 Acceptance)

1. **Financial Arithmetic Model & Pure Rational Arithmetic (`packages/calc-engine/src/math/rational.ts`):**
   - **Architectural Arithmetic Guarantees:**
     - Fractional financial arithmetic uses exact BigInt rational arithmetic (`Rational`).
     - JavaScript `Number` is permitted for validated safe-integer calculations and boundary checks (e.g. `amountMinor: number`, integer print costs, page counts, limit validation).
     - Financial rounding uses exact integer quotient/remainder logic (`BigInt` integer division and modulo).
     - No fractional floating-point financial arithmetic is used anywhere in financial calculations.
   - Implemented immutable `Rational` number class with arbitrary-precision BigInt arithmetic.
   - Euclid's GCD reduction guarantees canonical lowest terms on construction.
   - Operations: `add()`, `subtract()`, `multiply()`, `divide()`, `negate()`, `abs()`, `compare()`, `equals()`.
   - Exact decimal string parser (`Rational.fromDecimal`) avoids floating-point binary inaccuracies and parses decimal strings without fractional floats.
   - Decimal string formatter (`toDecimalString()`) identifies terminating decimals (prime factors of denominator $\subseteq \{2, 5\}$) and outputs exact strings without floats, while appending `...` to non-terminating decimals.
   - Custom `toJSON()` returning `{ numerator: string, denominator: string, decimalString: string }` ensuring safe canonical serialization without BigInt runtime errors.
2. **Owner-Approved Rounding Semantics (Decision A & ADR-005 Accepted):**
   - Implemented the 4 canonical rounding modes directly on `Rational`:
     - `round_down`: Toward zero / truncation (positive $2.7 \to 2$, negative $-2.7 \to -2$).
     - `round_up`: Away from zero (positive $2.1 \to 3$, negative $-2.1 \to -3$).
     - `round_half_up`: Nearest integer, exact half ties round away from zero ($+2.5 \to +3, -2.5 \to -3$).
     - `round_half_even`: Nearest integer, exact half ties round to nearest even integer ($+2.5 \to +2, +3.5 \to +4, -2.5 \to -2, -3.5 \to -4$).
   - Formally accepted in ADR-005 on 2026-11-12 by repository owner.
3. **Proportional Fractional Ebook Delivery Cost (Decision B):**
   - Public contract: `fileSizeMb: string` (e.g. `"0.1"`, `"0.5"`, `"1"`, `"2.1"`).
   - Validated against `/^\d+(\.\d+)?$/`, length bounded to 50 characters, rejects non-string, empty, zero, negative, NaN, infinity, and scientific notation with `DELIVERY_SIZE_INVALID`.
   - Proportional formula: $\text{deliveryCostMinorExact} = \text{costPerMbMinor} \times \text{Rational}(\text{fileSizeMb})$. No whole-MB ceiling policy.
4. **Rounding Sequence & Points (Decision C):**
   - `per_unit`:
     - Calculate exact gross royalty; round using Rule Pack's `rounding.mode`.
     - Calculate exact production/distribution cost; round fractional cost using the same `rounding.mode`.
     - Subtract rounded cost from rounded royalty to derive net contribution.
     - Return `Money` instances in integer minor units.
   - `per_total` (3-tier distinction):
     1. **Exact rational amounts (authoritative for STEP-006 aggregation):** `exactGrossRoyalty`, `exactApplicableCost`, and `exactNetContribution` remain fully available as unrounded `Rational` BigInt fractions.
     2. **Integer Money amount, when legitimately available:** `applicableCost` is populated with `Money` if the cost is already an exact integer minor unit (e.g. paperback print cost 975 minor units); if fractional, it is `null`.
     3. **Deferred amounts awaiting STEP-006 aggregation:** `grossRoyalty`, `netContribution`, and fractional costs remain `null` so no premature unit-level rounding is implied. STEP-006 aggregates exact components by quantity ($Q \times \text{exactGrossRoyalty}$, $Q \times \text{exactApplicableCost}$) and rounds aggregate royalty and cost separately, exactly once.
5. **Per-Unit Economics Engine (`packages/calc-engine/src/per-unit/per-unit-calc.ts`):**
   - Pure function `calculatePerUnitEconomics(input, rulePack)`.
   - Strict validation: safe integers, list price within Rule Pack limits, currency and format matching, required format inputs (`pages` for print, `fileSizeMb` for ebook), positive page and size bounds.
   - Royalty calculation: locates matching tier, scales list price by exact rational rate fraction.
   - Cost calculation:
     - Print: $\text{baseCostMinor} + \max(0, \text{pages} - \text{pageThreshold}) \times \text{costPerPageMinor}$.
     - Delivery: exact rational multiplication $\text{costPerMbMinor} \times \text{Rational}(\text{fileSizeMb})$.
   - Net contribution: gross royalty minus applicable production/distribution cost.
6. **Deterministic Calculation Trace (`CalculationTrace`):**
   - Discriminated typed steps capturing the entire evaluation lifecycle: input validation, tier selection, exact gross royalty calculation, production cost calculation, rounding operations (recording both royalty and cost rounding), and net contribution.
   - Contains zero timestamps, zero UUIDs, zero random numbers. Serializes deterministically to canonical JSON (`toCanonicalJson`).
7. **Typed Error Hierarchy (`packages/calc-engine/src/errors/calc-error.ts`):**
   - `CalcEngineError` base class extending `DomainError`.
   - Subclasses: `CalcInputValidationError`, `CalcCurrencyMismatchError`, `CalcFormatMismatchError`, `NoMatchingRoyaltyTierError`, `RulePackIncompatibleError`, `CalcOverflowError`.
8. **Architectural Boundary & Build Structure Adherence:**
   - `packages/calc-engine` depends strictly on `@nimphy/domain`.
   - Defines structural interfaces (`CalcRulePack`, etc.) in `packages/calc-engine/src/per-unit/types.ts` matching the frozen v1 Rule Pack contract without importing `@nimphy/rules`.
   - Internal workspace package architecture: `@nimphy/calc-engine` has `"typecheck": "tsc --noEmit"` in its `package.json` and no separate build script. Root `pnpm build` builds `@nimphy/web`. Package emission is validated via `pnpm --filter @nimphy/calc-engine typecheck` and `pnpm typecheck`. The removal of `rootDir` from `packages/calc-engine/tsconfig.json` is required because TypeScript's `rootDir` option forbids source files outside that directory when importing `@nimphy/domain/src` via tsconfig paths.
9. **Hand-Derived Golden Fixtures (`fixtures/calc-engine/golden-per-unit-cases.json`):**
   - 32 independently derived golden fixture cases across all 4 synthetic Rule Packs (evaluated via 33 registered Vitest tests in `golden.test.ts`, including 1 fixture inventory check and 32 case evaluations):
     - 15 Ebook cases (including 4 proportional fractional delivery cases: 0.1 MB, 0.5 MB, 1.25 MB, 2.1 MB).
     - 7 Paperback US v1 cases (including valid $5.00/300 pages negative contribution yielding -352 cents / USD -3.52).
     - 4 Paperback US v2 cases.
     - 6 Hardcover Global v1 cases (EUR, round_down, per_total).
   - Replaced invalid $4.00 paperback calculation with valid $5.00 calculation (Decision D); authoritatively verified actual minimum list price in `TEST_PAPERBACK_US/1.0.0` is $5.00 (`minListPriceMinor: 500`), NOT 450.
   - Verified 5 boundary conditions for paperback minimum list price:
     - $4.00 (400 minor units) = reject (`PRICE_OUT_OF_BOUNDS`)
     - $4.50 (450 minor units) = reject (`PRICE_OUT_OF_BOUNDS`)
     - $4.99 (499 minor units) = reject (`PRICE_OUT_OF_BOUNDS`)
     - $5.00 (500 minor units) = accept (yields USD -3.52 at 300 pages)
     - $5.01 (501 minor units) = accept (yields USD -3.51 at 300 pages)
10. **Exhaustive Testing & 100% Branch Coverage:**
    - 109 passing tests across 6 test files in `packages/calc-engine` (`golden.test.ts` [33: 1 inventory check + 32 case evaluations], `rational.test.ts` [31], `per-unit-calc.test.ts` [31], `calc-error.test.ts` [7], `trace.test.ts` [4], `index.test.ts` [3]).
    - Full monorepo test suite stands at **439 passing tests across 31 test files** (0 failures).
    - Coverage:
      - `packages/calc-engine`: **100% Statements (342/342), 100% Branches (99/99), 100% Functions (25/25), 100% Lines (342/342)**.
      - Entire repository: **99.93% Statements (2442/2444), 99.23% Branches (789/795), 100% Functions (151/151), 99.93% Lines (2442/2444)**.
11. **Versioning Invariants:**
    - **Calculation Engine Reproducibility Versioning:** `@nimphy/calc-engine` package version `0.1.0`, `CALC_ENGINE_MODULE_VERSION = '0.1.0'`, and `CalculationTrace.engineVersion = '0.1.0'`. These pin the deterministic financial calculation engine module and trace schema for reproducible calculation replay.
    - **Architecture Specification Versioning:** `0.4.0`. This tracks repository-wide architecture specifications and roadmap progression across milestones (Phase 1).

---

## 9. Completed Work in STEP-006 (Engine: Scenarios and Totals)

1. **Multi-Unit Scenario Aggregation Contracts (Accepted ADR-005):**
   - **`per_total` Aggregation:**
     - Scales exact rational per-unit royalty and varied applicable cost by integer quantity $Q$:
       $$\text{exactTotalRoyalty} = \text{exactGrossRoyalty} \times Q$$
       $$\text{exactTotalCost} = \text{exactApplicableCostVaried} \times Q$$
     - Rounds aggregate royalty and cost independently, exactly once, using the Rule Pack's declared `rounding.mode`:
       $$\text{totalRoyalty} = \text{round}(\text{exactTotalRoyalty}, \text{mode})$$
       $$\text{totalCost} = \text{round}(\text{exactTotalCost}, \text{mode})$$
     - Derives total contribution by subtraction after rounding:
       $$\text{totalContribution} = \text{totalRoyalty} - \text{totalCost}$$
     - Proves and tests that separate component rounding guarantees ledger consistency and prevents off-by-one balance sheet errors.
   - **`per_unit` Aggregation:**
     - Multiplies already-rounded integer minor-unit per-unit royalty and applicable cost by integer quantity $Q$:
       $$\text{totalRoyalty} = R_{\text{unit}} \times Q, \quad \text{totalCost} = C_{\text{unit}} \times Q$$
     - Derives total contribution by subtraction without secondary rounding.
   - **Mathematical Divergence Verification:**
     - Tested and documented mathematical divergence on fractional minor-unit royalties and delivery costs.
2. **Scenario Parameter Modeling & Cost Variance (FR-006):**
   - Independent parameterization of `low`, `base`, and `high` scenarios by:
     - `units`: Units sold (non-negative safe integer).
     - `listPriceMinor`: Minor-unit list price within Rule Pack limits.
     - `costVariancePercent`: Exact decimal string representing percentage variance on Rule Pack per-unit production/distribution cost.
   - Cost variance multiplier formula:
     $$M = \frac{100 + \text{costVariancePercent}}{100} = 1 + \frac{\text{costVariancePercent}}{100}$$
     $$\text{exactApplicableCostVaried} = \text{exactApplicableCost} \times M$$
   - Enforces bounds $\text{costVariancePercent} \ge -100\%$ with `CalcInputValidationError`.
   - Public contract strictly mandates exact decimal string `costVariancePercent?: string`; rejects JSON numbers, explicit null, empty, malformed, and scientific notation strings; omitted values default to `"0"`.
3. **Scenario Independence & Monotonic Ordering Evaluation:**
   - Pure function `calculateTriadScenarios(input, rulePack)` evaluates each scenario independently from its own inputs.
   - Pure function `evaluateScenarioOrdering(triad)` evaluates whether:
     $$\text{low.totalContribution} \le \text{base.totalContribution} \le \text{high.totalContribution}$$
   - Faithfully preserves user input parameters and calculated values; never silently reorders scenarios.
4. **Boundary & Overflow Protection (ADR-005 Compliant):**
   - Handled zero units sold ($Q = 0$) producing exact zero financial totals while preserving per-unit economics and audit trace.
   - Pre-computation guard on retail revenue: $\text{listPriceMinor} \times Q \le \text{MAX\_SAFE\_INTEGER}$ via BigInt bounds.
   - **For `per_total`:** Preserves exact adjusted per-unit cost as an unaggregated Rational without premature safe integer rejection. Scales by $Q$ using Rational arithmetic, rounds aggregate cost once, and validates resulting rounded aggregate Money against both safe-integer bounds. When $Q = 0$, aggregate cost is exactly zero and succeeds without error. Raises `CalcOverflowError` only when the monetary result being materialized exceeds the supported range.
   - **For `per_unit`:** Retains separate checks for rounded per-unit Money (`roundedUnitCostBig` against `MAX_SAFE_INTEGER`) and aggregate Money ($\text{unitCostMinor} \times Q$ against `MAX_SAFE_INTEGER`).
5. **Deterministic Calculation Trace, Deep Immutability & Illustrative Disclaimers (P-04, P-07):**
   - Detailed `ScenarioCalculationTrace` capturing engine version, rule pack reference, input parameters, per-unit summary, aggregation parameters, intermediate rational fractions, and rounding operations.
   - Zero timestamps, zero random identifiers; serializes to bit-for-bit identical canonical JSON across repeated runs.
   - Deep runtime immutability: all results, scenario totals, traces, trace steps, and rounding-operation entries are recursively frozen (`Object.isFrozen`). Mutation attempts fail with `TypeError` in strict mode.
   - Enforces `isIllustrative: true` and `disclaimer: SCENARIO_DISCLAIMER_TEXT` on both single-scenario and triad calculation results.
   - Domain contract reconciliation: `ScenarioParameters` represents the self-contained entity requiring `scenarioName`, while `SingleScenarioInput` extends it directly. `ScenarioParametersInput` in `CaseScenariosInput` permits optional `scenarioName` where triad record keys (`low`, `base`, `high`) govern naming responsibility.
6. **Hand-Derived Scenario Golden Fixtures (`fixtures/calc-engine/golden-scenario-cases.json`):**
   - 25 hand-derived golden scenario cases across all 4 synthetic Rule Packs:
     - 10 Ebook cases (including zero units, proportional delivery fees, and cost variance).
     - 6 Paperback US v1 cases (including negative contribution scenarios and high unit volumes).
     - 4 Paperback US v2 cases (successor pricing window with 120 base cost).
     - 5 Hardcover Global v1 cases (EUR currency, `round_down`, `per_total` aggregation).
7. **Exhaustive Testing & 100% Branch Coverage:**
   - 82 executed tests across 5 test files in `packages/calc-engine/src/scenarios/` (52 source-level test declarations):
     - `scenario-calc.test.ts`: 39 executed tests (across 33 source declarations, including 8 parameterized rounding tests across 4 rounding modes for both `per_unit` and `per_total`, plus 5 monetary integrity boundary tests) covering validation, strict whitespace rejection (`" 10 "`, `"\t10"`), safe-integer overflows, zero units, deep freezing of steps/rounding operations, rational overflow precision regression, per_total zero-unit regression, and README example parity.
     - `golden-scenarios.test.ts`: 26 executed tests (across 2 source declarations) verifying fixture parity against 25 golden cases.
     - `per-total-regression.test.ts`: 7 executed tests (7 source declarations) demonstrating ADR-005 divergence, separate component rounding, 4-mode rounding, and ADR-005 overflow contract enforcement.
     - `properties.test.ts`: 6 executed tests (6 source declarations) property-based suites with Mulberry32 PRNG.
     - `determinism.test.ts`: 4 executed tests (4 source declarations) determinism and canonical JSON equality tests.
   - Added tests in `@nimphy/domain/src/types.test.ts` and in `index.test.ts`.
   - Added 7 focused tests in `packages/calc-engine/src/per-unit/per-unit-calc.test.ts` (suite expanded from 31 to 38 tests) verifying Check A, Check B, Check C, boundary conditions, and deferred Money construction.
   - Total `@nimphy/calc-engine`: 202 tests across 11 test files (all 202 passing).
   - Coverage Exclusion Clarification: No production source module is excluded through `vitest.config.ts`. Exclusions in `vitest.config.ts` are strictly limited to test suites (`**/*.test.ts`) and pure type definition files (`packages/calc-engine/src/per-unit/types.ts` and `packages/calc-engine/src/scenarios/types.ts`) with zero runtime code, zero functions, and zero executable statements. In production code, two defensive overflow-guard blocks in `packages/calc-engine/src/scenarios/scenario-calc.ts` (guarding aggregate net contribution calculations against safe-integer overflow for both `per_total` and `per_unit`) are explicitly excluded through V8 annotations (`/* v8 ignore start */ ... /* v8 ignore stop */`). Both guards are mathematically unreachable because prior checks bound the respective non-negative royalty and cost aggregates ($0 \le R, C \le \text{MAX\_SAFE\_INTEGER}$), ensuring $R - C \in [-\text{MAX\_SAFE\_INTEGER}, \text{MAX\_SAFE\_INTEGER}]$, which strictly lies within safe-integer bounds. Reported 100% coverage refers to instrumented executable code and does not include those ignored branches. 100% instrumented branch coverage is verified across all instrumented production code.
   - Coverage Reconciliation & Verified Production Metrics:
     - `packages/calc-engine` (Current STEP-006 Measured): **100% Statements (1,369/1,369), 100% instrumented Branches (354/354), 100% Functions (39/39), 100% Lines (1,369/1,369)** across all 9 production modules.
     - Historical & Interim Metric Reconciliation:
       - `342/342` stmts was a historical STEP-005 metric measuring the per-unit economics engine alone prior to multi-unit scenario calculation and totals modeling.
       - `536/536` was an unverified interim estimate, not a measured coverage result.
       - Neither `342/342` nor `536/536` represents verified STEP-006 current coverage.
     - Entire monorepo (Current Measured): **99.94% Statements (3,511/3,513), 99.36% Branches (1,094/1,101), 100% Functions (167/167), 99.94% Lines (3,511/3,513)** (threshold: 95%).
8. **Supporting Overflow-Safety & Arithmetic Corrections in `per-unit-calc.ts`:**
   - In support of the STEP-006 scenario aggregation contract and end-to-end safe integer guarantees, `packages/calc-engine/src/per-unit/per-unit-calc.ts` was audited and updated with supporting functional calculation refinements:
     - **Check A (Rounded Production Cost Overflow):** Explicitly validates `roundedCostBig` against `[Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER]` before casting to `Number` and constructing `Money.of`, raising typed `CalcOverflowError` if exceeded.
     - **Check B (Integer Production Cost Overflow):** Explicitly validates `exactCostBig` against safe-integer bounds for exact integer per-unit costs, raising typed `CalcOverflowError` if exceeded.
     - **Check C (BigInt Net Contribution Calculation):** Replaced `grossRoyaltyMoney.subtract(applicableCostMoney)` with exact BigInt subtraction `roundedGrossBig - BigInt(finalCostMinor)` followed by safe-integer range validation and `Money.of(netContributionMinor, currency)`. Guarantees typed `CalcOverflowError` rather than domain `MoneyOverflowError` on overflow, and preserves exact arithmetic for all valid inputs.
     - **Removal of Premature Delivery Cost Check:** Removed the legacy pre-rounding check on `exactApplicableCost.numerator > MAX_SAFE_INTEGER` in delivery cost, aligning delivery cost with gross royalty and print cost. This allows exact rational costs to be preserved under `per_total` without premature rejection.
     - **Deferred Money Construction under `per_total`:** When `roundingPolicy.point === 'per_total'`, if exact integer per-unit cost exceeds `Number.MAX_SAFE_INTEGER`, `applicableCostMoney` and `costBreakdown.totalCostMinor` are set to `null` rather than attempting unsafe `Money.of` materialization, while preserving the exact rational cost in `exactApplicableCost`. This enables scenario aggregation to scale the exact rational by quantity $Q$ (succeeding with zero aggregate cost when $Q = 0$, and throwing `CalcOverflowError` when aggregate cost overflows).
9. **Package Documentation & Public Exports:**
   - Authored `packages/calc-engine/README.md` providing architectural principles, ADR-005 aggregation contracts, mathematical formulations, and API reference.
   - Re-exported scenario calculation functions from `@nimphy/calc-engine` and scenario domain types from `@nimphy/domain`.

---

## 10. Completed Work in STEP-007 (Engine: Break-Even)

1. **Pure Financial Calculation Engine Module (`packages/calc-engine/src/break-even/`):**
   - Pure function `calculateBreakEven(input: BreakEvenInput, rulePack: CalcRulePack): BreakEvenResult`.
   - Zero I/O, zero network, zero AI imports, zero clocks/randomness (Principle P-01: Deterministic core, probabilistic edge).
   - Operates strictly in minor monetary units and exact BigInt rational numbers; zero floating-point arithmetic.
2. **Five Mandatory Financial-Contract Invariants (Resolved & Documented):**
   - **Contract A (Fixed-Cost Input Contract):** `fixedCost: Money` passed explicitly as a standalone argument within `BreakEvenInput`. Fixed cost is NOT added to `ScenarioParameters`, `ScenarioTotals`, the Rule Pack schema, or database schemas.
   - **Contract B (Unit-Contribution Semantics):** Baseline unit economics derived under the Rule Pack via `calculatePerUnitEconomics(input, rulePack)`, scaled by cost variance multiplier $M = 1 + \text{costVariancePercent} / 100$. Unit contribution is NEVER derived by dividing scenario totals by quantity, preserving precision for zero-quantity scenarios and preventing distortion under `per_total`.
   - **Contract C (`per_unit` vs `per_total` Interaction):** Under `per_unit`, unit contribution uses already-rounded integer minor units ($R_{\text{unit}} - C_{\text{unit}}$). Under `per_total`, exact rational differences ($\text{exactGrossRoyalty} - \text{exactApplicableCostVaried}$) are preserved. In both cases, exact BigInt ceiling division:
     $Q_{\text{be}} = \left\lceil \frac{\text{FixedCost}}{\text{ExactUnitContribution}} \right\rceil$
     evaluates the formula-defined quantity required by the roadmap. The documentation explicitly distinguishes this formula-defined quantity from the minimum quantity that covers fixed cost under independently rounded aggregate ledger components. For non-negative aggregate amounts and integer fixed costs, `round_half_up`, `round_down`, and `round_up` preserve the integer-shift property ($\text{round}(x + F) = \text{round}(x) + F$) needed for the coverage argument. `round_half_even` is the demonstrated exception because tie-breaking depends on the parity of the integer part, which can flip under an odd integer fixed cost (e.g., exact royalty 2.5, exact cost 1.5, contribution 1.0, fixed cost 1, $Q_{\text{be}}=1$, but rounded ledger contribution is 0). `round_down` is not classified as an unsafe mode based on this counterexample, nor is disallowing it recommended without a valid independent counterexample. The current schema permits all four rounding modes with `per_total`, and universal ledger coverage across all possible configurations is not claimed unless formally established.
   - **Contract D (Break-Even Revenue Definition):** Approved definition $\text{Revenue}_{\text{be}} = \text{listPriceMinor} \times Q_{\text{be}}$ as `Money`. Precise semantic meaning: gross retail sales revenue at the whole-unit, formula-defined break-even threshold (not author royalty income, publisher proceeds, or net profit), consistent with the existing scenario engine's revenue calculation.
   - **Contract E (Explicit Unreachable Result Contract):** Discriminated union on `reachable: boolean`. When `reachable: false`, `reason` is `'ZERO_CONTRIBUTION' | 'NEGATIVE_CONTRIBUTION'` and `units` and `revenue` fields are completely omitted from the type contract (preventing misleading zero-unit break-even representations or fabricated monetary values).
3. **Zero Fixed-Cost and Boundary Semantics:**
   - When $F = 0$ and $U > 0$, break-even is reachable with $Q_{\text{be}} = 0$ units and $\text{Revenue}_{\text{be}} = \$0.00$.
   - When $F = 0$ and $U \le 0$, break-even remains explicitly unreachable (`ZERO_CONTRIBUTION` or `NEGATIVE_CONTRIBUTION`).
4. **Safe-Integer Arithmetic & Overflow Protection:**
   - All ceiling arithmetic executed using native `BigInt` integer division and remainder.
   - Exact pre-materialization guards against safe-integer overflow on units ($Q_{\text{be}} > \text{Number.MAX\_SAFE\_INTEGER}$) and revenue ($\text{listPriceMinor} \times Q_{\text{be}} > \text{Number.MAX\_SAFE\_INTEGER}$), raising typed `CalcOverflowError`.
5. **Deterministic Calculation Trace & Deep Immutability:**
   - `BreakEvenCalculationTrace` records input validation, unit economics, cost variance scaling, ceiling division, and result derivation.
   - Bit-for-bit canonical JSON reproducibility (`toCanonicalJson`).
   - Deep recursive freezing (`deepFreeze`) on all results, traces, and trace steps.
6. **Hand-Derived Golden Fixtures (`fixtures/calc-engine/golden-break-even-cases.json`):**
   - 21 independently hand-derived golden fixture cases across all 4 synthetic Rule Packs:
     - 7 Ebook cases (USD, zero fixed cost, fractional delivery fees, positive variance, negative contribution).
     - 5 Paperback US v1 cases (USD, negative contribution, high fixed cost, whole-dollar pricing).
     - 4 Paperback US v2 cases (USD, successor cost window, fractional contribution, positive cost variance).
     - 5 Hardcover Global v1 cases (EUR, `round_down`, `per_total`, exact rational contribution, zero fixed cost).
7. **Exhaustive Testing & 100% Branch Coverage:**
   - Precise breakdown of tests added in STEP-007:
     - 26 break-even calculation tests (`break-even-calc.test.ts`: comprehensive unit, boundary, zero fixed-cost, overflow, and trace tests).
     - 22 golden break-even tests (`golden-break-even.test.ts`: 1 inventory check + 21 golden case parity verifications).
     - 5 break-even property tests (`properties.test.ts`: property-based suites with Mulberry32 PRNG for monotonicity, threshold coverage, optimality, determinism, and revenue consistency).
     - 1 newly added README barrel-verification test (`index.test.ts`: static compile-time and runtime verification of README break-even example).
   - That is 53 break-even-specific tests plus one new barrel-verification test. The reported overall totals remain 256 calc-engine tests and 589 monorepo tests.
   - Package total: 256 tests across 14 test files in `@nimphy/calc-engine`.
   - Monorepo total: 589 tests across 39 test files.
   - 100% Statement, 100% instrumented Branch, 100% Function, 100% Line coverage maintained in `@nimphy/calc-engine`.

---

## 11. Completed Work in STEP-008 (Engine: Sensitivity Analysis)

1. **Pure Financial Calculation Engine Module (`packages/calc-engine/src/sensitivity/`):**
   - Pure function `calculateSensitivity(input: SensitivityAnalysisInput, rulePack: CalcRulePack): SensitivityAnalysisResult`.
   - Zero I/O, zero network, zero AI imports, zero clocks/randomness (Principle P-01: Deterministic core, probabilistic edge).
   - Reuses `calculateSingleScenario` for all financial totals; preserves exact rational arithmetic and ADR-005 aggregation semantics without formula duplication.
2. **Declared Sensitivity Driver Allow-List (FR-006 / FR-008):**
   - Strictly bounded to FR-006 scenario parameters: `'units'`, `'listPriceMinor'`, `'costVariancePercent'`.
   - Rejects unapproved structural dimensions (format, pages, currency, marketplace) with typed `CalcInputValidationError`.
   - Rejects duplicate drivers or empty driver lists.
   - Enforces domain-appropriate perturbation representations:
     - `units`: positive safe integer.
     - `listPriceMinor`: positive safe integer in minor currency units.
     - `costVariancePercent`: positive exact decimal string ($\le 50$ characters, rejecting empty or excessively long inputs before rational parsing).
3. **One-at-a-Time Perturbation Model:**
   - Evaluates a valid baseline scenario via `calculateSingleScenario`.
   - For each driver $D_i$ with perturbation $\Delta_i$, computes lower ($D_i - \Delta_i$) and upper ($D_i + \Delta_i$) scenarios.
   - Unchanged scenario parameters are strictly preserved across evaluations.
   - Exact decimal string arithmetic for cost variance perturbations via `Rational.fromDecimalString()`, guaranteeing zero IEEE 754 floating-point drift.
4. **Strict Boundary Handling & Fail-Closed Validation:**
   - Perturbed inputs are never silently clamped to boundaries or replaced.
   - Out-of-bounds perturbations (negative units $< 0$, list price outside Rule Pack floor/ceiling, cost variance $< -100\%$, arithmetic overflow $> \text{MAX\_SAFE\_INTEGER}$) fail explicitly with `CalcInputValidationError` or `CalcOverflowError`.
5. **Primary Metric, Impact Score, and Deterministic Ranking:**
   - Primary sensitivity metric is **total scenario net contribution** in integer minor currency units.
   - For each driver $D_i$:
     $$\Delta_i^- = \text{Contribution}_i^- - \text{Contribution}_{\text{base}}$$
     $$\Delta_i^+ = \text{Contribution}_i^+ - \text{Contribution}_{\text{base}}$$
     $$I_i = \max(|\Delta_i^-|, |\Delta_i^+|)$$
   - Deterministic ranking:
     1. Primary: Impact score $I_i$ descending.
     2. Secondary (Deterministic Tie-Break): Driver identifier ascending via UTF-16 code-point order (`costVariancePercent` < `listPriceMinor` < `units`).
   - Ranking is completely invariant to driver input order.
6. **Deterministic Canonical Audit Trace & Deep Immutability:**
   - `SensitivityCalculationTrace` records engine version, rule pack reference and hash, baseline summary, driver configurations, lower/upper scenario runs with deltas, impact scores, and tie-breaking decisions.
   - Bit-for-bit canonical JSON reproducibility (`toCanonicalJson`); zero timestamps, zero random UUIDs.
   - Deep recursive freezing (`deepFreeze`) on all returned result objects, driver result arrays, scenario summaries, and trace trees.
   - Driver objects are cloned before inclusion in `declaredDrivers` (`input.drivers.map((driver) => ({ ...driver }))`) to preserve caller object ownership and prevent freezing caller-owned inputs.
7. **Hand-Derived Golden Fixtures (`fixtures/calc-engine/golden-sensitivity-cases.json`):**
   - 21 independently hand-derived golden fixture cases across all 4 synthetic Rule Packs:
     - 7 Ebook cases (USD, delivery fee variations, price sensitivity, volume sensitivity).
     - 5 Paperback US v1 cases (USD, wholesale print cost sensitivity, tie-breaking, asymmetric impacts).
     - 4 Paperback US v2 cases (USD, successor cost window, fractional contribution sensitivities).
     - 5 Hardcover Global v1 cases (EUR, `round_down`, `per_total` exact rational contribution sensitivities).
8. **Exhaustive Testing & 100% Branch Coverage:**
   - 65 sensitivity-specific tests plus 1 updated barrel integration test:
     - 39 sensitivity calculation unit tests (`sensitivity-calc.test.ts`: validation, decimal length boundaries, caller object immutability, boundaries, overflow, analytic sign checks, tie-break invariants, immutability).
     - 22 golden sensitivity tests (`golden-sensitivity.test.ts`: 1 inventory check + 21 golden case parity verifications).
     - 4 sensitivity property tests (`properties.test.ts`: Mulberry32 PRNG suites for determinism, parameter preservation, monotonic ranking, and scenario parity).
     - 1 updated README barrel integration test in `index.test.ts`.
   - Package total: 322 tests across 17 test files in `@nimphy/calc-engine`.
   - Monorepo total: 655 tests across 42 test files.
   - 100% Statement, 100% Branch, 100% Function, and 100% Line coverage maintained across `packages/calc-engine`.
   - Automated CI workflow `.github/workflows/ci.yml` upgraded to execute `pnpm test:coverage` to enforce coverage thresholds in remote verification.

---

---

## 11. STEP-009 — Independent Differential Reference Check & Mutation Testing

### A. Architectural & Verification Decisions

1. **Strictly Independent Reference Oracle (`tests/differential/reference-oracle/`):**

   - Independent arbitrary-precision rational arithmetic class `RefRational` based on native JavaScript `BigInt` fractions with Euclidean greatest common divisor reduction.
   - Independent calculation engine `RefOracle` deriving per-unit economics, scenario totals, break-even analysis, sensitivity rankings, and triad scenarios without importing or calling any module, function, or helper from `packages/calc-engine`.
   - Independent implementation of all 4 rounding modes: `round_half_up` (nearest integer, exact ties away from zero), `round_half_even` (nearest integer, exact ties to nearest even integer), `round_down` (signed truncation toward zero, matching integer division `n / d`), and `round_up` (signed rounding away from zero).
   - Independent implementation of both aggregation points: `per_unit` and `per_total`.
   - Accurate print-cost formula with threshold: $\text{cost} = (\text{baseCostMinor} + \max(0, \text{pages} - \text{pageThreshold}) \times \text{costPerPageMinor}) \times (1 + \text{variance} / 100)$.
   - Fully test-only; zero exports from production barrels and zero production runtime dependencies.

2. **Deterministic Differential Test Suite (1,024 Generated Vectors):**

   - Implemented in `tests/differential/differential.test.ts`.
   - Driven by seeded Mulberry32 pseudo-random number generator (seed `0x57e9009` / `92180489`) for 100% deterministic, cross-platform reproducibility.
   - Evaluates all 32 configuration permutations: 4 synthetic Rule Packs (`TEST_EBOOK_STANDARD@1.0.0`, `TEST_PAPERBACK_US@1.0.0`, `TEST_PAPERBACK_US@2.0.0`, `TEST_HARDCOVER_GLOBAL@1.0.0`) $\times$ 4 rounding modes $\times$ 2 aggregation points.
   - Generates 32 distinct vectors per configuration (1,024 vectors total), exercising 5,120 full calculation comparisons across per-unit economics, scenario totals, break-even, sensitivity analysis, and triad scenarios.
   - Compares all overlapping exact rational fields: per-unit exact gross royalty, applicable cost, and net contribution; single-scenario exact total royalty, total cost, and total contribution fractions; break-even exact unit contribution fractions and unreachable reason codes; sensitivity baseline/perturbed revenues and contributions, revenue deltas, contribution deltas, impact scores, and rankings; triad scenarios low/base/high revenue, royalty, cost, contribution, total metrics, and ordering classifications.
   - Explicit edge-case matrix covering positive, zero, and negative unit contribution (including `ZERO_CONTRIBUTION` break-even reason), safe-integer boundary conditions near `Number.MAX_SAFE_INTEGER`, 3-way sensitivity driver ranking ties with deterministic UTF-16 code-point order, perturbation limits (zero units, min/max list prices, -100% cost variance), non-monotonic triad inputs, and active driver coverage assertions.
   - Cross-check result: **Zero unexplained financial drift** between reference oracle and production engine.

3. **Hand-Derived Reference Checkpoints (`fixtures/calc-engine/reference-checkpoints.json`):**

   - 14 hand-calculated reference checkpoints with recorded mathematical derivations from first principles.
   - Covers half-cent tie behavior under `round_half_up`, `round_half_even` (to even and to odd), `round_down` (signed truncation toward zero), `round_up` (signed away from zero), fractional delivery aggregation under `per_total`, exact vs ceiling break-even, negative contribution unreachable break-even, multi-driver sensitivity ranking, exactly zero unit contribution break-even (`ZERO_CONTRIBUTION`), 3-way sensitivity ranking tie with deterministic UTF-16 tie-breaking, triad scenarios with monotonic ordering, and safe-integer boundary near `Number.MAX_SAFE_INTEGER`.
   - Verified against both reference oracle and production engine in `tests/differential/checkpoints.test.ts`.

4. **Reproducible Mutation Testing Setup:**
   - Established using StrykerJS (`@stryker-mutator/core@10.1.1`, `@stryker-mutator/vitest-runner@10.1.1`).
   - Configured via `stryker.calc-engine.config.mjs` and focused runner `vitest.calc-engine.config.ts`.
   - Mutates all 5 calculation source files in `packages/calc-engine/src` (`math/rational.ts`, `per-unit/per-unit-calc.ts`, `scenarios/scenario-calc.ts`, `break-even/break-even-calc.ts`, `sensitivity/sensitivity-calc.ts`) while excluding test, type, and error files.
   - Broad mutation exclusions removed: No global mutation exclusions (such as `StringLiteral` or `BlockStatement`) to ensure all meaningful syntax and AST mutation classes participate.
   - Focused runner includes both calculation engine suites (`packages/calc-engine/src/**/*.test.ts`) and independent differential reference suites (`tests/differential/**/*.test.ts`).
   - Property-test exclusion rationale: Generative property-based test files (`packages/calc-engine/src/**/properties.test.ts`, specifically `scenarios/properties.test.ts`, `break-even/properties.test.ts`, and `sensitivity/properties.test.ts`) are excluded from the focused mutation run because each test executes multi-iteration pseudo-random loops (hundreds of iterations per test), which across thousands of mutated AST nodes would introduce prohibitive runtime overhead and timeout risks without adding mutant-killing precision over deterministic tests.
   - Complementary deterministic coverage: Complementary verification is provided by the deterministic differential reference suite (`tests/differential/differential.test.ts` evaluating 1,024 vectors across 32 configuration permutations with Mulberry32 PRNG seed `0x57e9009` in normal runs, alongside 32 vectors in focused Stryker runs, plus edge-case matrix) and reference checkpoints (`tests/differential/checkpoints.test.ts` evaluating 14 hand-derived rational arithmetic checkpoints against the independent `RefOracle`), in combination with deterministic unit, boundary, error, and golden fixture suites (`fixtures/calc-engine/golden-*.json`).
   - Property tests retained in CI: Excluding property tests from focused Stryker mutation testing does not mean they are excluded from ordinary CI or the normal test suite; they remain fully active in `pnpm test`, `pnpm test:coverage`, and the CI workflow. Differential tests provide independent cross-implementation parity for specific calculations and do not replace property-based testing.
   - Mutation run status & executed baseline metrics: StrykerJS evaluated 1,728 generated mutants across the 5 calculation source files in 114m 54s (reported) with zero compilation or runtime errors. Of the 1,728 generated mutants, 1 static mutant in `per-unit-calc.ts` was ignored per `ignoreStatic: true`, yielding 1,727 score-eligible mutants. Baseline results: 1,204 killed, 72 timed out (intentional non-terminating mutations in GCD, factorization, and long division loops alongside test runner duration timeouts under high test volumes), 443 survived, 8 no coverage (defensive overflow blocks); overall mutation score: 73.89% (74.23% covered). Per-unit file: 420 generated mutants (1 ignored static, 419 score-eligible; 75.18% score). The completed baseline historically executed with `incremental: false`; for future runs, `stryker.calc-engine.config.mjs` has been updated with `incremental: true` and `incrementalFile: 'reports/stryker-step-09-completion.json'`. The historical baseline of 73.89% reflects the test suite prior to regression tests; all metrics are preserved without rewriting. Comprehensive audit of all 443 surviving mutants reclassified them into the six canonical categories and itemized each mutant in the untracked, non-ignored working-tree inventory `learning/notes/step-09-survivor-inventory.md` (and mirrored in `reports/mutation/survivor-inventory.md`): genuine assertion gaps (17 mutants: 11 triad ordering [1383, 1385, 1386, 1389, 1394, 1395, 1398, 1418, 1426, 1427, 1430], 2 sensitivity tie metadata [1815, 1817], 4 rational equality [411, 413, 414, 416]; all 17 remain recorded as Survived in the historical Stryker JSON and were confirmed killed through post-baseline regression verification rather than a new Stryker run, strictly preserving historical JSON metrics), behaviorally equivalent mutations (12 mutants: 7 rational identities, 1 duplicate-free driver sorting invariant, 4 zero-variance fast paths), unreachable under accepted input contracts (67 mutants: defensive safe-integer bounds mathematically verified with module-by-module reachable ranges for per-unit, single scenario, triad scenarios, break-even, and sensitivity, distinguishing exact-boundary acceptance at `listPriceMinor = 1` and `units = MAX_SAFE_INTEGER`, overflow rejection via `CalcOverflowError`, and near-boundary coverage in CHK-014 / CP-013), trace or metadata-only behavior (31 mutants), validation/defensive boundary behavior (316 mutants), and potentially meaningful financial or public-result behavior (0 mutants). Reports are preserved in `reports/mutation/` (`mutation.json`, `mutation.html`, `survivor-inventory.md`) and working-tree documentation `learning/notes/step-09-survivor-inventory.md`.
   - Target score policy: preserved as **OPEN** (`thresholds.break: null`) per `docs/architecture/12-testing-and-ai-evaluation.md` §3.10.
   - Dedicated script: `pnpm test:mutation:calc-engine`.

---

## 12. STEP-010 — Database Foundation

### A. Architectural & Implementation Decisions

1. **Approved Plain-SQL Migrations & Custom Runner (ADR-015 Option A):**

   - Numbered, forward-only plain-SQL migrations established in `packages/persistence/migrations/001_initial_schema.sql`.
   - Lightweight TypeScript migration runner (`packages/persistence/src/migrations/runner.ts`) and CLI (`scripts/db-migrate.mjs`).
   - Pinned `pg@8.23.1` and `@types/pg@8.23.1` (verified Node.js 24 LTS compatibility).
   - Dedicated metadata schema and table: `nimphy_meta.schema_migrations` tracking version, name, LF-normalized SHA-256 checksum, and applied timestamp.
   - Concurrency protection: Single-connection advisory lock `pg_advisory_lock(481927, 391823)` acquired before schema inspection and released on both success and error.
   - Tamper and version integrity: Fails closed if previously applied migration checksums differ from disk, or if the database contains unexpected future versions.
   - Transactional DDL: Each migration executes in an isolated transaction (`BEGIN ... COMMIT / ROLLBACK`) with credential sanitization on error logs.

2. **Exactly Seven Domain Tables in Migration 001:**

   - `app_users`: UUID PK (`gen_random_uuid()`), `idp_subject`, `email`, status enum (`active`, `pending_deletion`, `deleted`), purge tracking, tombstone CHECK constraint, partial unique index.
   - `business_cases`: UUID PK, `user_id` FK (`ON DELETE CASCADE`), title length CHECK (1–200 chars), status enum (`active`, `archived`, `pending_deletion`), user/update composite index, pending-deletion index.
   - `case_revisions`: UUID PK, `case_id` FK (`ON DELETE CASCADE`), positive `revision_no`, `inputs jsonb`, schema version, `inputs_hash`, unique `(case_id, revision_no)`.
   - `evidence_items`: UUID PK, `revision_id` FK (`ON DELETE CASCADE`), provenance enum, kind enum, summary length limit ($\le 2000$), `source_ref` stored text.
   - `rule_packs`: UUID PK, `pack_key`, SemVer `version`, dates, `content jsonb`, `content_hash`, status enum, unique `(pack_key, version)`.
   - `calculation_runs`: UUID PK, `revision_id` FK (`ON DELETE CASCADE`), `rule_pack_id` FK (`ON DELETE NO ACTION`), `engine_version`, `scenario_params jsonb`, `results jsonb`, `trace jsonb`, `results_hash`, unique constraint.
   - `audit_log`: BigInt identity PK (`GENERATED ALWAYS AS IDENTITY`), UTC timestamp, nullable `actor_user_id` (no FK by design), actor kind, action, entity type, entity id, correlation id, details jsonb.
   - Strictly excluded all future tables (`memos`, `ai_invocations`, `dossiers`, `price_points`, `orders`, `payment_events`, `entitlements`, `idempotency_keys`).

3. **Hardened Role Model, Immutability & Purge Safety:**

   - Separation of Bootstrap from Schema Migrations:
     - Cluster and database bootstrap is executed as an administrative process (`packages/persistence/scripts/bootstrap.sql`): creates `nimphy_migrator`, `nimphy_app`, and `nimphy_purge` as `NOLOGIN`, `NOSUPERUSER`, `NOCREATEROLE`, `NOBYPASSRLS`, `NOREPLICATION` privilege roles; transfers schema `public` ownership to `nimphy_migrator`; revokes `CREATE ON SCHEMA public FROM PUBLIC`; and safely grants `CONNECT, CREATE ON DATABASE` to `nimphy_migrator` using identifier-safe dynamic SQL (`EXECUTE format('GRANT CONNECT, CREATE ON DATABASE %I TO nimphy_migrator', current_database());` or safely quoted identifier). Provisions dedicated service logins (`nimphy_migrator_login`, `nimphy_app_login`, `nimphy_purge_login`) with separate secrets and assigns controlled membership: `GRANT <role> TO <login> WITH INHERIT FALSE, SET TRUE;`.
     - Bootstrap role-drift audit & safe behavior: Enforces an explicit fail-closed policy by default if any functional role possesses unexpected insecure attributes (`LOGIN`, `SUPERUSER`, `CREATEROLE`, `CREATEDB`, `BYPASSRLS`, `REPLICATION`), unexpected parent roles (outward membership), unauthorized member principals (inward membership), `admin_option = true`, or `inherit_option = true`. Strictly enforces exact login allow-lists without prefix matching (`LIKE` pattern matching removed completely). Validates allow-lists in both TypeScript and PL/pgSQL, rejecting empty, duplicate, or overlapping configurations. Explicitly audits service logins' own attributes (requiring each to exist in `pg_roles` with `rolcanlogin = true` and rejecting `CREATEROLE`, `CREATEDB`, `SUPERUSER`, `BYPASSRLS`, `REPLICATION`). Explicitly asserts direct membership in `pg_auth_members` for each designated service login (`nimphy_migrator_login` -> `nimphy_migrator`, `nimphy_app_login` -> `nimphy_app`, `nimphy_purge_login` -> `nimphy_purge`, or exact configured test names) with `ADMIN FALSE`, `INHERIT FALSE`, and `SET TRUE`, failing closed if direct membership is revoked or indirect. Inspects the complete direct and transitive membership graph via recursive CTE (`pg_auth_members`), ensuring service logins cannot assume additional roles. Prohibits intermediate group roles, privilege acquisition paths, and cross-role assumptions. Normalization capability is provided via `onRoleDrift: 'normalize'` (`nimphy.bootstrap_policy = 'normalize'`), which safely normalizes insecure functional role attributes to required defaults via `ALTER ROLE`. Unrelated database roles are never modified.
     - Versioned migrations (`001_initial_schema.sql`) contain zero `CREATE ROLE` or role-membership management statements.
     - Runtime login and migration flow: Three dedicated service logins (`LOGIN`, but `NOSUPERUSER NOCREATEDB NOCREATEROLE`) connect with zero ambient functional permissions (`INHERIT FALSE`). Each connection executes `SET ROLE <functional_role>` (`SET TRUE`), verifying `current_user` matches the intended functional role, and failing closed if the switch or membership check fails. Cross-role assumption is strictly denied (e.g. `nimphy_app_login` cannot assume `nimphy_migrator` or `nimphy_purge`). Logins and functional roles possess no `CREATEROLE` or administrative privileges.
     - Schema object ownership: All 7 domain tables, sequences, functions, and the metadata table `nimphy_meta.schema_migrations` are owned exclusively by `nimphy_migrator`. `nimphy_app` and `nimphy_purge` own 0 schema objects.
   - Application least privilege: `nimphy_app` has no UPDATE/DELETE on `case_revisions`, `calculation_runs`, or `audit_log`; cannot DELETE `app_users` or `business_cases` directly; cannot modify published Rule Packs; cannot execute purge functions or assume `nimphy_migrator` or `nimphy_purge`.
   - Default ACL hardening: Future functions created under `SET ROLE nimphy_migrator` revoke default `EXECUTE` from `PUBLIC` and do not grant `EXECUTE` to `nimphy_app`.
   - Immutability triggers: `trg_case_revisions_immutability`, `trg_calculation_runs_immutability`, `trg_audit_log_immutability`, and `trg_rule_packs_immutability` enforce row-level immutability with fixed `SET search_path = public, pg_temp` and default `EXECUTE` revoked from `PUBLIC`.
   - Dedicated purge procedures & concurrency: `nimphy_purge_business_case` locks `business_cases WHERE id = p_case_id FOR UPDATE` before inspecting lifecycle status. `nimphy_purge_app_user` locks parent `app_users WHERE id = p_user_id FOR UPDATE`, then locks child `business_cases WHERE user_id = p_user_id ORDER BY id FOR UPDATE` in strict parent-to-child ascending primary-key order before asserting zero active business cases exist. This hierarchical lock order prevents race-condition deletions and eliminates deadlock cycles against standard single-resource and hierarchically-ordered application mutations; deadlocks are not universally claimed as "mathematically prevented" against arbitrary unconstrained application transactions. Verified with 4 deterministic two-connection concurrency integration tests.

4. **Database-Enforced Audit Log Allow-List (M-11):**

   - Direct `INSERT`, `UPDATE`, and `DELETE` on `audit_log` revoked from `nimphy_app`.
   - Dedicated write function `nimphy_write_audit_log(...)` (`SECURITY DEFINER`, `search_path = public, pg_temp`) enforces finite actor kinds, 15 registered actions, entity types, identifier length limits ($\le 200$), primitive scalar details ($\le 2000$), action-specific detail key allow-lists, and rejection of PII and secret patterns.
   - Aligned TypeScript writer in `packages/persistence/src/audit/audit-writer.ts`.

5. **Testing & Tooling:**
   - Dedicated Vitest DB runner (`vitest.db.config.ts`) running 85 real PostgreSQL integration tests across 7 test files (`role-drift` [31], `role-model` [12], `immutability` [12], `audit-writer` [11], `migration` [7], `schema` [7], `foreign-keys` [5]), 100% green.
   - Local runner (`scripts/run-db-tests.mjs`) provisions an ephemeral PostgreSQL 18.6 cluster on port 5433 when `DATABASE_URL` is omitted.
   - CI pipeline (`.github/workflows/ci.yml`) now executes database tests across a PostgreSQL matrix with PostgreSQL 18.6 (`primary` lane) and PostgreSQL 16.16 (`compatibility` lane) (updated in STEP-024). Historical STEP-010 CI evidence: GitHub Actions CI workflow run #15 verified the earlier single-container PostgreSQL 16.16 lane with 85/85 tests passed (historical STEP-010 evidence only, not verification of the newly introduced STEP-024 CI matrix).
   - Standard unit suite (`pnpm test`) completely isolated from database dependencies (45 test files, 697 unit tests passing). Total active test suite: 782 tests (697 unit + 85 database integration).

---

## 13. Verification Results

### A. Local Checks Executed & Passed Directly

| Verification Suite               | Exact Command                    | Result     | Details                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Dependency Installation**      | `pnpm install --frozen-lockfile` | **Passed** | Workspace projects linked; StrykerJS and persistence dependencies cleanly installed                                                                                                                                                                                                                                                                                                       |
| **Git Hook Setup**               | `pnpm setup:hooks`               | **Passed** | `core.hooksPath` configured to `.githooks` locally                                                                                                                                                                                                                                                                                                                                        |
| **Differential Test Suite**      | `pnpm test:differential`         | **Passed** | 3 test files, 39 test cases passed (1,024 generated vectors, 14 checkpoints, edge cases; 0 drift)                                                                                                                                                                                                                                                                                         |
| **Mutation Baseline**            | `pnpm test:mutation:calc-engine` | **Passed** | 1,728 generated (1 ignored static, 1,727 score-eligible): 1,204 killed, 72 timed out, 443 survived, 8 no cov; 73.89% score (policy OPEN)                                                                                                                                                                                                                                                  |
| **Workspace TypeScript**         | `pnpm typecheck`                 | **Passed** | 8 workspace projects checked (`pnpm -r run typecheck`); 0 errors                                                                                                                                                                                                                                                                                                                          |
| **Code Linting**                 | `pnpm lint`                      | **Passed** | ESLint 10 with local `@nimphy` plugin; 0 errors, **0 warnings**                                                                                                                                                                                                                                                                                                                           |
| **Prettier Formatting Check**    | `pnpm format:check`              | **Passed** | All matched files use Prettier code style                                                                                                                                                                                                                                                                                                                                                 |
| **Documentation Validation**     | `pnpm docs:check`                | **Passed** | Architecture docs present, links verified, ADR statuses confirmed                                                                                                                                                                                                                                                                                                                         |
| **Architecture Boundaries**      | `pnpm boundaries:check`          | **Passed** | 99 source files checked, 355 import declarations verified; `@nimphy/persistence` depends only on `@nimphy/domain`                                                                                                                                                                                                                                                                         |
| **Database Integration (Local)** | `pnpm test:db`                   | **Passed** | Dedicated Vitest DB runner (`vitest.db.config.ts`), 7 test files, **85/85 tests passed** on real ephemeral PostgreSQL 18.6 (`role-drift` [31], `role-model` [12], `immutability` [12], `audit-writer` [11], `migration` [7], `schema` [7], `foreign-keys` [5]); root cause of 57P01 teardown failure repaired; 0 unhandled errors and 0 credential leaks; local host runs PostgreSQL 18.6 |
| **Full Vitest Test Suite**       | `pnpm test`                      | **Passed** | Vitest 3.0.8, 45 test files, **697/697 tests passed** with 0 database dependencies (reconciled: 694 STEP-009 baseline + 3 post-baseline regression tests = 697 actual; 701 in previous document was a transcription typo; 0 tests removed)                                                                                                                                                |
| **V8 Code Coverage**             | `pnpm test:coverage`             | **Passed** | **packages/calc-engine: 100% Stmts / 100% Br / 100% Func / 100% Lines**; monorepo: 99.95% Stmts, 99.44% Br, 100% Funcs, 99.95% Lines (threshold: 95%)                                                                                                                                                                                                                                     |
| **Production Web Build**         | `pnpm build`                     | **Passed** | `@nimphy/web` Next.js Turbopack build succeeded with 0 errors; static prerender succeeded                                                                                                                                                                                                                                                                                                 |
| **Git Whitespace Check**         | `git diff --check`               | **Passed** | Whitespace and patch integrity check; 0 whitespace or line ending errors reported                                                                                                                                                                                                                                                                                                         |

### B. Remote Continuous Integration (GitHub Actions Workflow Run #15 — Historical STEP-010 Evidence)

> **Historical STEP-010 Evidence:** The results below record the historical STEP-010 verification run against the earlier single-container PostgreSQL 16.16 CI configuration and do not represent verification of the newly introduced STEP-024 PostgreSQL 18.6 (`primary`) / PostgreSQL 16.16 (`compatibility`) CI matrix.

- **Workflow Run**: [Run 45624182158](https://github.com/anu-priya-1999/nimphy/actions/runs/45624182158)
- **Verified Commit**: `069a24593c14ff90e6fb918409ed86ad11507542`
- **Workflow Status**: `completed` / `success`

| CI Job Name                                        | Target Environment                |   Result   | Job Details                                                                                                                                                                                                                                                                                         |
| :------------------------------------------------- | :-------------------------------- | :--------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PostgreSQL 16 Database Integration**             | PostgreSQL 16.16 (Docker Service) | **Passed** | [Job 139239934475](https://github.com/anu-priya-1999/nimphy/actions/runs/45624182158/job/139239934475): Full cluster bootstrap, migrations, and **85/85 database integration tests passed** across 7/7 test files; teardown lifecycle verified with zero unhandled errors and zero credential leaks |
| **Build, Lint, Typecheck, Test**                   | Node.js 24.18.0                   | **Passed** | [Job 139239934833](https://github.com/anu-priya-1999/nimphy/actions/runs/45624182158/job/139239934833): Formatter, Typechecker, Linter, Doc verification, Architecture boundaries, Conventional commit validator, 697 unit tests with V8 coverage, Next.js build                                    |
| **Cross-Node Determinism Compatibility (24.18.0)** | Node.js 24.18.0                   | **Passed** | [Job 139239935083](https://github.com/anu-priya-1999/nimphy/actions/runs/45624182158/job/139239935083): 39 differential and scenario determinism test cases passed                                                                                                                                  |
| **Cross-Node Determinism Compatibility (24.x)**    | Node.js 24.x                      | **Passed** | [Job 139239935242](https://github.com/anu-priya-1999/nimphy/actions/runs/45624182158/job/139239935242): 39 differential and scenario determinism test cases passed                                                                                                                                  |

---

## 14. Open Issues & Dependency Warnings

1. **ESLint Plugin Peer Dependencies:** Transitive plugins declare peer dependency compatibility up to ESLint 9 (`^8.0.0 || ^9.0.0`), while ESLint `10.14.0` is installed. Our custom local plugin operates natively without third-party dependencies, and all linting executes with 0 runtime errors and 0 warnings.
2. **Deprecated Transitive Package:** `whatwg-encoding` was noted as deprecated in transitive `jsdom` dependencies. Managed upstream by `jsdom`.
3. **PostgreSQL Compatibility Verified (16.16 & 18.6 — Resolved):** The local host environment runs PostgreSQL 18.6 (PostgreSQL 16 is not installed locally and cannot be run on the local host). Local database integration tests passed 85/85 against PostgreSQL 18.6 across 7 test files following root-cause repair of teardown lifecycle (`57P01: terminating connection due to administrator command` eliminated by removing `WITH (FORCE)` in active test cleanup, implementing safe session drain wait via `pg_stat_activity`, generating collision-resistant test database identifiers via `crypto.randomBytes(4)`, wrapping test pools in `createManagedTestPool` with sanitized error recording preventing test credential exposure, and implementing failure-resilient teardown). Remote GitHub Actions CI workflow run #15 (commit `069a24593c14ff90e6fb918409ed86ad11507542`, Job 139239934475) verified database integration against a real PostgreSQL 16.16 service container with 85/85 tests passing across 7/7 files with zero unhandled errors and zero credential leaks. Cross-version database compatibility across PostgreSQL 16.16 and 18.6 is fully verified and resolved.

---

## 15. STEP-011 — Clerk Identity and Sessions

### A. Architectural & Implementation Decisions

1. **Clerk Identity Provider Integration (ADR-011 Accepted; OQ-010 Closed):**

   - Pinned `@clerk/nextjs@7.10.10` in `@nimphy/web` (`apps/web/package.json`), provisioned as a separate Clerk application isolated from Fluxora.
   - Next.js 16 proxy entrypoint established at `apps/web/proxy.ts` using `clerkMiddleware()`. All routes remain public by default to preserve anonymous non-persistent calculation trials (`OQ-010` closed).
   - `<ClerkProvider>` integrated in `apps/web/app/layout.tsx` when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is configured (allowing static CI builds without production secrets).
   - Dynamic App Router authentication routes added at `apps/web/app/sign-in/[[...sign-in]]/page.tsx` and `apps/web/app/sign-up/[[...sign-up]]/page.tsx`.
   - Initial Hobby-tier session policy: accepts Clerk's default fixed 7-day session lifetime without custom session tables or Redis dependencies; limitations and trade-offs documented in `docs/architecture/11-security-and-privacy-architecture.md` §5.

2. **Server-Side Identity Abstraction & Local User Mapping:**

   - `packages/persistence/src/users/user-repository.ts`: implements `findUserByIdpSubject` and atomic `findOrCreateUserByIdpSubject` (`INSERT ... ON CONFLICT (idp_subject) WHERE idp_subject IS NOT NULL DO NOTHING` + fallback `SELECT`) returning branded `UserId` (`@nimphy/domain`).
   - Never identifies or merges accounts by email alone; never reactivates `pending_deletion` or resurrects `deleted` tombstoned rows.
   - `apps/web/lib/auth/identity.ts` & `apps/web/lib/auth/index.ts`: exposes `resolveCurrentUser`, `currentUser()`, and `requireCurrentUser()`. Uses Clerk `auth()` per request and queries Clerk Backend API for verified primary email only during first-time provisioning. Enforces `app_users.status === 'active'` and fails closed (`IdentityInfrastructureError`) on provider or persistence errors.

3. **Reusable Guards & CSRF Protection:**
   - `apps/web/lib/auth/guards.ts`: `requirePageUser`, `requireApiUser`, `assertResourceOwner` (`404 ERR-RES-001` on cross-user access), and RFC 7807 `mapAuthErrorToResponse` (`ERR-AUTH-001`, `ERR-AUTH-002`, `ERR-RES-001`, `ERR-SYS-001`).
   - `apps/web/lib/security/csrf.ts` & `apps/web/app/api/auth/csrf/route.ts`: signed double-submit CSRF cookie (`__Host-nimphy_csrf` in production, `nimphy_csrf` in dev; `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in prod) using `crypto.randomBytes(32)`, HMAC-SHA256 (`CSRF_SECRET` ≥ 32 chars), `crypto.timingSafeEqual`, and strict `Origin` check against `APP_BASE_URL` (fail-closed when missing).

---

## 16. STEP-012 — Case and Revision Use-Cases + API

### A. Architectural & Implementation Decisions

1. **Migration 002 (`packages/persistence/migrations/002_idempotency_keys.sql`):**

   - Creates `idempotency_keys (key, user_id, endpoint, request_hash, response_status, response_body, created_at)` with `PRIMARY KEY (user_id, endpoint, key)` and `ON DELETE CASCADE` from `app_users(id)`.
   - Grants `SELECT, INSERT, UPDATE, DELETE` to `nimphy_app` and explicitly revokes `INSERT, UPDATE, DELETE` from `nimphy_purge`.

2. **Persistence Repositories & Transaction Helper (`packages/persistence/src/`):**

   - `db/transaction.ts`: `withTransaction` wraps `BEGIN ... COMMIT / ROLLBACK` and guarantees client release.
   - `cases/case-repository.ts`: `PgCaseRepository` accepts `DatabasePool | SqlQueryClient` (allowing callers to share a single transaction without nested transactions) and implements `createCase`, `listCases` (keyset cursor pagination `(updated_at DESC, id DESC)`), `getCaseWithLatestRevision`, `updateCase`, `requestCaseDeletion` (Phase 1 `pending_deletion`), `saveRevision` (parent `business_cases FOR UPDATE` lock + `COALESCE(MAX(revision_no), 0) + 1`), `getRevision`, and `attachEvidence`. Every query scopes to `user_id` and `status <> 'pending_deletion'`, and mutations write allow-listed `audit_log` entries via `nimphy_write_audit_log`.
   - `cases/case-purge.ts`: `purgePendingBusinessCase` invokes `nimphy_purge_business_case` under the `nimphy_purge` role.
   - `idempotency/idempotency-repository.ts`: `PgIdempotencyRepository` provides atomic `claim` (`INSERT ... ON CONFLICT DO NOTHING`), `complete`, and `release`.

3. **Validation, RFC 7807 Error Contract & Idempotency (`apps/web/lib/api/`, `apps/web/lib/cases/`):**
   - `api/errors.ts`: Complete `ERROR_CATALOG` for doc 07 §5 `ERR-*` codes, `ApiProblemError`, `createProblemResponse`, and `mapErrorToResponse` with `x-correlation-id`.
   - `api/request.ts`: `parseJsonObjectBody` enforcing `application/json` and 1 MiB body limit.
   - `api/idempotency.ts`: `extractIdempotencyKey` and `withIdempotency` using `@nimphy/domain`'s `hashCanonicalJson` (`ERR-IDEM-001` on payload mismatch or in-flight conflict, `ERR-IDEM-002` on invalid key). When `Idempotency-Key` is provided, `claim`, the business mutation + audit write, and `complete` execute atomically inside a single PostgreSQL transaction on the same transaction-bound client.
   - `cases/validation.ts`: Pure TypeScript strict validators rejecting unknown fields (`ERR-VAL-001` / `ERR-VAL-002`) and enforcing `BookFormat`, `CurrencyCode` consistency, `Provenance`, `ScenarioInput`, and calendar-valid `capturedAt`.
   - `cases/use-cases.ts`, `cases/handlers.ts`, and `app/api/v1/cases/**`: Decoupled use-cases and thin App Router handlers for `EP-001` through `EP-008` protected by `requireApiUser` (Clerk auth + CSRF).

---

## 17. STEP-013 — Calculation Use-Case, API & Rule Pack Publishing (Implemented — Awaiting Formal Owner Review)

1. **Migration 003 (`packages/persistence/migrations/003_calculations_and_rule_pack_publishing.sql`):**
   - Fail-closed preflight check aborting if `public.rule_packs` or `public.calculation_runs` contains unbackfilled historical rows.
   - Adds `marketplace`, `format`, `currency`, `rule_packs_selection_idx`, and hardened `nimphy_enforce_rule_pack_immutability` on `rule_packs`.
   - Adds `calculation_runs.request_params_hash` and `UNIQUE (revision_id, engine_version, request_params_hash)` while preserving `UNIQUE (revision_id, rule_pack_id, engine_version, results_hash)`.
   - Adds immutable `revision_rule_pack_selections` keyed by `revision_id` with `trg_revision_rule_pack_selections_immutability` (`nimphy.allow_purge = 'on'` required for purge).
   - Creates `public.nimphy_publish_rule_pack(...)` (`SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE ALL FROM PUBLIC`, no `EXECUTE` granted to `nimphy_operator` prior to DBA finalization).
2. **Bootstrap & Privileged DBA Finalization (`ADR-026`):**
   - `bootstrap.sql`, `bootstrap.ts`, `scripts/db-bootstrap.mjs`, and `tests/db/test-helper.ts` provision and audit `nimphy_operator`, `nimphy_operator_login` (`INHERIT FALSE, SET TRUE`), and `nimphy_rule_publisher` (zero members).
   - `finalizeRulePublisherFunction`, `verifyRulePublisherFinalization`, and `scripts/db-finalize-rule-publisher.mjs` (`pnpm db:finalize-rule-publisher` using `DBA_DATABASE_URL`) transfer ownership to `nimphy_rule_publisher`, grant `EXECUTE` solely to `nimphy_operator`, and fail closed on any verification mismatch.
3. **Calculation Use-Case, Canonical Hashing & API (`EP-009`, `EP-010`, `EP-014`):**
   - `PgRulePackRepository` and `PgCalculationRepository` in `@nimphy/persistence`.
   - `apps/web/lib/calculations/` and `apps/web/app/api/v1/` implement strict sensitivity driver validation, canonical decimal normalization, `request_params_hash`, `results_hash` (`ADR-023`, `ADR-025`), revision-level Rule Pack pinning with race-loser retry and `INSERT ... ON CONFLICT DO NOTHING RETURNING` audit atomicity (`ADR-024`), `EP-009`, `EP-010` (`?include=trace`), and `EP-014`.
4. **Trusted Rule Pack Publisher & Protected Workflows:**
   - `apps/web/lib/rules/publisher.ts` and `scripts/publish-rule-pack.mjs` (`pnpm rule-pack:publish` using `OPERATOR_DATABASE_URL`).
   - `.github/workflows/publish-rule-pack.yml` (`rule-pack-publishing` environment) and `.github/workflows/db-finalize-rule-publisher.yml` (`database-admin-finalization` environment).

---

## 18. STEP-014 — Structured Logging and Audit Mapper Hardening (Accepted / Complete — 2026-11-29)

1. **Pure Domain Utilities (`packages/domain/src/logging/`):**
   - `correlation.ts`: `CORRELATION_ID_HEADER`, `CORRELATION_ID_REGEX` (`^[A-Za-z0-9._-]{1,128}$`), `isValidCorrelationId`, `normalizeCorrelationId`, and `resolveCorrelationId` (zero I/O, zero `node:crypto`).
   - `redact.ts`: centralized `isSensitiveKey`, `redactString`, `containsSensitiveValue`, `redactValue`, and stack-free `serializeSafeError` with circular-reference and non-mutation guarantees.
2. **Audit Mapper & DB Sanitizer Hardening (`packages/persistence/src/`):**
   - `db/pool.ts`: `sanitizeErrorMessage` delegates to `@nimphy/domain`'s `redactString` with fail-closed fallback (`'[REDACTED_ERROR]'`).
   - `audit/audit-writer.ts`: `validateAuditEvent` hardened with `Object.hasOwn(AUDIT_ACTION_REGISTRY, event.action)`, non-object/null/array rejection, unknown top-level key rejection, identifier control-char/newline/length checks, `isValidCorrelationId` validation, non-finite number rejection, and fail-closed `containsSensitiveValue` PII/secret rejection (`AuditValidationError`).
3. **Structured Logger, Request Lifecycle & Error Consolidation (`apps/web/lib/`):**
   - `logging/logger.ts` & `logging/request-logger.ts`: one-line JSON logger writing to `process.stdout`/`process.stderr`, `resolveRequestCorrelationId`, `withRequestLogging`, and `executeAuthenticatedRequest` emitting exactly one completion record per request across `cases/handlers.ts`, `calculations/handlers.ts`, and `app/api/auth/csrf/route.ts`.
   - `api/errors.ts` & `auth/guards.ts`: consolidated RFC 7807 problem response builders (`createProblemResponse`, `mapErrorToResponse`) with safe correlation ID normalization.

---

## 19. STEP-015 — UI Shell & Design Tokens (Accepted / Complete — 2026-11-30)

1. **Design Tokens & Accessibility Baseline (`apps/web/app/globals.css`, `apps/web/tailwind.config.ts`):**
   - Light-mode baseline semantic CSS custom properties for backgrounds, surfaces, foregrounds, primary/secondary/accent actions, borders, focus ring, feedback states (`success`, `warning`, `danger`, `info`), provenance states (`user`, `official`, `estimate`, `assumption`), radii, and shadows.
   - Global `:focus-visible` outline treatment and `@media (prefers-reduced-motion: reduce)` baseline.
2. **Reusable UI Primitives & State Components (`apps/web/components/ui/`, `apps/web/components/states/`):**
   - 9 primitives: `Button`, `Field`, `MoneyInput`, `PercentInput`, `Select`, `Table` (with `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption`), `Badge`, `Callout`, and `Dialog` (Escape dismissal, Tab/Shift+Tab focus trap, focus restoration). `MoneyInput` and `PercentInput` remain strictly presentational (P-01).
   - 4 state components: `ErrorBanner` (safe user-facing message + optional correlation ID), `LoadingState`, `EmptyState`, and `UnauthorizedState`.
3. **Domain Components & Application Shell (`apps/web/components/domain/`, `apps/web/components/shell/`, `apps/web/app/`):**
   - `ProvenanceBadge` consuming `PROVENANCE_VALUES` and `PROVENANCE_DESCRIPTIONS` from `@nimphy/domain` with distinct styling and explicit text labels (P-07).
   - `DisclaimerBanner` consuming `SCENARIO_DISCLAIMER_TEXT` from `@nimphy/domain` (FR-024).
   - `AppShell`, `AppHeader`, and `AppFooter` with skip-to-content link, semantic landmarks (`banner`, `navigation`, `main#main-content`, `contentinfo`), responsive layout, conditional `ClerkProvider` preservation, and anonymous home page access.
4. **Linting & Accessibility Verification:**
   - Updated `apps/web/package.json` `lint` script to cover all of `apps/web` (`.`).
   - Added `axe-core` (`^4.14.1`) in root `devDependencies` and Vitest + React Testing Library + `axe-core` suites across UI primitives, state components, domain components, application shell, and home page.

---

## 20. Next Proposed Step & Roadmap Reconciliation (Awaiting Authorization)

**STEP-020: Memo Validator (Proposed — Strictly Unauthorized)**

- **Authoritative Roadmap Sequence (per `docs/architecture/17-implementation-roadmap.md`):**
  - **STEP-010 — Database Foundation** (Accepted 2026-11-26)
  - **STEP-011 — Identity and Sessions** (Complete & Verified; Awaiting Formal Owner Review)
  - **STEP-012 — Case and Revision Use-Cases + API** (Accepted 2026-11-28)
  - **STEP-013 — Calculation Use-Case + API** (Complete & Verified; Awaiting Formal Owner Review)
  - **STEP-014 — Structured Logging and Audit Mapper Hardening** (Accepted / Complete — 2026-11-29)
  - **STEP-015 — UI Shell & Design Tokens** (Accepted / Complete — 2026-11-30)
  - **STEP-016 — Case List/Create and Input Form** (Implemented — Awaiting Formal Owner Review)
  - **STEP-017 — Evidence UI** (Implemented — Awaiting Formal Owner Review)
  - **STEP-018 — Results UI** (Implemented — Awaiting Formal Owner Review)
  - **STEP-019 — LLM Port & Fake Provider** (Implemented — Awaiting Formal Owner Review)
  - **STEP-020 — Memo Validator** (Next — Strictly Unauthorized)
- **Strict Boundary Constraint:** Do not begin STEP-020 until STEP-020 is explicitly authorized by the repository owner.

---

## 21. Maintenance Hardening — Canonical PostgreSQL Bootstrap Consolidation

- **Problem Resolved:** `pnpm db:bootstrap` (`scripts/db-bootstrap.mjs`) previously bypassed `packages/persistence/scripts/bootstrap.sql`, used hard-coded passwords (`migrator_pwd`, `app_pwd`, `purge_pwd`, `operator_pwd`), skipped role/membership-drift audits, and later partially duplicated functional-role/login provisioning in JavaScript while allowing `CREATEROLE`-only connections, `DATABASE_URL` fallback, and pre-`try` `pool.connect()`.
- **Canonical Bootstrap Process (`pnpm db:bootstrap` → `scripts/db-bootstrap.mjs` → `packages/persistence/scripts/bootstrap.sql`):**
  - `packages/persistence/scripts/bootstrap.sql` is the single authoritative PostgreSQL provisioning and audit implementation shared by both `scripts/db-bootstrap.mjs` (`pnpm db:bootstrap`) and `packages/persistence/src/migrations/bootstrap.ts` (`@nimphy/persistence`), with zero duplicated `CREATE ROLE`, `ALTER ROLE`, `GRANT`, or schema-permission SQL in JavaScript or TypeScript.
  - `scripts/db-bootstrap.mjs` is pure orchestration: it requires dedicated `DBA_DATABASE_URL` (never falling back to `DATABASE_URL`) and four distinct >= 12-character passwords (`NIMPHY_MIGRATOR_PASSWORD`, `NIMPHY_APP_PASSWORD`, `NIMPHY_PURGE_PASSWORD`, `NIMPHY_OPERATOR_PASSWORD`), rejecting empty/weak/placeholder values and invalid `NIMPHY_BOOTSTRAP_POLICY` settings before opening any connection.
  - Pool creation, client acquisition (`pool.connect()`), `BEGIN`, `COMMIT`/`ROLLBACK`, client release, and `pool.end()` all execute inside a protected `try/finally` lifecycle so connection failures still close the pool and cleanup errors never mask or leak the original error.
  - Inside a single administrative transaction, `db-bootstrap.mjs` verifies PostgreSQL `SUPERUSER` (`rolsuper = true`, explicitly rejecting `CREATEROLE`-only connections), passes policy and credentials via parameterized transaction-local `set_config(..., true)`, and executes the complete canonical `bootstrap.sql` (which provisions the 5 `NOLOGIN` functional roles, provisions/syncs the 4 service login principals via `format('%I ... %L')`, clears sensitive settings immediately, grants `WITH INHERIT FALSE, SET TRUE` only when absent, runs all attribute/membership/transitive drift audits, and configures per-database `public` schema ownership and grants).
  - Complete database URLs and secret values are redacted in all errors and logs (`sanitizeBootstrapError`). Hard-coded passwords were removed from `.github/workflows/ci.yml` (ephemeral masked per-run passwords) and `tests/db/*` helpers.

---

## 22. Maintenance Hardening — Separate Application and Migration Database Connections

- **Problem Resolved:** Under the strict single-role membership model (`WITH INHERIT FALSE, SET TRUE`), `nimphy_app_login` belongs exclusively to `nimphy_app` and `nimphy_migrator_login` belongs exclusively to `nimphy_migrator`. Previously, both `@nimphy/web` (`apps/web/lib/db/server-db.ts`) and the migration runner (`scripts/db-migrate.mjs` and `packages/persistence/src/migrations/cli.ts`) read `DATABASE_URL`, preventing a single `DATABASE_URL` from representing both service identities.
- **Confirmed Connection Contracts:**
  - `DATABASE_URL`: Exclusive to the application runtime (`apps/web/lib/db/server-db.ts`), connecting as `nimphy_app_login` and activating `SET ROLE nimphy_app` on every pooled connection (and used as the base cluster URL by `scripts/run-db-tests.mjs` when provided).
  - `MIGRATION_DATABASE_URL`: Exclusive to the migration runner (`scripts/db-migrate.mjs` / `pnpm db:migrate` and `packages/persistence/src/migrations/cli.ts`), connecting as `nimphy_migrator_login` and defaulting to `SET ROLE nimphy_migrator` with role verification, advisory locking, transactional execution, checksum validation, and error sanitization. Fails closed if missing and never falls back to `DATABASE_URL` or `DBA_DATABASE_URL`.
  - `DBA_DATABASE_URL`: Exclusive to administrative `SUPERUSER` operations (`scripts/db-bootstrap.mjs` / `pnpm db:bootstrap` and `scripts/db-finalize-rule-publisher.mjs` / `pnpm db:finalize-rule-publisher`), never falling back to `DATABASE_URL`.
  - `OPERATOR_DATABASE_URL`: Exclusive to `scripts/publish-rule-pack.mjs` (`pnpm rule-pack:publish`), connecting as `nimphy_operator_login` and activating `nimphy_operator`.
  - Purge operations (`packages/persistence/src/cases/case-purge.ts`) accept an injected `SqlQueryClient` running under `nimphy_purge`; no unused `PURGE_DATABASE_URL` env contract was invented.
- **Playwright E2E & CI Isolation:**
  - `playwright.config.ts` (`tests/e2e/playwright-env.ts`, `tests/e2e/clerk.setup.ts`, `tests/e2e/case-flow.spec.ts`) runs its managed `@nimphy/web` `webServer` on dedicated port `3100` (`reuseExistingServer: false`), requires `E2E_DATABASE_URL` targeting `nimphy_e2e` (failing closed if missing or targeting `nimphy_dev`), and injects `E2E_DATABASE_URL` as `DATABASE_URL` into the managed `webServer` environment while ordinary `pnpm dev` continues using `DATABASE_URL` (`nimphy_dev`). When `E2E_BASE_URL` selects an external server, Playwright disables its managed `webServer` and does not inject `E2E_DATABASE_URL` into that external server, so the external server's database configuration must independently target `nimphy_e2e`.
  - **E2E Origin Parity & CSRF Validation:** `buildWebServerEnv` injects `APP_BASE_URL` matching the managed Playwright `webServer` origin (`http://localhost:${e2ePort}`) only for the Playwright-managed server process; `apps/web/lib/security/csrf.ts` (`resolveCsrfConfig`, `verifyCsrfRequest`) is untouched and continues enforcing strict `https:` and constant-time Origin checks in production.
  - **Clerk Testing Setup & Accessible Locators:** `tests/e2e/clerk.setup.ts` initializes `@clerk/testing/playwright` (`clerkSetup()`) in a serial `clerk-setup` project dependency (`playwright.config.ts` forwards `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` to `CLERK_PUBLISHABLE_KEY`), and `tests/e2e/case-flow.spec.ts` uses role-scoped accessible locators (`getByRole('textbox', { name: /^List price/i })`, `getByRole('textbox', { name: /^Unit production cost/i })`) to disambiguate monetary inputs from provenance `<select>` controls.
  - **Deterministic SSR Date Formatting:** `CaseListView` (`apps/web/components/cases/case-list-view.tsx`) formats case timestamps with `Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })` to prevent server/client hydration mismatches.
  - **Non-Blocking Windows Investigation:** A historical Windows-specific Node/`libuv` `UV_HANDLE_CLOSING` assertion was observed during Playwright process exit under Node `24.18.0`. After upgrading the local runtime to Node `24.23.0`, the issue was not reproduced in the subsequent full Playwright E2E run (3/3 passing); it remains recorded as a non-reproduced historical issue rather than a universally fixed defect.
  - `.github/workflows/ci.yml` passes `MIGRATION_DATABASE_URL` using `nimphy_migrator_login` and the ephemeral `NIMPHY_MIGRATOR_PASSWORD` (transferred via `GITHUB_ENV` and masked with `::add-mask::`) to `pnpm db:migrate`, keeps `DBA_DATABASE_URL` for `pnpm db:bootstrap` and `pnpm db:finalize-rule-publisher`, and keeps `DATABASE_URL` for `pnpm test:db`.
  - `.env.example` documents illustrative placeholders for `DATABASE_URL` (`nimphy_app_login` → `nimphy_dev`), `E2E_DATABASE_URL` (`nimphy_app_login` → `nimphy_e2e`), `MIGRATION_DATABASE_URL` (`nimphy_migrator_login`), and `DBA_DATABASE_URL` (`postgres`), removing `postgres:dev` from the application connection example.

---

## 23. STEP-017 — Evidence UI (Implemented — Awaiting Formal Owner Review)

1. **Authenticated Evidence Route (`apps/web/app/cases/[id]/evidence/page.tsx`):**
   - Server component enforcing `requirePageUser({ redirectTo: '/cases/${id}/evidence' })`, `parseCaseId`, `getCaseUseCase`, and `getRevisionUseCase` for the latest revision, mapping `ERR-RES-001` (non-owned or `pending_deletion` cases) and malformed IDs to Next.js `notFound()` (HTTP 404).
2. **Shared Validation & Combined Missing-Evidence Calculation (`apps/web/lib/cases/shared-validation.ts`):**
   - Consolidated `validateAttachEvidenceBodyResult`, `isValidCalendarDateOnly`, `EVIDENCE_KINDS`, `computeMissingEvidenceFields`, and `getEvidenceTargetFields` in browser-safe `shared-validation.ts`.
   - `apps/web/lib/cases/validation.ts` delegates `validateAttachEvidenceBody` to `validateAttachEvidenceBodyResult` for exact client/server validation parity.
   - `apps/web/lib/calculations/use-cases.ts` reuses `computeMissingEvidenceFields` instead of maintaining a private duplicate, ensuring calculation runs and the Evidence UI apply identical missing-evidence semantics across both immutable revision `evidenceRefs` and separately persisted `evidence_items.fieldPath` rows.
3. **Browser API Client & Evidence Components (`apps/web/lib/api/client.ts`, `apps/web/components/domain/missing-evidence-list.tsx`, `apps/web/components/cases/case-evidence-view.tsx`):**
   - Added `getRevisionApi` (`EP-007`: `GET /api/v1/cases/{caseId}/revisions/{n}`) and `attachEvidenceApi` (`EP-008`: `POST /api/v1/cases/{caseId}/revisions/{n}/evidence`) with CSRF token and `Idempotency-Key` support via `IdempotencyIntentManager`.
   - `MissingEvidenceList` displays tracked input fields (`listPrice`, `unitProductionCost`, `fixedCosts[i]`) with human-readable labels, `ProvenanceBadge`, coverage source (`Revision reference` and/or attached item count), and quick-select attachment buttons.
   - `CaseEvidenceView` renders attached evidence metadata and provenance, handles empty/loading/success/error/unauthorized states, and renders untrusted `sourceRef` and `summary` strictly as plain text without HTML injection, `dangerouslySetInnerHTML`, unsafe `<a>` links, or server-side URL fetching.
   - Added `/cases/[id]/evidence` navigation links in `CaseListView` and `CaseInputsForm`.

---

## 24. STEP-018 — Results UI (Implemented — Awaiting Formal Owner Review)

1. **Calculation Trigger, Dirty-State Tracking & Unsaved Edits Warning (`apps/web/components/cases/`):**
   - `CaseInputsFormState` (`apps/web/components/cases/case-inputs-state.ts`) tracks `savedSignature` (computed via `computeFormInputsSignature`) and exports `isCaseInputsDirty(state)`.
   - `CaseInputsForm` passes `hasUnsavedChanges={isCaseInputsDirty(state)}` to `RunCalculationPanel`.
   - When `revisionNo !== null && hasUnsavedChanges`, `RunCalculationPanel` renders a warning `Callout` (`Unsaved input edits`) informing the user that running a calculation evaluates the saved `Revision #N` and advising them to save a new revision first to include latest edits.
   - `RunCalculationPanel` enforces `validateRunCalculationRequestBody` parity (1–3 unique sensitivity drivers: `units`, `listPriceMinor`, `costVariancePercent`) and calls `runCalculationApi` (`EP-009`), navigating to `/cases/[id]/runs/[runId]` on success.
2. **Authenticated Results Route & Authorization Guards (`apps/web/app/cases/[id]/runs/[runId]/page.tsx`):**
   - Server Component enforcing `requirePageUser`, `parseCaseId` / `parseRunId`, `getCaseUseCase` (404 via `notFound()` on non-owned or `pending_deletion` cases), `getCalculationRunUseCase` (404 on non-owned runs), and `revRow.revision.caseId === caseData.id` case-to-run membership verification.
   - Reloading `/cases/[id]/runs/[runId]` reads the persisted run without triggering `POST /runs`.
3. **Domain Results Components (`apps/web/components/domain/`, `apps/web/components/cases/case-results-view.tsx`):**
   - `ScenarioTable`, `BreakEvenCard` (handling `ZERO_CONTRIBUTION` / `NEGATIVE_CONTRIBUTION` without fabricated zeros), `SensitivityChart` (server-ranked diverging SVG bars + accessible table alternative), `TraceViewer` (lazy-loading `EP-010 ?include=trace` on demand), and `RulePackChip` (immutable `ruleRef` + optional `EP-014` metadata), composed in `CaseResultsView` alongside `DisclaimerBanner` and missing-evidence callouts.
4. **Authorization & Verification Coverage Boundaries:**
   - **Mocked Unit / API / SSR Regression Coverage:** `apps/web/lib/calculations/calculations-api.test.ts` verifies unauthenticated `401 ERR-AUTH-001` and non-owner `404 ERR-RES-001` isolation on `EP-009` and `EP-010` (`?include=trace`) with fake repositories and zero `insertCalculationRunIfAbsent` side effects. `apps/web/app/cases/[id]/runs/[runId]/page.test.tsx` verifies owner access, non-owner case access (`notFound()`), non-owner run access on an owned URL case (`notFound()`), and owned case/run mismatch (`notFound()`) using mocked `requirePageUser` and mocked `@nimphy/persistence` repositories.
   - **PostgreSQL Integration Coverage:** Real PostgreSQL ownership, two-phase deletion, and calculation concurrency tests exist in `tests/db/cases-revisions.db.test.ts` and `tests/db/step-013-calculations-and-publishing.db.test.ts`, but were **not** executed in this final pass because `pnpm test:db` (`scripts/run-db-tests.mjs`) hardcodes `testPort = 5433` (no alternate port flag/env when `DATABASE_URL` is unset), port `5433` is bound on this host by `wslrelay.exe` (PID `25476`), and neither `nimphy_dev` nor `nimphy_e2e` is a dedicated superuser-accessible test database.
   - **Playwright E2E Results (`pnpm test:e2e`, Clerk + `nimphy_e2e`):**
     - **Earlier runs (incomplete — 6 of 7 unique tests passed across two runs; authenticated `evidence-flow` failed in both):** Under `next dev` on Windows (`NO_PROXY=localhost,127.0.0.1`), Run 1 (default `60s` timeout) recorded `5/7` passing (`case-flow.spec.ts` authenticated test timed out at `60s`; `evidence-flow.spec.ts` authenticated test hit `503` on `POST /api/v1/cases`; `results-flow.spec.ts` passed `2/2`), and Run 2 (`--timeout=120000`) recorded `5/7` passing (`evidence-flow.spec.ts` authenticated test created the case and saved Revision #1, then `/cases/[id]/evidence` SSR threw an unhandled server error `ERROR 4170969642`; `results-flow.spec.ts` authenticated test hit the `30s` `expect.toHaveURL` timeout).
     - **Final verification pass (`--timeout=120000`, zero code changes):** Isolated `evidence-flow.spec.ts` passed `3/3` (`2.6m`), and full `pnpm test:e2e -- --timeout=120000` passed **`7/7`** (`4.6m`: `clerk-setup`, `case-flow.spec.ts` `2/2`, `evidence-flow.spec.ts` `2/2`, `results-flow.spec.ts` `2/2`). Static and unit checks also passed: `pnpm typecheck`, `pnpm lint`, `pnpm arch:check`, `pnpm format:check`, and `pnpm test` (`72` test files, `883` tests).

---

## 25. STEP-019 — LLM Port & Deterministic Fake Provider (Implemented — Awaiting Formal Owner Review)

1. **Package Architecture & Dependency Boundary (`packages/ai`, Module M-05):**
   - `@nimphy/ai` depends **only** on `@nimphy/domain` (`packages/ai/package.json`), with zero imports from `@nimphy/calc-engine`, `@nimphy/rules`, `@nimphy/persistence`, `@nimphy/web`, React, database drivers, HTTP clients, or LLM vendor SDKs.
   - All modules are pure and deterministic: zero `Date.now()`, `Math.random()`, `fetch`, filesystem I/O, or floating-point money math (reusing `@nimphy/domain` `Money`, `DomainError`, `redactString`, `sha256Hex`, and `isValidCorrelationId`).
2. **Port/Fake-Adapter Separation, JSON Schema Validation & Error Hierarchy (`packages/ai/src/port/`, `packages/ai/src/fake/`, `packages/ai/src/errors/`):**
   - `LlmPort.generateStructured<T>()` defines the vendor-independent port contract (`LlmStructuredRequest<T>`, `LlmStructuredResponse<T>`, `LlmTokenUsage`, and strict `JsonSchema` subset) per ADR-007 and Principle P-10.
   - `validateLlmRequest` fails closed (`AiRequestInvalidError`) on invalid prompts, non-positive `maxOutputTokens`/`timeoutMs`, out-of-range `temperature` (`0..2`), invalid `correlationId`, or malformed `JsonSchema`.
   - `validateJsonSchemaValue` and `parseAndValidateStructuredOutput` parse raw JSON strings or objects, enforce `JsonSchema` constraints (including `additionalProperties: false`) and optional `parseOutput`, and throw `AiOutputRejectedError` on any violation.
   - Typed `AiError` hierarchy extending `@nimphy/domain`'s `DomainError` with `redactString` message scrubbing (`AI_UNAVAILABLE`, `AI_OUTPUT_REJECTED`, `AI_BUDGET_EXCEEDED`, `AI_REQUEST_INVALID`, `AI_CONTEXT_INVALID`, `AI_PROMPT_INVALID`, `AI_NUMBER_TOKEN_ERROR`).
   - `FakeLlmAdapter` implements `LlmPort` (`FAKE_LLM_DEFAULT_MODEL_ID = 'fake-deterministic-v1'`) with zero network/clock/randomness, supporting `deterministic`, `fixed_response`, `fail_unavailable`, `fail_budget`, `fail_output_rejected`, and `sequence` modes, call recording (`getRecordedCalls()`, `resetCalls()`), and full `validateLlmRequest` + `parseAndValidateStructuredOutput` + `maxOutputTokens` budget enforcement.
3. **Request-Scoped Number-Token Registry (`packages/ai/src/tokens/`):**
   - `NumberTokenRegistry` maps `Money`, safe integer counts, decimal percentages, and decimal strings to canonical `{{N:<key>}}` tokens using `@nimphy/domain` `Money.toString()` / `Money.toDecimalString()`.
   - Enforces key format validation (`NUMBER_TOKEN_KEY_REGEX`, rejecting leading/trailing `.` and `..`), duplicate-key collision rejection (`AiNumberTokenError`), `freeze()` request-boundary immutability, and strict `substituteTokens()`.
4. **Pure Allowlisted Context Builder (`packages/ai/src/context/`):**
   - `buildModelContext` explicitly allowlists analytical fields (`asOf` in `YYYY-MM-DD`, `ruleRef`, `scenarios`, `breakEven`, `sensitivity`, `provenanceMap`, `missingEvidence`, `evidenceItems`), enforces currency consistency across all `MoneyInputDto` fields, attaches `SCENARIO_DISCLAIMER_TEXT`, freezes the per-request `NumberTokenRegistry`, and excludes `userId`, `caseId`, `revisionId`, `runId`, `email`, and secrets.
   - `sanitizeUntrustedText` strips ASCII control characters, escapes `<`/`>` (`&lt;`/`&gt;`) to prevent `<UNTRUSTED_EVIDENCE_DATA>` delimiter breakout, neutralizes `{{`/`}}` (`{ {`/`} }`) to prevent `{{N:...}}` token spoofing, runs `redactString`, and deterministically truncates summaries (`MAX_EVIDENCE_SUMMARY_LENGTH = 400`, `MAX_EVIDENCE_ITEMS = 20`).
5. **Versioned Prompt Registry (`packages/ai/src/prompts/`):**
   - `PromptRegistry` (`DEFAULT_PROMPT_REGISTRY`) registers SemVer `X.Y.Z` templates keyed by `${id}@${version}`, rejects duplicates and post-`freeze()` mutations, and resolves the highest SemVer when `version` is omitted.
   - `MEMO_DRAFT_V1_TEMPLATE` (`memo_draft@1.0.0`) encodes `AIR-01`–`AIR-11`, `<UNTRUSTED_EVIDENCE_DATA>` security-boundary framing, and `MEMO_DRAFT_V1_SCHEMA` (`additionalProperties: false`, `disclaimerAcknowledged: true`).
6. **Architectural Boundaries & Deferred Work:**
   - **Deferred to STEP-020 (Unauthorized):** Full post-generation memo grounding validator (`AIR-01`–`AIR-11` semantic/token/provenance verification).
   - **Deferred to STEP-021+ (Unauthorized):** Real LLM vendor adapters, HTTP/SDK integrations, API endpoints, database migrations, and memo UI workflows.

---

## 26. STEP-021 — Deterministic AI Evaluation Harness (Audit-Remediated — Awaiting Formal Owner Review)

1. **Offline Evaluation Harness (`packages/ai/src/eval/`):**
   - `MEMO_EVAL_CORPUS` (`1.0.0`, 32 synthetic cases across 9 categories: 31 eligible validator-evaluation cases + 1 `precondition_error` contract check).
   - `validateEvalCase` and `validateEvalCorpus` reject empty corpora (`corpus.length === 0`), duplicate IDs, unknown categories, unknown/duplicate expected issue codes, and malformed outcome expectations. `evaluateMemoCase` validates single-case definitions directly before execution.
2. **Audit-Remediated Metrics & Precondition Separation (`packages/ai/src/eval/eval-runner.ts`):**
   - `computeBinaryClassificationMetrics` returns `null` (formatted as `N/A`) when `TP + FP === 0` (precision), `TP + FN === 0` (recall), or `2*TP + FP + FN === 0` (F1), never `0.0000`, `NaN`, or `Infinity`.
   - `exactIssueMatchRate` is computed exclusively over `exactIssueMatchEligibleCases` (`31` cases), excluding expected `precondition_error` checks and failing unexpected precondition errors without counting them as exact issue matches (`N/A` when `0` eligible cases).
   - Issue-level metrics measure binary `(case ID, issue code)` presence across eligible cases (`32` true positives across `31` eligible cases), not raw `MemoValidationIssue` occurrence counts.
   - `DISCLAIMER_NOT_ACKNOWLEDGED` is an unreachable defensive branch under `MEMO_DRAFT_V1_SCHEMA` (`disclaimerAcknowledged: true` enforced at schema validation), so its zero-support metrics report `N/A`.
3. **CLI Diagnostics (`scripts/run-ai-eval.mjs`, `tests/run-ai-eval.test.ts`):**
   - `runAiEvalCli` exits `0` on pass and `1` on evaluation failure or runtime exception, printing compact per-case failure diagnostics (case ID, category, expected/observed outcomes, unexpected/missed issue codes, observed error code).
4. **Next Authorized Step:** STEP-022 remains strictly unauthorized until explicit written authorization from the repository owner.

---

## 27. STEP-022A — Pure Dossier Assembly, Markdown Rendering & Content Hashing (Partial STEP-022 Foundation)

1. **Package Architecture & Dependency Boundary (`packages/documents`, Module M-06):**
   - `@nimphy/documents` depends **only** on `@nimphy/domain` (`packages/documents/package.json`), with zero imports from `@nimphy/web`, `@nimphy/persistence`, `@nimphy/ai`, database drivers, AI SDKs, network, filesystem, clock, or randomness.
2. **Versioned Dossier Model & Pure Assembly (`packages/documents/src/dossier/`, `packages/documents/src/errors/`):**
   - `DOSSIER_SCHEMA_VERSION = '1.0.0'`; `assembleDossier(input)` validates and returns a deeply frozen `DossierDocument` separating authoritative source data from `presentation` metadata (`sectionOrder`, `sectionTitles`, `memoHeadingLabels`, `illustrativeNotice`).
   - Defines `DossierMemoSnapshotInput` as the minimum structural snapshot compatible with validated `memo_draft@1.0.0` output (requiring `validationStatus: 'passed'` and `disclaimerAcknowledged: true`, supplied by callers after `validateMemoDraftResult`).
   - Enforces run/memo binding (`memo.runId === run.runId`), revision consistency across `businessCase`, `run`, `memo`, and `evidenceItems`, verbatim preservation of scenario values and server-ranked sensitivity drivers, non-omission of `missingEvidence`, and mandatory inclusion of `SCENARIO_DISCLAIMER_TEXT`.
   - Typed `DocumentError` hierarchy extending `@nimphy/domain`'s `DomainError` (`ASSEMBLY_INCOMPLETE`, `ASSEMBLY_INCONSISTENT`, `DOSSIER_SCHEMA_UNSUPPORTED`, `RENDER_FAILED`, `DOSSIER_HASH_ERROR`).
3. **Deterministic Markdown Rendering & Security (`packages/documents/src/markdown/`):**
   - `MARKDOWN_RENDERER_VERSION = '1.0.0'`; `renderDossierMarkdown(dossier)` validates direct `DossierDocument` inputs at the renderer boundary (throwing typed `DossierRenderError` on missing/malformed nested fields or non-serializable `trace`), resolves memo heading labels via `Object.hasOwn` with string type checks (preventing `Object.prototype` leaks for `toString`/`constructor`/`valueOf`), and emits a fixed 12-section structure.
   - Reusable escaping utilities (`normalizeUntrustedText`, `escapeMarkdownInline`, `escapeMarkdownParagraphs`, `renderSafeInlineCode`, `renderSafeCodeFence`) neutralize HTML tags, scripts/event handlers, Markdown links/images, `javascript:`/`data:` URLs, GFM email (`@`) and bare-domain autolinks, reference definitions, heading/blockquote/list/table injections, inline code-span breakouts (dynamic backtick delimiters without prose escaping inside code spans), and code-fence breakouts while preserving `\n\n` paragraph boundaries. Untrusted `sourceRef` values render as escaped plain text, never clickable links.
4. **Canonical Content Hashing (`packages/documents/src/hash/`):**
   - `DossierContentHashEnvelope` hashes `{ dossierSchemaVersion, rendererVersion, format: 'markdown', markdown }` via `@nimphy/domain`'s `hashCanonicalJson` (`sha256:<64-hex>`), proving content identity and reproducibility under the canonical envelope (not factual truth or external source authenticity).
5. **Approved Decisions (2026-12-10) & Remaining Deferred Items:**
   - **Approved (2026-12-10):** `OQ-003` (immutable, versioned dossier snapshot per calculation run; regeneration creates a distinct version and never overwrites an existing dossier artifact), `OQ-004` (server-side freemium split; free preview never triggers paid AI generation), `ADR-017` interim direction (`FakeLlmAdapter` dev/test only; production AI generation disabled until provider evaluation & approval; provider selection remains deferred/OPEN), and `STEP-013` nullability (`unitContributionMinor: null` preserved across `@nimphy/ai` `ContextBreakEvenInput` and `@nimphy/documents` `DossierBreakEvenInput`/`DossierBreakEvenSnapshot`, rendering `Unavailable` in Markdown without fabricating zero).
   - **Completed STEP-021 Prerequisites (2026-12-10) & Pre-STEP-022B Hardening (2026-12-11):** Migration `004_memos_and_ai_invocations.sql`, `PgMemoRepository` (`packages/persistence/src/memos/`), `EP-011` (`POST /api/v1/runs/{runId}/memos`), `EP-012` (`GET /api/v1/memos/{memoId}`), `GET /api/v1/runs/{runId}/memos`, and `/cases/[id]/runs/[runId]/memo` (`MemoView`). Hardened (2026-12-11):
     - **Paid-content boundary (fail closed):** `GET /api/v1/memos/[memoId]`, `GET /api/v1/runs/[runId]/memos`, and `/cases/[id]/runs/[runId]/memo` fail closed (`402 ERR-PAY-001` after ownership check; `404 ERR-RES-001` for non-owners; `MemoView` renders `entitlementRequired` state with `initialMemo: null`) until server-side entitlement verification (`ADR-018`/`OQ-007`) is implemented.
     - **AI telemetry & non-transactional LLM idempotency:** `EP-011` separates Phase 1 (short tx: advisory lock + idempotency claim with bounded lease + atomic budget reservation), Phase 2 (out-of-transaction LLM call with `DEFAULT_MEMO_GENERATION_TIMEOUT_MS = 35_000` strictly shorter than `DEFAULT_MEMO_CLAIM_LEASE_MS = 60_000`, and pool-backed `ai_invocations` failure/rejection telemetry persistence), and Phase 3 (short tx: memo persistence + `ok` telemetry + fenced idempotency completion).
     - **Stale claim recovery & owner fencing:** `idempotency_keys` adds `claim_generation` (`bigint >= 1`), `claimed_at`, and `lease_expires_at` (`004_memos_and_ai_invocations.sql`). `PgIdempotencyRepository.claim` atomically reclaims expired in-progress memo claims (`lease_expires_at <= now()`) by incrementing `claim_generation`, resetting `claimed_at`/`lease_expires_at`, and serializing concurrent recovery attempts via PostgreSQL row locking; generic endpoints without `leaseDurationMs` retain unchanged behavior. `PgIdempotencyRepository.complete` and `release` enforce `claimGeneration` fencing (`IdempotencyClaimLostError` mapped to `409 ERR-IDEM-001` with full Phase 3 rollback), preventing stale requests from persisting memos, completing records, or releasing a newer owner's claim.
     - **Atomic daily generation limit:** `PgMemoRepository.acquireUserAiBudgetLock` (`pg_advisory_xact_lock`) + `countUserAiInvocationsAndInFlightSince` (counting `ai_invocations` + active non-expired in-flight `idempotency_keys`) prevent concurrent requests with distinct idempotency keys from exceeding `dailyInvocationCap` while excluding expired reservations.
     - **Environment safety & route consistency:** `resolveAiPortForGeneration` permits `FakeLlmAdapter` only in explicitly allowed `development`/`test` environments with explicit opt-in (`allowDevFakeAdapter: true` or `LLM_PROVIDER=fake`), failing closed in `staging`, `preview`, `production`, and unknown environments. `/cases/[id]/runs/[runId]/memo` verifies `runId` belongs to `caseId` (`notFound()` on mismatch).
   - **Remaining Deferred to STEP-022B+ (Unauthorized):** `dossiers` migration & persistence, `EP-013` free preview endpoint, server-side free-vs-paid dossier filtering, object storage (`ADR-013`), PDF rendering (`ADR-012`), production AI provider selection (`ADR-017`), and entitlement scope / refund policy (`ADR-018`, `OQ-007`).

---

## 28. STEP-022B — Dossier Assembly, Immutable Snapshots & Free Preview (2026-12-11)

1. **Database Migration & Repository (`packages/persistence/migrations/005_dossiers.sql`, `packages/persistence/src/dossiers/`):**
   - Created `public.dossiers` (`id`, `run_id` `ON DELETE CASCADE`, nullable `memo_id` `ON DELETE SET NULL`, `version >= 1`, `format IN ('markdown', 'pdf')`, `content_hash`, nullable `storage_key`, `created_at`, `UNIQUE (run_id, format, version)`).
   - Enforced database-level immutability via `nimphy_enforce_dossier_immutability()` trigger (rejects `UPDATE` and rejects `DELETE` unless `nimphy.allow_purge = 'on'`) and least-privilege grants (`nimphy_app`: `SELECT, INSERT` only; `nimphy_purge`: no direct `INSERT`/`UPDATE`/`DELETE`).
   - Implemented `PgDossierRepository` (`createDossierSnapshot`, `createOrReuseDossierSnapshotForUser`, `getDossierByIdForUser`, `listDossiersForRunForUser`, `getLatestDossierForRunForUser`) with ownership checks (`bc.user_id = $2 AND bc.status <> 'pending_deletion'`).
   - **Concurrency-Safe Versioning (OQ-003):** `createDossierSnapshot` and `createOrReuseDossierSnapshotForUser` acquire `pg_advisory_xact_lock(hashtextextended('dossier:' || runId || ':' || format, 0))` inside a transaction before computing `MAX(version) + 1`, with `UNIQUE (run_id, format, version)` as the final database invariant.
2. **Pure Free-Preview Projection (`packages/documents/src/preview/`):**
   - Updated `assembleDossier` and `renderDossierMarkdown` to support explicit `memo: null` (deterministic non-AI dossier assembly without loading or invoking memo/AI flows).
   - Added `projectDossierFreePreview(dossier)` returning a deeply frozen `DossierFreePreview` DTO containing only: deterministic non-AI `executiveSummary`, base `headlineMetrics`, high-level `breakEven` (preserving `unitContribution: null` with `unitContributionDisplay: 'Unavailable'`), `missingEvidenceWarnings`, `disclaimers` (including `SCENARIO_DISCLAIMER_TEXT`), and static `lockedSections` metadata.
   - Structurally excludes detailed scenario tables (`low`/`high`/royalty/cost/ordering), sensitivity analysis, calculation trace, full evidence items/provenance, and memo/AI content.
3. **Snapshot Orchestration & EP-013 API (`apps/web/lib/dossiers/`, `apps/web/app/api/v1/runs/[runId]/dossier/preview/route.ts`):**
   - `getDossierFreePreviewUseCase` retrieves authorized run/revision/case data, assembles and hashes the deterministic Markdown dossier (`memo: null`, `storage_key = null`) via `assembleAndRenderDossierMarkdown`, atomically reuses the latest `markdown` snapshot when `contentHash` matches (or allocates `version + 1` when content differs), and returns `{ snapshot, preview }`.
   - `GET /api/v1/runs/[runId]/dossier/preview` (`EP-013`) enforces `executeAuthenticatedRequest` (`401 ERR-AUTH-001`, `404 ERR-RES-001` for non-owned/missing/`pending_deletion`), never invokes memo/AI generation, and never exposes rendered Markdown or paid fields.
4. **Free-Preview UI (`apps/web/app/cases/[id]/runs/[runId]/dossier/page.tsx`, `apps/web/components/domain/dossier-preview-view.tsx`):**
   - Server component verifies case ownership, `pending_deletion`, and case-to-run membership (`notFound()` on mismatch), passing only `{ snapshot, preview }` to `DossierPreviewView`.
   - `DossierPreviewView` renders disclaimers, deterministic executive summary, base headline metrics, break-even summary (`Unavailable` when `unitContribution === null`), missing-evidence warnings, and locked-section explanations with zero client-side arithmetic, no payments, and no invented upgrade destination.
5. **Deferred Capabilities & Open ADRs (as of STEP-022B, 2026-12-11):**
   - PDF rendering (`ADR-012`), object storage (`ADR-013`), production AI provider selection (`ADR-017`), entitlement scope / refund policy (`ADR-018`, `OQ-007`), and paid export gating (`EP-019`, STEP-028) were deferred at STEP-022B completion. (`ADR-012` and `ADR-013` were subsequently ratified on 2026-12-12; see §29.)

---

## 29. STEP-023 Architecture Decision Ratification & Implementation Authorization (`ADR-012` & `ADR-013` Accepted — 2026-12-12)

1. **Ratified Decisions:**
   - **`ADR-012` (PDF Rendering — Accepted 2026-12-12):** Adopt **PDFKit** behind a provider-independent `PdfPort` interface, with PDFKit strictly isolated in the server-side adapter. `@nimphy/documents` remains pure and depends only on `@nimphy/domain`. PDF generation uses locally bundled licensed fonts with Unicode support, deterministic metadata (recording renderer and font bundle versions), and controlled timestamps, with zero HTML interpretation, remote resources, browser rendering, or outbound network access. STEP-023 implementation must verify Node.js 24 (`24.18.0`) and Next.js (`16.4.5`) production build compatibility.
   - **`ADR-013` (Object Storage & Historical Artifact Integrity — Accepted 2026-12-12):** Adopt a provider-independent `DossierStoragePort` backed by the official AWS SDK for JavaScript v3 with configurable endpoints. Use **RustFS** as optional local Docker development storage and **AWS S3** as the intended future production backend in a **separate AWS account for Nimphy** (Fluxora's AWS credits are not allocated to Nimphy). No AWS resources, buckets, credentials, or cloud provisioning are permitted during local STEP-023 development.
2. **Historical Artifact Integrity (`dossier_artifacts` vs `dossiers.storage_key`):**
   - Evaluated `public.dossiers.storage_key` (`005_dossiers.sql`) and confirmed it must **not** be overloaded to represent both artifacts.
   - STEP-023 will introduce a separate `dossier_artifacts` table linked to the immutable `dossiers` row (`dossier_id REFERENCES dossiers(id) ON DELETE CASCADE`, `UNIQUE (dossier_id, artifact_kind)`, `UNIQUE (object_key)`) to store two distinct immutable artifacts: (1) canonical validated `DossierDocument` serialization, and (2) rendered PDF bytes — each with its own `object_key`, `sha256_hash`, `byte_length`, and `content_type` (plus `renderer_version` and `font_bundle_version` for PDF artifacts). PostgreSQL remains authoritative for versioning, ownership, hashes, artifact references, and lifecycle state; object storage holds binary artifacts only.
3. **Preserved Boundaries, Purge Lifecycle & Authorization:**
   - Full paid PDF downloads and `EP-019` remain **STEP-028**; no payments or entitlement implementation in STEP-023.
   - `ADR-017`, `ADR-018`, and `OQ-007` remain **OPEN**; no AWS deployment or cloud spending now.
   - **External-object purge lifecycle (STEP-023 & STEP-030):** STEP-023 introduces persistent canonical dossier and PDF artifacts and includes durable, retryable deletion handling for those artifacts when a case is purged (deleting external objects before the PostgreSQL row delete while authoritative keys are still known, recording `purge_last_error`/`purge_attempts` on failure, and preserving database/object-storage consistency and crash recoverability per doc 06 §8). STEP-030 may extend or generalize stored-file deletion for later capabilities and completes full account deletion, redaction, tombstoning, and the deletion ledger.
   - **Next Authorized Step:** **STEP-023** is explicitly authorized for implementation by the product owner (with `ADR-012` and `ADR-013` Accepted on 2026-12-12).

---

## 30. STEP-023 — PDF Rendering, Immutable Artifacts & S3-Compatible Object Storage (2026-12-12)

1. **Pure Ports & Canonical Serialization (`@nimphy/documents`):**
   - Added provider-independent `PdfPort` and `DossierStoragePort` contracts (`packages/documents/src/ports/`), keeping `@nimphy/documents` strictly dependent on `@nimphy/domain` only.
   - Added `serializeCanonicalDossierDocument` and `parseAndValidateCanonicalDossierDocument` (`packages/documents/src/canonical/canonical-document.ts`) with three distinct hashes (`canonicalDocumentHash`, `logicalArtifactHash`, `pdfBytesHash`) and tenant/case/dossier-version-scoped object keys (`dossiers/{userId}/{caseId}/{dossierId}/canonical/{hex}.json`, `dossiers/{userId}/{caseId}/{dossierId}/pdf/{hex}.pdf`).
2. **Server-Side PDFKit Adapter (`apps/web/lib/dossiers/pdfkit-adapter.ts`):**
   - Pinned `pdfkit@0.21.0`, `@types/pdfkit@0.17.7`, and locally bundled `dejavu-fonts-ttf@2.37.3` (`apps/web/assets/fonts/dejavu-2.37.3/`), with `serverExternalPackages: ['pdfkit']` in `apps/web/next.config.mjs`.
   - Enforces controlled metadata timestamps, repeated headers/footers, pagination, `unitContribution: null` as `Unavailable`, `normalizeUntrustedText`, zero HTML/JS evaluation, and zero outbound network calls; verified repeat-render byte-identical determinism.
3. **S3-Compatible Object Storage & RustFS (`apps/web/lib/dossiers/s3-storage-adapter.ts`, `docker-compose.yml`, `scripts/run-storage-tests.mjs`):**
   - Pinned `@aws-sdk/client-s3@3.1189.0` behind `DossierStoragePort` with HTTPS enforcement for non-local endpoints, SHA-256 verification on upload/download, idempotent reuse, and collision rejection.
   - Added optional `docker-compose.yml` (`--profile storage`, `rustfs/rustfs:1.0.7`) and `pnpm test:storage` integration suite against real RustFS `1.0.7`.
4. **Migration 006, Upload Recovery & Durable Purge (`packages/persistence/migrations/006_dossier_artifacts_and_lifecycle.sql`, `packages/persistence/src/dossiers/`, `packages/persistence/src/cases/case-purge.ts`):**
   - Added immutable `public.dossier_artifacts`, crash-recoverable `public.dossier_upload_intents`, and mutable purge ledger tables `public.case_purge_jobs` + `public.case_purge_object_tasks` with `SECURITY DEFINER` lifecycle functions (`nimphy_prepare_case_purge`, `nimphy_record_case_purge_task_result`, `nimphy_record_case_purge_failure`, `nimphy_list_pending_deletion_cases`, and updated `nimphy_purge_business_case`).
   - Added `generateDossierPdfArtifactsUseCase`, `reconcileOrphanedDossierUploads`, and `loadAndVerifyCanonicalDossierFromStorage` (`apps/web/lib/dossiers/generate-pdf-use-case.ts`) using `preparePdfUploadIntent` (pre-allocating and persisting `target_dossier_id` + version-scoped keys before external upload, reusing identical intents on crash/retry, and reusing existing completed dossier versions on repeat calls) without exposing `EP-019` or bypassing paid memo/entitlement boundaries.

---

## 31. STEP-024 — ADR-018 / OQ-007 Ratification, Payments Schema & Pure State Machines (2026-12-13)

1. **Ratified Decisions (`ADR-018` Accepted & `OQ-007` Closed on 2026-12-13):**
   - **Per-case `dossier_export` entitlement:** A single successful purchase covers eligible dossier exports associated with that business case across its calculation runs, revisions, and regenerated dossier versions (no per-revision/per-dossier purchase; no subscriptions or recurring billing).
   - **Refund & reversal policy:** Verified refunds revoke the active entitlement with `revoke_reason = 'refund'`; verified payment reversals revoke with `revoke_reason = 'reversal'`.
   - **Case deletion:** Requires explicit `acknowledgePaidLoss = true` before deleting a case with an active entitlement (`409 ERR-LIFE-002` otherwise). Phase 1 atomically revokes the entitlement (`revoke_reason = 'case_deleted'`) and expires eligible unpaid open orders without initiating or implying a refund; `CAPTURE_REQUESTED` continues to block deletion with `409 ERR-LIFE-001`.
   - **Grant authority invariant:** Entitlements are granted only after validated payment completion through the canonical `settleCapture` transaction, never from browser redirects or client-supplied data.
2. **Database Migration (`packages/persistence/migrations/007_payments_schema.sql`):**
   - Added `price_points`, `orders` (with `orders_one_open_per_case` partial unique index), `payment_events` (with `payment_events_due` partial index and `nimphy_enforce_payment_event_immutability()` trigger enforcing append-only identity/summary columns, immutable resolved `order_id`, and a one-way `raw_body` redaction lifecycle where `raw_body` can only transition from non-null to `NULL` with `raw_body_redacted_at` set, cannot be replaced or restored, and `raw_body_redacted_at` cannot be arbitrarily set, modified, or cleared), and `entitlements` (with `UNIQUE (order_id)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, `CHECK ((status = 'revoked') = (revoke_reason IS NOT NULL))`, and `CHECK (status = 'revoked' OR case_id IS NOT NULL)`).
   - Enforced `ON DELETE RESTRICT` on user/order financial links and `ON DELETE SET NULL` on `orders.case_id` and `entitlements.case_id`, with least-privilege grants for `nimphy_app` and revocations for `nimphy_purge`.
3. **Pure Payment State Machines (`packages/payments/src/`):**
   - Added `evaluateOrderTransition`, `isOpenOrderStatus`, `isUnpaidExpirableOrderStatus` (`order-state-machine.ts`), `settleCapture` (`settle-capture.ts`), and `computeWebhookRetryDelaySeconds` / `DEFAULT_MAX_WEBHOOK_ATTEMPTS` (`webhook-backoff.ts`) depending strictly on `@nimphy/domain`, verified at 100% branch coverage.
4. **Persistence Claim/Lease & Case-Deletion Guards (`packages/persistence/src/payments/`, `packages/persistence/src/cases/case-repository.ts`, `apps/web/lib/cases/use-cases.ts`):**
   - Added `claimPaymentEventForProcessing` and `fetchDuePaymentEventIds` (`FOR UPDATE SKIP LOCKED`) for retry-safe webhook lease claiming.
   - Updated `PgCaseRepository.requestCaseDeletion` (following global lock order `business_cases → orders → entitlements`) and `requestCaseDeletionUseCase` to enforce `ERR-LIFE-001` (`CAPTURE_REQUESTED`), `ERR-LIFE-002` (unacknowledged active entitlement), and atomic phase-1 entitlement revocation (`case_deleted`) + unpaid open order expiry (`EXPIRED`).
   - PayPal integration (`STEP-025`), checkout/capture (`STEP-026`), webhook HTTP intake (`STEP-027`), and export gating (`STEP-028`) remain out of scope until separately authorized.
5. **Verification Coverage Notes:**
   - `pnpm typecheck` (`pnpm -r run typecheck`) reports `Scope: 8 of 9 workspace projects` because all 8 deployable/library packages (`@nimphy/web`, `@nimphy/domain`, `@nimphy/calc-engine`, `@nimphy/rules`, `@nimphy/ai`, `@nimphy/documents`, `@nimphy/payments`, `@nimphy/persistence`) run `tsc --noEmit`, while the 9th workspace project is the root `nimphy@0.1.0` orchestrator package (skipped by `pnpm -r` to avoid recursion). Root-level TypeScript files (`tests/**/*.ts`, `vitest.config.ts`, `playwright.config.ts`) are outside `pnpm -r run typecheck` and are verified via `eslint .` and `vitest`/`playwright` execution.
6. **PostgreSQL Compatibility Follow-Up (`18.6` Primary & `16.16` Compatibility Lane):**
   - **Local & CI Version Policy:** PostgreSQL `18.6` is the primary local development and test version (`scripts/run-db-tests.mjs` defaults to PostgreSQL 18 when installed locally). `.github/workflows/ci.yml` (`database-integration`) runs the identical bootstrap, migration, rule-publisher finalization, and `pnpm test:db` suite against pinned `postgres:18.6` (primary) and `postgres:16.16` (backward-compatibility). `tests/db-connections.test.ts` verifies the matrix-based `database-integration` job configuration (`18.6` primary, `16.16` compatibility, `postgres:${{ matrix.pg-version }}`, parameterized bootstrap/migration step names, and credential/URL contracts).
   - **Rationale for Dual-Version CI:** Testing both versions preserves PostgreSQL 16 compatibility while developing on PostgreSQL 18.6 and catches cross-version SQL/diagnostic differences (e.g., `ON DELETE RESTRICT` reports SQLSTATE `23503` on PostgreSQL 16 vs `23001` on PostgreSQL 18; `tests/db/step-024-payments-schema.db.test.ts` accepts `23001` or `23503` while asserting exact constraint name `orders_user_id_fkey`).
   - **Production Version:** The production PostgreSQL version remains **undecided** until the hosting/deployment decision (`ADR-010`) is made.
   - STEP-024 learning documents are stored under `learning/implementation/step-24-implementation.md`, `learning/interviews/step-24-interviews.md`, and `learning/notes/step-24-notes.md`.

---

## 32. STEP-025 (Superseded Historical Record) — Legacy PayPal Orders v2 Work (Retired)

> **Historical Note (Retired in STEP-025):** The pre-pivot PayPal Orders v2 application code originally drafted under `ADR-018` (`PayPalPort`, `PaymentError` hierarchy, `FakePayPalAdapter`, `PayPalSandboxAdapter`, `paypal-config.ts`, `PgOrderRepository`, `createOrderApi`, `DossierCheckoutPanel`, and one-time order/price-point use-cases) was **permanently removed** during the `STEP-025` subscription-first cleanup (`ADR-028`). Migration `007_payments_schema.sql` tables (`price_points`, `orders`, `entitlements`, `payment_events`), `STEP-024` pure state machines, and historical records remain intact, with read-only `ADR-018` compatibility provided by `PgHistoricalCaseEntitlementRepository`. The summary below is retained solely as a historical record of the superseded pre-pivot work.

1. **Complete Provider Port, Errors & Deterministic UUIDv5 (`packages/payments/src/`):**
   - `PayPalPort` (`packages/payments/src/paypal/port.ts`) exposes all four roadmap-required provider operations (`createOrder`, `getOrder`, `captureOrder`, `verifyWebhookSignature`) with strongly typed request/result contracts, `formatMinorUnitsForPayPal` (`Money.toDecimalString()`), and `parsePayPalAmountToMinorUnits` (`Money.fromDecimal()`), keeping `@nimphy/payments` strictly dependent on `@nimphy/domain` only.
   - `PaymentError` hierarchy (`PaymentConfigError`, `PayPalAuthError`, `PayPalUnavailableError`, `PayPalRequestRejectedError`, `PayPalResponseInvalidError`) in `packages/payments/src/errors/payment-error.ts` with `redactString` scrubbing.
   - Pure TypeScript RFC 4122/9562 UUIDv5 (`computeUuidV5`, `derivePayPalCreateOrderRequestId`, `derivePayPalCaptureOrderRequestId`) in `packages/payments/src/paypal/uuidv5.ts`, producing deterministic 36-character request IDs (`<= 38`-char PayPal limit) distinct per operation.
   - Deterministic `FakePayPalAdapter` (`packages/payments/src/paypal/fake-adapter.ts`) implements all four `PayPalPort` operations with `PayPal-Request-Id` idempotency simulation, `approveOrder` test helper, call recording, and configurable failure/sequence modes.
2. **Order Repository (`packages/persistence/src/payments/order-repository.ts`):**
   - Added `PgOrderRepository` (`listActivePricePoints`, `beginCreateOrderTx`, `completeCreateOrderTx`, `failCreateOrderTx`, `getOrderByIdForUser`, `getLatestOpenOrderForCaseForUser`, `hasActiveEntitlementForCaseForUser`) over Migration 007 (`price_points`, `orders`, `entitlements`) using global lock order `business_cases -> orders`.
3. **Sandbox Configuration, OAuth2 & REST Adapter (`apps/web/lib/payments/`):**
   - `resolvePayPalSandboxConfigFromEnv` (`paypal-config.ts`) fails closed unless `PAYPAL_ENV === 'sandbox'` and required sandbox credentials/URLs are present (no live endpoint or credential fallback), with explicit per-operation timeouts (`oauthTimeoutMs`, `orderCreateTimeoutMs`, `orderReadTimeoutMs`, `orderCaptureTimeoutMs`, `webhookVerifyTimeoutMs`).
   - `PayPalSandboxAdapter` (`paypal-sandbox-adapter.ts`) implements OAuth2 client-credentials (`POST https://api-m.sandbox.paypal.com/v1/oauth2/token`) with in-memory token caching, single-flight concurrency deduplication (`inFlightTokenPromise`), explicit request timeouts, 401 refresh-and-retry, strict response/URL validation, secret redaction, and boundary-safe error classification (`401`/`403` → `PayPalAuthError`; `408`/`429`/`>=500` and `409` on `createOrder` → `PayPalUnavailableError` so ambiguous outcomes preserve local `CREATED` orders; definitive 4xx → `PayPalRequestRejectedError`).
4. **API Endpoints & Checkout UI (`apps/web/lib/payments/`, `apps/web/app/api/v1/`, `apps/web/components/domain/`):**
   - Implemented `EP-015` (`GET /api/v1/price-points/active`), `EP-016` (`POST /api/v1/cases/[caseId]/orders` with required `Idempotency-Key` lease, server-authoritative `price_points` snapshot, Tx A -> PayPal -> Tx B separation, and no entitlement grant), and `EP-017` (`GET /api/v1/orders/[orderId]`).
   - Added `createOrderApi` (`apps/web/lib/api/client.ts`) and `DossierCheckoutPanel` (`apps/web/components/domain/dossier-checkout-panel.tsx`) integrated into `DossierPreviewView` and `/cases/[id]/runs/[runId]/dossier`.
5. **Documentation, Live Sandbox Status & Deferred Capabilities:**
   - Updated `docs/architecture/08-event-schema-and-payment-lifecycle.md` §0 with PayPal API facts verified against `developer.paypal.com` on 2026-12-15 (including `verification_status: "SUCCESS" | "FAILURE"` and `PayPal-Request-Id` 6h default v2 retention) and `docs/architecture/10-frontend-architecture.md` §12 with STEP-025 checkout UI scope.
   - **Live Sandbox Verification Status (2026-12-19 Update):** Live smoke verification against `https://api-m.sandbox.paypal.com` using `apps/web/.env.local` sandbox credentials succeeded on 2026-12-19: `POST /v1/oauth2/token` returned HTTP `200` (`Bearer`, `expires_in: 32206`), `POST /v2/checkout/orders` created sandbox order `99H60532630054058` (`PAYER_ACTION_REQUIRED`) with `https://www.sandbox.paypal.com/` approval URL, `PayPal-Request-Id` replay returned the identical order ID (`200`), and `GET /v2/checkout/orders/99H60532630054058` verified `custom_id` and `USD 59.00`. Interactive browser login/buyer approval on PayPal's hosted checkout page was not manually clicked through.
   - **Audit Hardening (2026-12-19):** Added `pg_advisory_xact_lock(hashtextextended('order_create:' || caseId, 0))` and active-entitlement guard (`already_entitled` -> `409 ERR-PAY-003`) to `PgOrderRepository.beginCreateOrderTx`, classified `409` on `PayPalSandboxAdapter.captureOrder` as `PayPalUnavailableError`, and added `DossierCheckoutPanel` component + `axe-core` accessibility tests.
   - **Deferred Capabilities (Pre-Pivot Plan vs. `ADR-027`):** At `STEP-025` completion, application capture orchestration (`EP-023`, `captureOrder` use-case, `settleCapture` wiring, `/checkout/return`), webhook HTTP intake/processing (`EP-020`), refunds/reversals, reconciliation, and export gating (`EP-019`) were deferred to the original pre-pivot `STEP-026`–`STEP-029` plan (`PayPalPort.captureOrder` and `verifyWebhookSignature` are provider-boundary contracts only and were not wired into application flows in `STEP-025`). Following the `ADR-027` subscription-only billing pivot (§33), those unimplemented one-time `STEP-026`–`STEP-029` steps were superseded; `STEP-026`–`STEP-039` now govern subscription onboarding, provider-neutral extraction (`STEP-029`), subscription entitlement gating (`STEP-035`), and retirement of the one-time checkout UI (`STEP-038`).
   - STEP-025 learning documents are stored under `learning/implementation/step-25-implementation.md`, `learning/interviews/step-25-interviews.md`, and `learning/notes/step-25-notes.md`.

---

## 33. Subscription-Only Commercial Model & Master Roadmap (`STEP-001`–`STEP-067`, 2026-12-21)

1. **Owner Commercial Direction & Governance (`ADR-028` Accepted, `ADR-027` Proposed):**
   - Confirmed Nimphy's commercial model is **subscription-only** with **exactly three plans**: `Free` (permanent free tier with meaningful `CALCULATE` access and limited calculations), `Creator` (monthly/annual), and `Publisher` (monthly/annual). One-time purchases, per-dossier payments, pay-per-export purchases, and standalone one-time calculation purchases are explicitly prohibited.
   - `ADR-018` (`Accepted` 2026-12-13) is preserved as the historical record for `STEP-024` (`007_payments_schema.sql`) and superseded for all product offerings by `ADR-028` (`Accepted` 2026-12-21) and `ADR-027` (`Proposed`).
2. **Revised `STEP-025` Target Scope & Legacy Reconciliation:**
   - `STEP-025` was redefined as **Subscription-First Commercial Foundation** and is **Implemented & Remediated (2026-12-21)** (§35).
   - Existing legacy PayPal Orders v2 endpoints (`EP-015`, `EP-016`, `EP-017`) are **permanently retired** (`410 ERR-PAY-006` tombstones), and all obsolete Orders v2 application code (`PayPalPort`, `PayPalSandboxAdapter`, `FakePayPalAdapter`, `PgOrderRepository`, `DossierCheckoutPanel`, `createOrderApi`) has been removed. Historical Migration `007` tables and records remain intact and read-only (`PgHistoricalCaseEntitlementRepository` for `ADR-018` compatibility).
3. **Complete Master Roadmap (`STEP-001`–`STEP-067`):**
   - `STEP-001`–`STEP-024`: Preserved intact (`CALCULATE` core & historical payments schema).
   - `STEP-025`–`STEP-039`: Subscription-first commercial foundation, provider onboarding (`STEP-026`), policy ratification (`STEP-027`), schema/adapters/India UPI AutoPay/International PayPal Subscriptions/webhooks/renewals/shared entitlements/management/reconciliation/legacy retirement/E2E.
   - `STEP-040`–`STEP-043`: Data lifecycle (`ADR-021`), security hardening, observability/restore, and initial release gate.
   - `STEP-044`–`STEP-062`: Remaining `CALCULATE` enhancements (`044`–`045`), `DISCOVER` (`046`–`048`), `VALIDATE` (`049`–`051`), `CREATE` (`052`–`055`), `PRODUCE` (`056`–`059`), and `OPTIMISE` (`060`–`062`).
   - `STEP-063`–`STEP-067`: Production-readiness, compliance, disaster recovery, operational runbooks, and final go-live release gates.
4. **Unresolved Owner & Provider Decisions:**
   - Final monthly/annual pricing, `Free` calculation quota, `Creator` vs `Publisher` boundaries, AI usage limits, trials, discounts, renewal/grace/cancellation/refund policies (`OQ-015`–`OQ-017`), India PSP selection & PayPal Subscriptions eligibility (`OQ-018`), production AI provider (`ADR-017`), and legal/tax/retention decisions (`OQ-009`, `OQ-011`, `RISK-027`) remain **OPEN**.

---

## 34. Version 2 Financial Cost Model & Engine `0.2.0` (2026-12-19)

1. **Four-Way Cost Separation (Preventing Double Counting):**
   - **Rule Pack-Calculated Platform Cost:** Deterministic printing or digital delivery cost derived from the active Rule Pack (`printCost` or `deliveryCost`).
   - **Platform Cost Override (`platformCostOverride`, optional):** User-provided per-unit platform cost that **replaces** the Rule Pack-calculated platform cost when supplied; it is never added on top of the Rule Pack cost.
   - **Additional Per-Unit Expenses (`additionalUnitCosts[]`):** Additive variable per-unit expenses (e.g., fulfillment fee, packaging, payment processing fee). Excluded from scenario `costVariancePercent`.
   - **Fixed Expenses (`fixedCosts[]`):** One-time upfront expenses (e.g., editing, cover design) used exclusively in break-even analysis, never included in per-unit variable cost.
2. **Versioned Input Schema (`inputsSchemaVersion: 1 | 2`):**
   - `ValidatedCaseInputsV1Dto` (`inputsSchemaVersion: 1`) retains legacy `unitProductionCost` untouched for historical revisions.
   - `ValidatedCaseInputsV2Dto` (`inputsSchemaVersion: 2`) introduces `platformCostOverride?` and `additionalUnitCosts: readonly ValidatedAdditionalUnitCostDto[]`.
   - `validateSaveRevisionBodyResult` dispatches strictly by `inputsSchemaVersion`, rejects unsupported versions, and preserves strict unknown-key validation (e.g., `unitProductionCost` is rejected in v2; v2 fields are rejected in v1).
   - No database migration was required because `case_revisions.inputs` (`jsonb`) and `case_revisions.inputs_schema_version` (`int`) already store versioned payloads without schema-version constraints.
3. **v1 → v2 Compatibility Adapter & Immutability:**
   - **Calculation-time (`resolveCalculationCostInputs`):** Accepts the validated `ValidatedSaveRevisionInput` discriminated union and dispatches strictly on `validatedRevision.inputsSchemaVersion` (no JSON-field-presence fallback): v1 maps legacy `unitProductionCost` → `platformCostOverrideMinor` with `additionalUnitCosts: []`; v2 consumes `platformCostOverride` and `additionalUnitCosts` directly.
   - **Persisted Revision Runtime Validation (`validatePersistedRevisionInputs`):** Both `runCalculationUseCase` and `getCalculationRunUseCase` validate persisted `case_revisions.inputs` (PostgreSQL `jsonb`) against the stored `case_revisions.inputs_schema_version` using `validateSaveRevisionBodyResult()` immediately after loading the revision and before any nested property access, list-price equality check, evidence computation, idempotency lookup, Rule Pack selection, or engine calculation. Because TypeScript type assertions are erased at compile time and cannot verify database JSONB, invalid persisted data (unsupported versions, v1/v2 field mismatches, malformed structures, invalid money/currency/scenarios) fails closed with sanitized `500 ERR-SYS-001` (preserving `correlationId` and leaking no raw DB values).
   - **Edit-time (`createInitialCaseInputsState`):** Maps v1 `unitProductionCost` → `platformCostOverride` (preserving `value`, `provenance`, and `evidenceRefs`) without mutating the historical v1 revision. Subsequent saves create a new `inputsSchemaVersion: 2` revision.
   - **Evidence UI (`CaseEvidenceView` & `case-evidence-view.tsx`):** Preserves the revision's actual `inputsSchemaVersion` from `getRevisionUseCase`, keeping `unitProductionCost` targets for v1 and `platformCostOverride` / `additionalUnitCosts[i]` targets for v2. Form rows use stable `clientId` keys so removing an expense row never transfers its `evidenceRefs` to a neighboring row.
4. **Calculation Semantics & Engine Versioning (`@nimphy/calc-engine` `0.2.0`):**
   - `CALC_ENGINE_MODULE_VERSION` and `@nimphy/calc-engine/package.json` bumped from `0.1.0` to `0.2.0`. Historical `0.1.0` `calculation_runs` remain immutable and readable.
   - Effective platform cost = `platformCostOverride` if provided, else Rule Pack platform cost.
   - Varied platform cost = `effectivePlatformCost * (100 + costVariancePercent) / 100`.
   - Total variable cost per unit = `variedPlatformCost + sum(additionalUnitCosts)`.
   - Unit contribution = `grossRoyaltyPerUnit - totalVariableCostPerUnit`.
   - Traces in `per-unit`, `scenarios`, and `break-even` record Rule Pack platform cost, effective cost source (`rule_pack` vs `override`), effective and varied platform costs, additional per-unit expense breakdown, and total variable cost.
5. **Learning Note:** Detailed formulas, design decisions, and double-counting examples are documented in `learning/notes/v2-financial-cost-model.md`.

---

## 35. STEP-025 (Revised) — Subscription-First Commercial Foundation (2026-12-21)

1. **Three-Plan Subscription-Only Catalogue (`packages/payments/src/subscriptions/`):**
   - `listCanonicalPlanCatalog` and `getCanonicalPlan` establish the provider-independent three-plan catalogue: `Free` (`free_permanent`, permanent free tier), `Creator` (`creator_monthly`, `creator_annual`), and `Publisher` (`publisher_monthly`, `publisher_annual`).
   - Exact paid prices and `Free` calculation quotas remain `pending_policy` (server-authoritative configurable, never invented or hard-coded) until ratified in `STEP-027` (`OQ-015`).
2. **Subscription Lifecycle, Entitlements & Provider Port (`packages/payments/src/subscriptions/`):**
   - Pure `evaluateSubscriptionTransition` and `isSubscriptionAccessEligible` implement the 11-state Subscription lifecycle from `doc 08 §15.2` with zero wall-clock (`Date.now()`) or I/O dependencies.
   - `resolveSubscriptionEntitlements`, `evaluateCapabilityAccess`, and `evaluateCalculationQuotaAccess` decouple all six product pillars from billing providers, enforcing `Free` limits on usage/capabilities without compromising calculation math, and honoring historical `ADR-018` per-case entitlements read-only without reinterpreting them as subscriptions.
   - `SubscriptionProviderPort` and deterministic `FakeSubscriptionProviderAdapter` establish the provider-independent recurring PSP boundary (`STEP-030` India UPI AutoPay / `STEP-031` International PayPal Subscriptions remain out of scope).
3. **Migration 008 & Persistence (`packages/persistence/`):**
   - Forward-only `008_subscription_foundation.sql` creates `subscription_plans` (seeded with the 5 canonical plan entries in `pending_policy` state), `subscriptions` (enforcing at most one non-terminal subscription per user via `subscriptions_one_non_terminal_per_user`), and `subscription_entitlements`, with least-privilege `nimphy_app` / `nimphy_purge` grants.
   - `PgSubscriptionRepository` provides server-authoritative plan lookup, current user subscription lookup, calculation usage counting (excluding `pending_deletion` cases), and advisory-locked pending subscription creation.
4. **STEP-025 Final Remediation & Roadmap Reconciliation (2026-12-21):**
   - **Legacy One-Time Purchase Endpoints Retired (`410 ERR-PAY-006`) & Code Removed:** `GET /api/v1/price-points/active` (`EP-015`), `POST /api/v1/cases/[caseId]/orders` (`EP-016`), and `GET /api/v1/orders/[orderId]` (`EP-017`) are decoupled from legacy payment dependencies, remain authenticated (`401 ERR-AUTH-001`), and return `410 ERR-PAY-006` without invoking PayPal, writing orders, or granting entitlements. All obsolete Orders v2 application code has been permanently removed, while historical Migration `007` tables/records remain intact and read-only via `PgHistoricalCaseEntitlementRepository`.
   - **Calculation Idempotency & Quota Ordering:** `runCalculationUseCase` now authenticates/verifies ownership, validates persisted revision inputs & `listPrice` invariants, and resolves `findRunByRequestIdentity` **before** calling `assertCalculationQuotaAllowedUseCase`, ensuring valid idempotent replays succeed even after quota exhaustion.
   - **Period-Usage Semantics & Explicit Policy Gate:** `getUserEntitlementSummaryUseCase` and `evaluateCalculationQuotaAccess` never represent lifetime counts as current-period usage (`used: null`, `periodStatus: 'pending_policy'`, `lifetimeUsed` labelled separately when no period boundary exists). `NIMPHY_FREE_CALCULATION_LIMIT` activates enforcement only when `NIMPHY_FREE_QUOTA_POLICY_STATUS=configured` is explicitly set (failing closed if configured without a determinable period boundary). Concurrency-safe quota enforcement remains in `STEP-035`.
   - **Lifecycle Runtime Hardening:** `evaluateSubscriptionTransition` safely rejects unknown runtime `currentStatus` values without throwing.
   - **Roadmap Scope Reconciliation:** Forward-only `008_subscription_foundation.sql`, `SubscriptionProviderPort`, and `FakeSubscriptionProviderAdapter` are recorded under `STEP-025`; `STEP-028` owns the remaining schema expansion via Migration `009` (`recurring_payments`, `settlement_records`, generalized `webhook_events`), and `STEP-029` owns provider-contract hardening, contract tests, and provider-neutral utility extraction. Production provider integrations (`STEP-030`/`STEP-031`) and policy ratification (`STEP-027`) remain unimplemented/pending.
5. **Server APIs & Customer-Facing UI (`apps/web/`):**
   - Added `GET /api/v1/plans` and `GET /api/v1/subscriptions/me` backed by `listSubscriptionPlansUseCase` and `getUserSubscriptionMeUseCase`, plus optional `assertCalculationQuotaAllowedUseCase` gating in `runCalculationUseCase` / `handleRunCalculation`.
   - Rendered `SubscriptionPlanStatusPanel` in `DossierPreviewView` and `/cases/[id]/runs/[runId]/dossier` with zero one-time checkout CTAs or client order methods remaining in the codebase.

---

## 36. STEP-026 — External Payment Provider Onboarding & Eligibility Gate (2026-12-22)

1. **Research & Decision-Gate Deliverable (`docs/step-026-provider-eligibility-report.md`):**
   - Completed evidence-backed eligibility investigation across **Cashfree**, **Razorpay** (domestic India UPI AutoPay & international recurring cards), and **PayPal India** (Subscriptions REST API), grounded in RBI's _Digital Payments – E-mandate Framework, 2026_ (`https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9`, published & effective `2026-04-21`, repealing/consolidating 2019–2024 e-mandate circulars) and NPCI UPI AutoPay guidelines.
   - **India Domestic UPI AutoPay Verdict:** **Razorpay** is `CONDITIONALLY_ELIGIBLE` for both monthly and annual UPI AutoPay (explicit `yearly` support and Dynamic QR documented, pending KYC, live website policies, and explicit UPI AutoPay activation). **Cashfree** is `CONDITIONALLY_ELIGIBLE` for monthly UPI AutoPay and `UNKNOWN_NEEDS_CONFIRMATION` for annual UPI AutoPay due to a public documentation discrepancy (`upi-autopay` Rules page lists `YEAR` interval `1`, whereas `faq` lists UPI frequencies as `daily`, `weekly`, `monthly`, and `ad-hoc`, omitting `yearly`). Cashfree's UPI AutoPay developer docs specify `1 + 3` (`4` total attempts, ≥1 hour apart) for eligible temporary customer-side debit failures and no retries for broken/revoked mandates or regulatory/banking blocks, whereas marketing pages claim 9 retries (unreconciled).
   - **International Recurring Verdict (Conditional Three-Way Evaluation):** **Cashfree International Recurring Cards** (Card SI, distinct from IPG 140+ currencies/Pay Native) and **Razorpay International Recurring Cards** (tokenised Card SI across 100+ currencies, INR settlement) are both `CONDITIONALLY_ELIGIBLE` pending written provider confirmation and account underwriting. **PayPal India** is `NOT_ELIGIBLE` for `INR` or domestic Indian payments, and `CONDITIONALLY_ELIGIBLE` / `UNKNOWN_NEEDS_CONFIRMATION` for international non-INR Subscriptions REST API production access (select-partner / BN-code restrictions on partner flows; Orders v2 sandbox credentials do not prove production access; March 28, 2024 merchant-fee schedule requires current written confirmation; RBI Purpose Code not selected here and requires CA/bank/provider matching).
   - **RBI / NPCI Regulatory Implications:** Ordinary SaaS subscriptions like Nimphy are governed by the **₹15,000** per-transaction no-AFA threshold (the ₹1,00,000 exception is restricted to Mutual Funds, Insurance, and Credit Cards). Issuers handle mandate registration, AFA, ≥24-hour pre-transaction notifications, and customer modify/withdraw controls; acquirers ensure merchant compliance; Nimphy is responsible for compliant PSP integration, idempotent webhook handling, and website disclosures.
2. **Non-Code Gate Artifacts & Architectural Alignment:**
   - Produced non-sent provider outreach drafts (Draft A: Cashfree/Razorpay; Draft B: PayPal India), an owner onboarding checklist (`KNOWN_FROM_REPOSITORY`, `OWNER_DECISION_REQUIRED`, `PROVIDER_CONFIRMATION_REQUIRED`, `LEGAL_OR_TAX_CONFIRMATION_REQUIRED`), and `STEP-028`/`STEP-029` architectural guidance confirming `SubscriptionProviderPort` (`packages/payments/src/subscriptions/provider-port.ts`) already isolates regional providers and currencies without domain leakage.
   - **No payment adapter code, migrations, or commercial policy approvals** were made in `STEP-026`. `OQ-018` remains `OPEN` pending external owner KYC and written provider confirmations; `ADR-027` remains `Proposed`.

---

## 37. STEP-027 — Subscription Product, Pricing, Quota & Lifecycle Policy Ratification (2026-12-22; Updated 2026-12-23 — Pending Owner Approval)

1. **Commercial Policy & Owner-Decision Package (`docs/step-027-subscription-commercial-policy.md`):**
   - **USD Base, Annual Discount & Dynamic INR Pricing (`OQ-015-03` & `OQ-015-05` Owner-Confirmed; Monthly Base Prices & Operational FX Decisions Pending):** Evaluated 9+ official publishing/creator SaaS comparators (accessed `2026-12-22`) and three pricing approaches. Per the owner's explicit decision (`OQ-015-05` **Confirmed**), annual billing provides **one month free** (**11× monthly price**, an **8.33% discount**). Proposed USD base prices remain `PROPOSED — OWNER APPROVAL REQUIRED`: `Free` (**$0/mo**, **$0/yr**), `Creator` (**$20/mo**, derived **$220/yr**), `Publisher` (**$40/mo**, derived **$440/yr**). Per the owner's explicit decision (`OQ-015-03` **Confirmed**), static INR catalogue prices are prohibited; Indian `INR` customer quotes are dynamically derived via `INR price = USD price × current USD/INR exchange rate` (independent monthly/annual calculation, consistent comparison snapshot). Commercial policy distinguishes: (1) prohibited static INR catalogue prices, (2) dynamically calculated INR customer quotes (display + checkout refresh), and (3) persisted confirmed INR subscription amounts and immutable FX snapshots at subscription creation (with no silent FX-driven repricing of active subscriptions). Regional currency routing (`OQ-015-04`) and five operational FX decisions remain open pending owner approval: authoritative FX provider/source (`OQ-015-14`), rate freshness and quote validity (`OQ-015-15`), INR rounding (`OQ-015-16`), FX service outage behaviour (`OQ-015-17`), and any FX-based repricing of existing subscriptions (`OQ-016-08`).
   - **Free Plan & Quotas (Pending Owner Approval):** Permanent `Free` proposed at **10 persisted calculation runs per UTC calendar month** (aligning with `STEP-025` idempotency-before-quota ordering and non-restoration on deletion), up to **3 active cases**, Free Dossier Preview (`EP-013`), **0 AI memos**, and **0 exports**. `Creator` proposed at **100 runs / 25 AI memos / 30 exports / 25 active cases / 100 MB**; `Publisher` at **500 runs / 100 AI memos / 150 exports / 150 active cases / 500 MB** plus multi-title `OPTIMISE` analytics.
   - **Unit Economics & Cost Model v2:** Modelled low, typical, high, heavy-AI, and heavy-export scenarios against `$20`/`$40` USD base and dynamically converted INR, explicitly marking `ADR-017` LLM token rates, `ADR-010` hosting/DB costs, and contracted PSP rates as unknown/unvalidated, demonstrating why hard monthly AI caps are mandatory to protect contribution margins.
   - **Lifecycle, Trials, Tax & RBI ₹15,000 AFA Policy:** Recommended no paid card-upfront trial at launch; PSP retry window (`PAST_DUE` → `RETRY_PENDING`) + **7-day `GRACE_PERIOD`**; `CANCELLED_AT_PERIOD_END`; retaining paid-through access on external UPI mandate revocation (`STEP-036` state-machine refinement); deferring mid-cycle proration at MVP; 7-day support refund review (no self-serve refunds); and calculating applicable taxes separately from the converted base price without assuming an unapproved GST rate. Both annual INR plans (`$220 × rate` and `$440 × rate` + applicable taxes) may exceed `₹15,000`, requiring RBI AFA and written provider confirmation without claiming annual UPI AutoPay eligibility prematurely.
   - **Architecture Compatibility & Gap Matrix:** Verified `STEP-025` (`plan-catalog.ts`, `types.ts`, `entitlement-resolver.ts`, `subscription-state-machine.ts`, `provider-port.ts`, `use-cases.ts`, `subscription-repository.ts`, `008_subscription_foundation.sql`) and mapped gaps to `STEP-028`–`STEP-037` (USD base + live FX quote/snapshot persistence, external mandate revocation without refund vs. immediate revocation, `active_cases_count` / `storage_bytes_used` counters, and Migration `009`).
2. **Governance Guardrail:**
   - **No source code, migrations, or production pricing/quota configs were modified.** `ADR-027` remains `Proposed`, `ADR-028` remains `Accepted`, and `OQ-015`–`OQ-017` remain `OPEN` pending explicit owner sign-off on the 25-item Owner Decision Register (`OQ-015-03` and `OQ-015-05` confirmed; 23 items pending, including monthly base prices, FX source, freshness, rounding, outage fallback, and renewal repricing).
   - STEP-027 learning documents are stored under `prompts/step-27.md`, `learning/implementation/step-27-implementation.md`, `learning/interviews/step-27-interviews.md`, and `learning/notes/step-27-notes.md`.

---

## 38. STEP-028 — Subscription Domain & Persistence Expansion (2026-12-23)

1. **Branded Domain Identifiers (`packages/domain/src/identifiers/branded-ids.ts`):**
   - Added `RecurringPaymentId`, `SettlementRecordId`, and `WebhookEventId` with `parse*` and `is*` guards, preserving `@nimphy/domain`'s zero-dependency boundary.
2. **Pure Recurring-Payment & Settlement State Machines (`packages/payments/src/subscriptions/`):**
   - `recurring-payment-state-machine.ts`: Implements `evaluateRecurringPaymentTransition`, `isTerminalRecurringPaymentStatus`, and `applyRecurringPaymentEvent` (`INITIATED → PENDING → SUCCESSFUL | FAILED`, `SUCCESSFUL → REFUNDED | REVERSED`) with zero I/O, strict integer minor-unit and 3-letter uppercase ISO currency validation, and idempotent handling of duplicate/delayed events.
   - `settlement-state-machine.ts`: Implements `evaluateSettlementTransition`, `isTerminalSettlementStatus`, and `applySettlementEvent` (`SETTLEMENT_PENDING → SETTLEMENT_COMPLETED | SETTLEMENT_DELAYED_OR_HELD | SETTLEMENT_FAILED`, `SETTLEMENT_DELAYED_OR_HELD → SETTLEMENT_COMPLETED | SETTLEMENT_FAILED`, `SETTLEMENT_FAILED → SETTLEMENT_PENDING`, `SETTLEMENT_COMPLETED → RECONCILED_OR_DISCREPANT`) with explicit `affectsCustomerAccess: false` invariant, preserving gross/fee/tax/FX/net precision.
   - Both state machines depend exclusively on `@nimphy/domain` and do not duplicate or alter the 11-state `evaluateSubscriptionTransition`.
3. **Forward-Only Migration `009_subscription_persistence_expansion.sql` (`packages/persistence/migrations/`):**
   - Extends `008_subscription_foundation.sql` without modifying `007_payments_schema.sql` or `008_subscription_foundation.sql`.
   - Adds nullable `confirmed_amount_minor`, `confirmed_currency`, and `fx_snapshot` columns on `subscriptions` so confirmed dynamic INR amounts remain immutable across FX fluctuations.
   - Creates `recurring_payments` (with `UNIQUE (subscription_id, billing_cycle_number, attempt_number)`, partial unique `recurring_payments_one_successful_per_cycle`, and provider-scoped `recurring_payments_provider_ref_uq`).
   - Creates `settlement_records` (with `UNIQUE (recurring_payment_id)`, integer minor-unit amounts, exact decimal `fx_rate` check, and `reconciled_at` consistency check).
   - Creates generalized `webhook_events` (with `UNIQUE (provider_key, provider_event_id)` for provider-scoped idempotency, `nimphy_enforce_webhook_event_immutability()` trigger blocking `DELETE` and immutable column mutations, and one-way `raw_body` redaction lifecycle).
   - Applies least-privilege `nimphy_app` (`SELECT, INSERT, UPDATE`; `REVOKE DELETE`) and `nimphy_purge` (`REVOKE INSERT, UPDATE, DELETE`) grants.
4. **Persistence Adapters (`packages/persistence/src/payments/`):**
   - Added `PgSubscriptionBillingRepository` (`subscription-billing-repository.ts`) and generalized inbox helpers (`persistWebhookEvent`, `claimWebhookEventForProcessing`, `fetchDueWebhookEventIds`, `redactWebhookEventRawBody` in `webhook-event-inbox.ts`).
5. **Learning Deliverables:**
   - Added `prompts/step-28.md`, `learning/implementation/step-28-implementation.md`, `learning/interviews/step-28-interviews.md`, and `learning/notes/step-28-notes.md`.

---

## 39. STEP-029 — Provider-Neutral Utility Extraction & Contract Hardening (2026-12-24)

1. **Provider-Neutral Error Classification & Redaction (`packages/payments/src/errors/payment-error.ts`):**
   - Expanded `PaymentError` with `retryable`, `providerKey`, `correlationId`, and `@nimphy/domain` `redactString` / `redactValue` scrubbing across both `message` and `details`.
   - Added typed subclasses: `PaymentConfigError`, `PaymentProviderAuthError`, `PaymentProviderUnavailableError` (`retryable: true`), `PaymentProviderRejectedError`, `PaymentProviderResponseInvalidError`, `PaymentUnsupportedCapabilityError`, `PaymentWebhookSignatureError`, `PaymentIdempotencyConflictError`, and `isRetryablePaymentError`.
2. **Pure UUIDv5 & Isolated PayPal Request IDs (`packages/payments/src/utils/uuidv5.ts`, `packages/payments/src/paypal/request-id.ts`):**
   - Extracted pure TypeScript SHA-1 + RFC 4122/9562 `computeUuidV5` and `deriveProviderIdempotencyKey` (zero `node:crypto` or network I/O).
   - Isolated PayPal-specific `NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE`, `PAYPAL_REQUEST_ID_MAX_LENGTH = 38`, and `derivePayPalSubscriptionRequestId` inside `packages/payments/src/paypal/` so India UPI AutoPay adapters are never coupled to PayPal constraints.
3. **Hardened `SubscriptionProviderPort` & Regional Fake Adapters (`packages/payments/src/subscriptions/`):**
   - Updated `SubscriptionProviderPort` to use `PaymentCurrencyCode` (enabling `INR` for India UPI AutoPay while allowing PayPal to reject `INR`), explicit `ProviderCapabilities`, `NormalizedSubscriptionWebhookEvent` / `NormalizedProviderEventKind`, and boundary validators (`validateCreateSubscriptionSessionRequest`, `validateCancelSubscriptionRequest`, `validateProviderSubscriptionRef`).
   - Preserved `FakeSubscriptionProviderAdapter` and added `FakeUpiAutoPayAdapter` (`INR` only, RBI pre-debit notifications, UPI-app mandate revocation, debit failure, settlement lag) and `FakePayPalSubscriptionsAdapter` (non-`INR`, `PayPal-Request-Id` idempotency, suspension/revocation, renewal failure, cross-border FX settlement lag).
4. **Provider-Neutral HTTP Timeout Wrapper (`apps/web/lib/payments/fetch-with-timeout.ts`):**
   - Extracted generic `fetchWithTimeout` using `AbortController`, validating `timeoutMs > 0` and `http:`/`https:` URLs, and mapping timeouts/network errors to retryable `PaymentProviderUnavailableError` with secret redaction. Keeps `@nimphy/payments` 100% pure with zero network I/O.
5. **Learning Deliverables:**
   - Added `prompts/step-29.md`, `learning/implementation/step-29-implementation.md`, `learning/interviews/step-29-interviews.md`, and `learning/notes/step-29-notes.md`.

---

## 40. STEP-030 — India UPI AutoPay Integration (Sandbox Implementation & API Verification Completed; Residual Validation Outstanding, 2026-12-26; Verified 2026-12-28–2026-12-29)

1. **Sandbox-Only Boundary & Eligibility Gate (`OQ-018` / `STEP-026`):**
   - Implemented the **Cashfree Subscriptions SANDBOX** HTTP adapter (`apps/web/lib/payments/cashfree/`) strictly bound to `https://sandbox.cashfree.com/pg` (`CASHFREE_ENV=sandbox`). Production URLs, production credentials, KYC, and live customer debits remain explicitly out of scope until owner KYC and written provider confirmations under `OQ-018` / `STEP-026`.
2. **Port & Mandate Lifecycle Contracts (`packages/payments/src/subscriptions/`):**
   - Extended `SubscriptionProviderPort` with capability-gated `pauseMandate?`, `resumeMandate?`, and `initiateRecurringDebit?` methods, `MandateState` (`PENDING_AUTHORIZATION | ACTIVE | PAUSED | REVOKED | EXPIRED`), and boundary validators (`validateMandatePauseRequest`, `validateMandateResumeRequest`, `validateRecurringDebitRequest`).
   - Upgraded `FakeUpiAutoPayAdapter` (`supportsCustomerMandatePause: true`) to separate `MandateState` from `SubscriptionStatus` and `RecurringPaymentEventEvidence`, enforce mandate amount ceilings and RBI ₹15,000 AFA checks, and guarantee revoked/expired mandates never reactivate on delayed payment callbacks.
3. **RBI Regulatory & Dynamic INR Helpers (`packages/payments/src/upi-autopay/rbi-rules.ts`):**
   - Implemented pure BigInt `computeDynamicInrQuote` (no hardcoded INR prices; taxes kept separate), `evaluateUpiDebitAfaRequirement` (₹15,000 / `1,500,000` paise threshold per RBI E-mandate Framework effective `2026-04-21`), and `evaluatePreDebitNotificationWindow` (24-hour advance interval).
4. **Cashfree Subscriptions Sandbox Adapter (`apps/web/lib/payments/cashfree/`):**
   - **Config (`config.ts`):** Fail-closed `resolveCashfreeSandboxConfig` requiring `CASHFREE_ENV=sandbox`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, and `CASHFREE_API_VERSION` (`2025-01-01` or `2026-01-01`), with explicit `authorizationAmountMinor` (`100` paise / ₹1.00), `authorizationAmountRefund: true`, `afaEnabled: false`, and `allowAnnualUpi: false` defaults.
   - **Adapter (`adapter.ts`):** `CashfreeUpiAutoPaySandboxAdapter` implements `SubscriptionProviderPort` using `fetchJsonWithTimeout`: `POST /pg/plans` (`PERIODIC`, `INR`, dynamic quote-encoded `plan_id` enforced to 1–40 `[A-Za-z0-9._-]` chars via `buildCashfreePlanId`), `POST /pg/subscriptions` (UPI-only `payment_methods: ['upi']`, `subscription_session_id` for Cashfree Hosted Checkout desktop QR / mobile UPI Intent, and `GET /pg/subscriptions/{id}` reconciliation on timeout/5xx), `GET /pg/subscriptions/{id}` (fail-closed status mapping), `POST /pg/subscriptions/{id}/manage` (`PAUSE`, `ACTIVATE`, `CANCEL` with revoked-mandate protection), deterministic UUIDv5 `x-idempotency-key` headers (`deriveCashfreeIdempotencyKey`) on all mutating `POST` endpoints, and `initiateRecurringDebit` rejecting manual calls for provider-managed `PERIODIC` plans.
   - **Amount & Error Mapping (`amount.ts`, `errors.ts`):** Exact BigInt paise ↔ major INR conversion without float drift and sanitized `PaymentError` classification with secret redaction.
   - **Webhook Verifier & Normalizer (`webhook.ts`):** `verifyCashfreeWebhookSignature` delegates `x-webhook-timestamp` + exact raw body HMAC-SHA256 Base64 verification to `verifyHmacSha256WebhookSignature` (without requiring `x-webhook-version` as a header or config property; webhook version `2025-01-01` is configured in the Cashfree dashboard independently of `CASHFREE_API_VERSION`); `normalizeCashfreeWebhookEvent` normalizes all 7 Cashfree `2025-01-01` subscription webhook event types (including flat-`data` fields, `failure_details.failure_reason`, and `SUBSCRIPTION_REFUND_STATUS` without `subscription_id`).
5. **Sandbox Smoke Execution & Validation Fix (2026-12-28):**
   - **Original Failed Sandbox Evidence (Commit `879200a`):** Real `POST https://sandbox.cashfree.com/pg/plans` with API version `2025-01-01` returned HTTP `400` (`description : allows only alpha numerics & few special characters`) because `plan_note` included parentheses: `Nimphy ${request.planTier} (${request.billingInterval}) dynamic INR quote`.
   - **Fix & Regression Coverage:** Updated `plan_note` in `apps/web/lib/payments/cashfree/adapter.ts` to alphanumeric + spaces (`Nimphy ${request.planTier} ${request.billingInterval} dynamic INR quote`) and added regression assertions in `apps/web/lib/payments/cashfree/cashfree-adapter.test.ts` (17/17 mocked tests passing).
   - **Real Sandbox Smoke Retry (`idempotencyKey: step-030-smoke-test-002`, monthly INR 199 / `19900` paise, API `2025-01-01`):**
     - Pre-check `GET /pg/plans/nimphy_creator_monthly_inr_19900` returned HTTP `400` (`plan_not_found`), confirming the prior rejected request created no provider resource.
     - `POST /pg/plans` returned HTTP `200` (plan `nimphy_creator_monthly_inr_19900` created).
     - `POST /pg/subscriptions` returned HTTP `200` (subscription `nimphy_sub_cb82ebc56a8354b1853ded1c` created in `AUTHORIZATION_PENDING` with `cf_subscription_id` and `subscription_session_id` present; no mandate authorized or debit initiated).
   - **Dedicated Sandbox QR Authorization & Refund Verification (`2026-12-29`):**
     - Per Cashfree's UPI AutoPay policy (effective `2026-02-28`, new UPI Collect mandates are unsupported on Android/desktop for most merchant categories), a separate QR test subscription `nimphy_sub_df2653b37950535e810b5f2f` (`cf_subscription_id: 1491359792706260480`, idempotency key `step-030-qr-test-001`) was created reusing `nimphy_creator_monthly_inr_19900` (existing Collect subscription `nimphy_sub_cb82ebc56a8354b1853ded1c` preserved untouched).
     - Selecting `UPI → Scan QR` in Cashfree Hosted Subscription Checkout created `AUTH` payment `11448105_127_1798535769348` (`channel: qrcode`, `PENDING`). Because sandbox QR codes cannot be scanned by live UPI apps, authorization was completed via Cashfree's Sandbox Simulate API (`POST /pg/simulate`, `entity: SUBS_PAYMENTS`, HTTP `200`). Server-side `GET /pg/subscriptions/nimphy_sub_df2653b37950535e810b5f2f` confirmed `subscription_status: ACTIVE`, `authorization_status: ACTIVE`, `payment_group: upi`, `payment_method.upi.channel: qrcode`, `authorization_reference: urZNMRBTHmnQlznZNWQeH3f8WPqWC1@upi`, and `next_schedule_date: 2027-01-29T14:48:46+05:30`.
     - **Authorization Refund Evidence:** Both `nimphy_sub_cb82ebc56a8354b1853ded1c` and `nimphy_sub_df2653b37950535e810b5f2f` echo `authorization_amount_refund: true`, but `GET /pg/subscriptions/{id}/payments/{payment_id}` omits refund status/IDs, `GET /pg/subscriptions/{id}/refunds` returns `404`, and `GET /pg/orders/{cf_order_id}/refunds` returns `404`. Actual ₹1 refund completion remains unverified via REST polling and requires `SUBSCRIPTION_REFUND_STATUS` webhook ingestion (`STEP-033`) or Cashfree Dashboard verification.
   - **Important Qualifications:**
     - The desktop QR was rendered in Hosted Checkout, but it was **not physically scanned using a real bank/UPI app**; the QR-channel authorization was exercised through Cashfree's Sandbox Simulate API and must never be described as a real-device scan.
     - The UPI Collect sandbox test (`nimphy_sub_cb82ebc56a8354b1853ded1c`) is historical evidence only, not a recommendation to use Collect in production.
     - `authorization_amount_refund: true` echoed by the provider does **not** prove an actual refund completed; actual refund completion remains unverified.
6. **Learning Deliverables:**
   - Updated `prompts/step-30.md`, `learning/implementation/step-30-implementation.md`, `learning/interviews/step-30-interviews.md`, and `learning/notes/step-30-notes.md`.
7. **`STEP-030 Carry-Forward Checklist` (Does Not Block `STEP-031`):**
   - **A. Real-device UPI authorization:**
     - [ ] Arrange a controlled test after provider approval and activation.
     - [ ] Test desktop Hosted Checkout QR with a real supported UPI application.
     - [ ] Verify authorization using Cashfree's server-side subscription API.
     - [ ] Test mobile UPI Intent separately where practical.
     - Record the test date and non-sensitive provider evidence.
   - **B. ₹1 authorization refund:**
     - [ ] Inspect the Cashfree Merchant Dashboard or receive the corresponding verified `SUBSCRIPTION_REFUND_STATUS` webhook.
     - [ ] Record actual refund ID, amount, currency, status, and verification evidence.
     - [ ] Confirm actual refund completion (keep open until independently verified).
   - **C. Production eligibility and activation:**
     - [ ] Complete owner KYC/onboarding under `OQ-018` / `STEP-026`.
     - [ ] Publish required production website policy pages and merchant details.
     - [ ] Obtain written Cashfree confirmation of production Subscriptions API eligibility.
     - [ ] Confirm mandate registration, annual UPI AutoPay eligibility, retries, and account-specific authorization requirements.
     - [ ] Obtain explicit owner approval before production activation.
     - [ ] Conduct controlled production smoke verification only after all gates are satisfied.

---

## 41. STEP-033 (Partial Cashfree Webhook Intake Slice) & STEP-032 (Partial Return Handling Slice) — Incomplete (2026-12-29)

1. **Cashfree Webhook Intake (`POST /api/v1/webhooks/upi-autopay` — `STEP-033` Partial):**
   - `apps/web/lib/payments/cashfree/webhook-intake.ts` (`handleCashfreeWebhookPost`) and `apps/web/app/api/v1/webhooks/upi-autopay/route.ts` implement `POST`-only raw-byte webhook intake (`request.arrayBuffer()` followed by a 256 KiB payload check, returning `413`), and constant-time HMAC-SHA256 Base64 signature verification (`x-webhook-signature` + `x-webhook-timestamp` signed with `CASHFREE_SECRET_KEY`, with `x-webhook-version` optional). Note: a stream-limited request-body reading audit remains outstanding because `request.arrayBuffer()` buffers the body before the byte-length check.
   - Default replay-protection window is `3600` seconds (`CASHFREE_WEBHOOK_MAX_AGE_SECONDS` configurable) to accommodate Cashfree's default `2m / 10m / 30m` retry schedule while rejecting stale replays.
   - Normalization (`normalizeCashfreeWebhookEvent`) executes strictly after signature verification across all seven `2025-01-01` Cashfree subscription webhook event types. Invalid signatures (`ERR-HOOK-001`) and malformed payloads (`ERR-HOOK-002`) return `400` without inserting any database row.
   - Verified events are durably persisted into `webhook_events` via `persistWebhookEvent` (`ON CONFLICT (provider_key, provider_event_id) DO NOTHING`), returning `200 OK` on initial or duplicate delivery and `503` on database failure so Cashfree retries. No synchronous subscription state transitions or credential/payload logging occur in the HTTP handler.
   - **Remaining `STEP-033` Work:** Stream-limited request-body reading audit, asynchronous sweeper/worker invoking `fetchDueWebhookEventIds` and `claimWebhookEventForProcessing`, transactional business-event processing, failure/retry/terminal-state/recovery behavior, PostgreSQL integration tests covering lifecycle & concurrency, real Cashfree sandbox webhook delivery over a publicly reachable HTTPS endpoint, and international provider webhook intake only if `STEP-031` authorizes that provider.
2. **Refund Observability (`SUBSCRIPTION_REFUND_STATUS`):**
   - Refund events without `subscription_id` are accepted and persisted with `subscriptionId: null`.
   - `webhook_events.summary.refundObservability` permanently preserves `refundId`, `cfRefundId`, `paymentId`, `cfPaymentId`, `refundAmountMinor`, `refundCurrency`, `refundStatus`, `refundType`, `refundArn`, `statusDescription`, and `eventTime` without PII. `authorization_amount_refund: true` is never treated as proof of refund completion.
3. **Subscription Return Handling (`POST /api/v1/subscriptions/cashfree/return` → `/subscriptions/status` — `STEP-032` Partial):**
   - `apps/web/lib/payments/cashfree/return-handler.ts` (`handleCashfreeReturnPost`), `apps/web/app/api/v1/subscriptions/cashfree/return/route.ts`, and `apps/web/app/subscriptions/status/page.tsx` accept Cashfree's hosted checkout form POST, validate `cf_subscriptionId`/`subscription_id`, query Cashfree server-side via `CashfreeUpiAutoPaySandboxAdapter.getSubscriptionStatus`, and redirect (`303`) to `/subscriptions/status` (`active`, `pending`, `failed`, `unknown`, `unavailable`, `invalid`).
   - Browser return payloads never activate entitlements and never expose credentials or session tokens. `buildCashfreeSubscriptionReturnUrl` derives `return_url` from `APP_BASE_URL`/`NEXT_PUBLIC_APP_URL` (defaulting to `http://localhost:3000` in non-production) without inventing a production domain.
   - **Remaining `STEP-032` Work:** Server-authoritative `POST /api/v1/subscriptions`, `GET /api/v1/subscriptions/[id]`, complete plan-selection UI, Cashfree hosted checkout launch UX, confirmation polling & full checkout flow, accessibility (`axe-core`) & Playwright E2E coverage, and remaining roadmap acceptance criteria.
4. **Live Sandbox Delivery Prerequisite:**
   - Local `localhost` is insufficient for Cashfree server-to-server webhook delivery; live sandbox webhook delivery testing requires exposing `POST /api/v1/webhooks/upi-autopay` over a publicly reachable HTTPS URL configured in the Cashfree Sandbox Dashboard with schema version `2025-01-01` and the 7 recommended UPI AutoPay events.
5. **Documentation & Learning Status:**
   - `STEP-033` learning records (`prompts/step-33.md`, `learning/implementation/step-33-recurring-webhooks.md`, `learning/interviews/step-33-recurring-webhooks.md`, and `learning/notes/step-33-recurring-webhooks.md`) exist locally for the partial intake/return slice and are **not** evidence of `STEP-033` completion.
   - `STEP-032` learning deliverables (`prompts/step-32.md`, `learning/{implementation,interviews,notes}/step-32-*.md`) have **not yet been created** and remain pending until `STEP-032` is formally resumed.

---

## 42. STEP-031 — International Subscription Provider Disposition & ADR-029 Owner Decision (2026-12-29)

1. **PayPal Subscriptions Eligibility Revalidation (`docs/step-031-international-provider-disposition.md`):**
   - Distinguished PayPal's partner/multiparty guide (`https://developer.paypal.com/platforms/subscriptions/integrate/`, which explicitly restricts integration to **select partners only** requiring a **Build Notation (BN) code** and `PayPal-Auth-Assertion`) from the direct first-party merchant Subscriptions REST API (`https://developer.paypal.com/docs/subscriptions/integrate/`, `/v1/catalogs/products`, `/v1/billing/plans`, `/v1/billing/subscriptions`).
   - Confirmed **INR is unsupported** in PayPal Subscriptions and PayPal India prohibits domestic Indian payments (cross-border exports only, requiring KYC, RBI Purpose Code, and FIRA).
   - Confirmed **Sandbox access** is separately obtainable via the PayPal Developer Portal and does **not** prove live production Subscriptions approval, where India-based Individual / Sole Proprietor SaaS merchants face strict underwriting and frequent restrictions on recurring/Reference Transaction capabilities.
2. **Replacement Candidate Evaluation (Published Capability vs. Merchant-Specific Approval):**
   - **Cashfree International Card Subscriptions:** `CONDITIONALLY_ELIGIBLE` (reuses `apps/web/lib/payments/cashfree/` adapter family, ~2.95%–2.99% + 18% GST + FX, INR settlement with e-FIRS, sandbox available; requires written confirmation distinguishing Card SI from IPG 140+ currencies, multi-currency `/pg/plans` support, and SaaS underwriting).
   - **Razorpay International Card Subscriptions:** `CONDITIONALLY_ELIGIBLE` (explicitly supports 100+ currencies via `POST /v1/plans` + `/v1/subscriptions` tokenised card SI, INR settlement, ~3% + 18% GST + FX, Test Mode available; requires separate onboarding/KYC, live website review, and explicit International + recurring card activation; merchant remains Seller of Record for foreign tax).
   - **Paddle Billing (Merchant of Record):** `CONDITIONALLY_ELIGIBLE` (accepts Indian Individual / Sole Proprietor SaaS without foreign incorporation, acts as Seller of Record handling global VAT/GST/sales tax and chargebacks, sandbox + `Paddle-Signature` webhooks, 5% + $0.50 + FX; monthly payouts $100 min in USD/EUR/GBP via SWIFT/Payoneer rather than direct INR bank settlement; requires `settlement_records` / MoR tax alignment).
   - **Lemon Squeezy (Merchant of Record):** **`NOT_ELIGIBLE` / Disqualified** — closed new merchant sign-ups on `2026-11-16` and is shutting down on `2027-03-31`, with Stripe Managed Payments excluding India.
3. **Owner Decision (`ADR-029`, `Accepted` `2026-12-29`) & `STEP-031` Disposition:**
   - Updated **`ADR-029`** in `docs/architecture/18-architecture-decision-records.md` to **`Accepted`** for the **strategic direction ("Direct PSP first, Paddle Merchant of Record fallback") and evaluation sequence** only:
     1. **Cashfree International** — first evaluation priority (not a confirmed final selection).
     2. **Razorpay International** — investigate in parallel.
     3. **Paddle Billing** — designated MoR fallback if direct PSPs decline or are commercially unsuitable.
     4. **PayPal Subscriptions** — optional future provider only if written production approval is obtained.
     5. **Lemon Squeezy** — disqualified.
   - Explicitly recorded that **no international provider has yet received merchant-specific approval**, **no provider adapter implementation is authorized solely by `ADR-029`**, and **`STEP-031` is not implementation-complete**.
   - Recorded all 9 remaining external/tax gates and separate manual confirmation checklists for Cashfree, Razorpay, and Paddle in `docs/step-031-international-provider-disposition.md`.
   - Updated `docs/architecture/17-implementation-roadmap.md` (`STEP-026`, `STEP-031`, summary table) and `OQ-018` in `docs/architecture/02-product-scope-and-requirements.md`.
4. **Learning Deliverables:**
   - Updated `prompts/step-31.md`, `learning/implementation/step-31-paypal-subscriptions.md`, `learning/interviews/step-31-paypal-subscriptions.md`, and `learning/notes/step-31-paypal-subscriptions.md`.

---

## 43. Roadmap Dependency Correction — STEP-044 Decoupled from Payment Gate (2026-12-30)

1. **Dependency Correction (`docs/architecture/17-implementation-roadmap.md`, `docs/product-roadmap.md`):**
   - Updated `STEP-044` dependencies from `013, 043, OQ-005, OQ-006` to `013, 018, OQ-005, OQ-006`, clarifying that `STEP-044` implementation and technical verification do not require payment integration or commercial release readiness.
   - Made `STEP-043` release dependencies explicit: `STEP-039` (subscription E2E and payment readiness), `STEP-040` (data lifecycle and deletion), `STEP-041` (security and privacy hardening), `STEP-042` (observability, backups and restore drill), and `STEP-044` (verified official production Rule Packs).
   - Updated the Mermaid summary graph and phase descriptions to show `STEP-018 → STEP-044 → STEP-043`, with `STEP-039` and `STEP-040–042` as separate prerequisites for `STEP-043`, and `STEP-045` separately dependent on `021`, `035`, and `ADR-017`.
   - Preserved all release gates (`STEP-043`, `STEP-067`, `doc 22 §14`, `OQ-009`, `OQ-011`, `ADR-026` operator publishing controls, immutable versions/hashes, effective-date/expiry governance, and production rejection of synthetic `TEST_*` Rule Packs).
2. **Owner Decisions (`ADR-030` Accepted, `OQ-005` & `OQ-006` Closed `2026-12-31`):**
   - **`ADR-030` (Universal Global Publishing Economics Rules Engine — `Accepted` `2026-12-31`):** Approved the universal, multi-platform Rule Pack v2 architecture (discriminated-union formula DSL, pure BigInt/rational waterfall evaluator `@nimphy/calc-engine` `v0.3.0`, zero `eval`/dynamic JS, explicit FX snapshots, separated publishing/calculation/payment currencies, ISO 4217 `0`/`2`/`3` minor-unit exponents, contractual authority precedence, configuration-level coverage status, and bounded evaluation), while preserving `v1` (`v0.2.0`) historical execution untouched.
   - **`OQ-005` (Initial Platform Coverage Strategy — `Closed` `2026-12-31`):** Adopted Wave 1 discovery/validation candidates (`Amazon KDP`, `IngramSpark`, `Draft2Digital`, `Apple Books`, `Kobo Writing Life`) and Wave 2 discovery candidates (`Google Play Books`, `Barnes & Noble Press`, `Lulu`, `PublishDrive`, `StreetLib`, `ACX / Findaway Voices`). Coverage is tracked at configuration level; only verified configurations may be marked `production_supported`, and unsupported/unverified configurations fail closed (or are explicitly marked `estimated` where permitted).
   - **`OQ-006` (Authoritative Source & Rule-Maintenance Policy — `Closed` `2026-12-31`):** Official first-party platform documentation and authorized contractual data are authoritative; third-party datasets are reference-only (license audited, reconciled against first-party evidence before production). Targets 90-day periodic review and 14-calendar-day event-triggered review; material changes trigger `pending_verification` before taking effect; SemVer alone never invalidates historical calculations. `OQ-009` tax boundary remains preserved.
   - **Next Authorized Implementation Phase:** `STEP-044` Phase A ([step-044-global-publishing-rules-blueprint.md](step-044-global-publishing-rules-blueprint.md)).
