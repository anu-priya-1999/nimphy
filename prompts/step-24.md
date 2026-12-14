# STEP-024 — ADR-018 / OQ-007 Ratification, Payments Schema & Pure State Machines

## Owner Authorization & Approved Decisions (2026-12-13)

1. **Entitlement scope — Per case:** Approve `dossier_export` entitlement scoped to the user's business case. A single successful purchase covers eligible dossier exports associated with that case across its calculation runs, revisions, and regenerated dossier versions. No per-revision or per-dossier purchase, and no subscriptions or recurring billing.
2. **Refund policy:** Upon a verified refund, revoke the associated active entitlement with `revoke_reason = 'refund'`.
3. **Reversal policy:** Upon a verified payment reversal, revoke the associated active entitlement with `revoke_reason = 'reversal'`.
4. **Case deletion:** Require explicit `acknowledgePaidLoss = true` before deleting a case with an active entitlement (`409 ERR-LIFE-002` otherwise). In phase 1, atomically revoke the entitlement with `revoke_reason = 'case_deleted'` and expire eligible unpaid open orders. Case deletion does not initiate or imply a payment refund. An order in `CAPTURE_REQUESTED` must continue to block deletion with `409 ERR-LIFE-001`.
5. **Grant authority invariant:** Entitlements are granted only after validated payment completion through the canonical `settleCapture` transaction, never from browser redirects or client-supplied data.

## Authorized Scope

- Record `ADR-018` (`Accepted`) and close `OQ-007` across `docs/architecture/` and `docs/DESIGN.md`.
- Implement **STEP-024** (`docs/architecture/17-implementation-roadmap.md`):
  - Migration `007_payments_schema.sql` (`price_points`, `orders`, `payment_events`, `entitlements`, partial unique indexes, `CHECK` constraints, `RESTRICT`/`SET NULL` links, and `payment_events` immutability trigger).
  - Pure order transition table, `settleCapture` decision function, and webhook backoff schedule in `packages/payments`.
  - Webhook claim/lease SQL (`claimPaymentEventForProcessing`, `fetchDuePaymentEventIds`) in `packages/persistence`.
  - Payment-aware phase-1 case-deletion guards (`ERR-LIFE-001`, `ERR-LIFE-002`, atomic revocation and unpaid order expiry) in `PgCaseRepository.requestCaseDeletion` and `requestCaseDeletionUseCase`.
  - Pure unit/property tests (100% branch coverage on `@nimphy/payments`) and PostgreSQL integration/concurrency tests (`tests/db/step-024-payments-schema.db.test.ts`).
- Do **not** expand scope into PayPal integration (`STEP-025`), checkout/capture (`STEP-026`), webhook HTTP intake (`STEP-027`), export gating (`STEP-028`), or later steps.
