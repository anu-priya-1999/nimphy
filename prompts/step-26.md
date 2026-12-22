# STEP-026 Prompt Record — External Payment Provider Onboarding & Eligibility Gate

**Date:** `2026-12-22`\
**Roadmap Step:** `STEP-026` — External Payment Provider Onboarding, Eligibility Research & Architectural Decision Gate\
**Baseline Commit:** `49b68922a08d70b7d0acd49fe22aaeac6f804568` (`main`, post-`STEP-025`)

---

## Objective

Execute `STEP-026` as a **research, documentation, and decision-gate step** (zero application payment code, zero migrations, zero live provider accounts opened) to determine whether Nimphy can practically obtain production merchant approval and operate recurring subscriptions under `ADR-028` (`Free` permanent; `Creator` and `Publisher` monthly/annual; one-time purchases prohibited) across:

1. **India Domestic Recurring Payments (INR):** Cashfree Payments vs. Razorpay (UPI AutoPay).
2. **International Recurring Payments (Non-INR / Cross-Border):** Conditional evaluation of PayPal Subscriptions REST API, Razorpay International Recurring Cards, and Cashfree International Recurring Cards (for an India-based merchant).
3. **Regulatory Compliance:** RBI _Digital Payments – E-mandate Framework, 2026_ (`Id=13374`, published & effective `2026-04-21`) and NPCI UPI AutoPay guidelines.

## Constraints Enforced

- **No invented commercial terms:** Do not invent prices, annual discounts, currencies, quotas, trials, or refund/grace policies (`STEP-027` / `OQ-015`–`OQ-017`).
- **No inferred production approval:** Public API documentation does not prove merchant account approval or production API eligibility.
- **No payment implementation:** No Cashfree/Razorpay/PayPal HTTP adapters, checkout UI, webhooks, or DB migrations (`STEP-028`–`STEP-031`).
- **No external account actions:** Do not open accounts, submit KYC, accept legal terms, or send outreach emails.

## Deliverables Produced

- [docs/step-026-provider-eligibility-report.md](../docs/step-026-provider-eligibility-report.md) — Full eligibility report, Cashfree vs. Razorpay comparison, PayPal India assessment, RBI/NPCI analysis, outreach drafts, owner checklist, and decision matrix.
- Updated [docs/architecture/08-event-schema-and-payment-lifecycle.md](../docs/architecture/08-event-schema-and-payment-lifecycle.md) §14, [docs/architecture/02-product-scope-and-requirements.md](../docs/architecture/02-product-scope-and-requirements.md) (`OQ-018`), [docs/architecture/17-implementation-roadmap.md](../docs/architecture/17-implementation-roadmap.md) (`STEP-026`), and [docs/DESIGN.md](../docs/DESIGN.md) (§1 & §36).
- Learning suite: `learning/implementation/step-26-implementation.md`, `learning/interviews/step-26-interviews.md`, `learning/notes/step-26-notes.md`.
