# STEP-024 Implementation Summary — Payments Schema & Pure State Machines

## 1. Architecture Decisions Recorded

- **`ADR-018` (`Accepted`, 2026-12-13) & `OQ-007` (`Closed`, 2026-12-13):**
  - Per-case `dossier_export` entitlement covering eligible dossier exports across runs, revisions, and regenerated dossier versions (one-time purchase; no subscriptions).
  - Verified refund revokes active entitlement with `revoke_reason = 'refund'`; verified reversal revokes with `revoke_reason = 'reversal'`.
  - Case deletion requires `acknowledgePaidLoss = true` when an active entitlement exists (`409 ERR-LIFE-002`), atomically revokes with `revoke_reason = 'case_deleted'`, expires eligible unpaid open orders, implies no refund, and blocks with `409 ERR-LIFE-001` if any order is `CAPTURE_REQUESTED`.
  - Entitlements are granted exclusively through the canonical `settleCapture` transaction.

## 2. Database Schema (`packages/persistence/migrations/007_payments_schema.sql`)

- Created `price_points`, `orders`, `payment_events`, and `entitlements` per `docs/architecture/06-database-architecture-and-schema.md` §4–6.
- Enforced `orders_one_open_per_case` partial unique index (`CREATED`, `APPROVAL_PENDING`, `APPROVED`, `CAPTURE_REQUESTED`), `entitlements.order_id` unique constraint, `CHECK (status = 'revoked' OR case_id IS NOT NULL)`, `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))`, and `CHECK ((status = 'revoked') = (revoke_reason IS NOT NULL))`.
- Added `nimphy_enforce_payment_event_immutability()` trigger preserving `paypal_event_id`, `event_type`, `summary`, `received_at`, and resolved `order_id`, while allowing processing lifecycle updates and `raw_body` redaction.
- Configured least-privilege grants for `nimphy_app` and revocations for `nimphy_purge`.

## 3. Pure State Machines (`packages/payments/src/`)

- `order-state-machine.ts`: `evaluateOrderTransition`, `isOpenOrderStatus`, `isUnpaidExpirableOrderStatus` matching doc 08 §6.
- `settle-capture.ts`: `settleCapture` pure decision function validating PayPal order id, amount, currency, payee, capture id consistency, and state transitions, returning `APPLIED`, `ALREADY_APPLIED`, `PENDING`, or `REJECTED` (`entitlementAction` grant/revoke/none).
- `webhook-backoff.ts`: `computeWebhookRetryDelaySeconds` and `DEFAULT_MAX_WEBHOOK_ATTEMPTS` (`8`).

## 4. Persistence & Case-Deletion Guards

- `packages/persistence/src/payments/payment-event-claim.ts`: `claimPaymentEventForProcessing` (atomic lease + `attempt_count` increment + `FAILED_TERMINAL` rollover) and `fetchDuePaymentEventIds` (`FOR UPDATE SKIP LOCKED`).
- `packages/persistence/src/cases/case-repository.ts` & `apps/web/lib/cases/use-cases.ts`: updated `requestCaseDeletion` following the `business_cases → orders → entitlements` lock order to enforce `ERR-LIFE-001` (`CAPTURE_REQUESTED`) and `ERR-LIFE-002` (active entitlement without `acknowledgePaidLoss = true`), and atomically revoke active entitlements (`case_deleted`) and expire unpaid open orders (`CREATED`, `APPROVAL_PENDING`, `APPROVED` → `EXPIRED`).
