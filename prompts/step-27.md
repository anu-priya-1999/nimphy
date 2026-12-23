# STEP-027 — Subscription Product, Pricing, Quota & Lifecycle Policy Ratification

## Objective

Establish a coherent, commercially sustainable, and technically enforceable subscription policy and owner-decision package for Nimphy (`OQ-015`–`OQ-017`; `ADR-027`), building on the `ADR-028` subscription-only baseline (`Free`, `Creator`, `Publisher`), `STEP-025` subscription foundation, and `STEP-026` provider eligibility research.

## Scope

1. **Market & Competitor Research:** Verify current official pricing across publishing analytics, research, writing, AI, and formatting SaaS comparators.
2. **Pricing Strategy & Dynamic USD/INR Conversion Policy:** Propose USD monthly base pricing (`Free` $0, `Creator` $20/mo, `Publisher` $40/mo) with derived annual amounts (`$220/yr`, `$440/yr`); record the owner's explicit decisions that annual billing provides **one month free** (`OQ-015-05` **Confirmed**: 11× monthly / 8.33% discount) and that Indian INR prices are derived dynamically via `INR price = USD price × latest available USD/INR exchange rate` (`OQ-015-03` **Confirmed**; static INR catalogue prices prohibited); keep regional currency routing (`OQ-015-04`) and operational FX decisions (authoritative FX source, rate freshness & quote validity, INR rounding, outage fallback, and any FX-based repricing of existing subscriptions) open pending approval; distinguish prohibited static INR catalogue prices, dynamically calculated INR customer quotes, persisted confirmed INR subscription amounts & immutable FX snapshots, and no silent FX-driven change to existing recurring debits; separate display, charge, settlement, and accounting currencies.
3. **Unit Economics & Cost Model v2:** Model low, typical, high, heavy-AI, and heavy-export scenarios; mark unknown `ADR-017`/`ADR-010` inputs explicitly.
4. **Free Plan & Paid Packaging:** Define Free calculation quota, UTC period boundary, idempotency-safe counting, and six-pillar capability allocation across `Free`, `Creator`, and `Publisher`.
5. **AI, Storage & Export Quotas:** Define task-based AI metering, storage ceilings, and non-pay-per-export limits for `STEP-035`.
6. **Trials, Annual Discounts & Lifecycle Policies:** Recommend trial policy, annual discount, failed-payment retries, grace period, cancellation, UPI AutoPay mandate revocation, plan changes/proration, refunds, and notifications.
7. **RBI ₹15,000 UPI AutoPay AFA & Provider Routing:** Recalculate annual INR ₹15,000 threshold implications under live USD/INR conversion + separate taxes, preserve RBI vs provider/NPCI/issuer distinction, and align with RBI's April 21, 2026 E-mandate Framework (`Id=13374`).
8. **Customer Terms Outline & Owner Decision Register:** Produce draft terms outline and a 25-item Owner Decision Register (`OQ-015-03` and `OQ-015-05` confirmed; 23 items pending, including unresolved FX and recurring-billing decisions) with concrete recommendations, keeping all owner-reserved decisions `Pending` / `Proposed`.
9. **Architecture Compatibility & Gap Matrix:** Map policy requirements to `STEP-025` contracts and `STEP-028`–`STEP-037` without modifying source code or migrations.

## Non-Goals

- Implementing payment adapters, checkout UI, webhooks, retries, or quota enforcement code.
- Modifying `BASE_PLAN_CATALOG`, source code, or database migrations.
- Silently approving prices/quotas, closing `OQ-015`–`OQ-017`, or marking `ADR-027` `Accepted`.

## Deliverables

- `docs/step-027-subscription-commercial-policy.md`
- Updates to `docs/DESIGN.md`, `docs/architecture/02-product-scope-and-requirements.md`, `docs/architecture/08-event-schema-and-payment-lifecycle.md`, `docs/architecture/17-implementation-roadmap.md`
- `prompts/step-27.md`, `learning/implementation/step-27-implementation.md`, `learning/interviews/step-27-interviews.md`, `learning/notes/step-27-notes.md`
