# STEP-024 Interview Prep — Payments Schema & Pure State Machines

1. **Why is `settleCapture` a pure decision function in `@nimphy/payments` rather than embedded in a route handler or SQL procedure?**

   - Separating decision logic from DB I/O allows exhaustive unit and property testing over arbitrary S1 (`capture_response`), S2 (`webhook`), and S3 (`reconciliation`) interleavings with 100% branch coverage and zero PayPal/DB dependencies.

2. **How does the database prevent a purged case from leaving an active entitlement behind?**

   - `entitlements.case_id` uses `ON DELETE SET NULL`, and `entitlements` enforces `CHECK (status = 'revoked' OR case_id IS NOT NULL)`. Attempting to purge a `business_cases` row while an entitlement is still `active` raises a PostgreSQL check-constraint violation (`23514`), forcing phase-1 revocation (`revoke_reason = 'case_deleted'`) to run first.

3. **Why does `claimPaymentEventForProcessing` commit the lease and `attempt_count` increment before processing?**

   - If a worker crashes mid-processing, the attempt is already recorded so poison events cannot loop indefinitely, no intermediate `PROCESSING` zombie status is needed, and concurrent deliveries see an active `next_retry_at` lease and defer cleanly.

4. **How are deadlocks avoided between case deletion and payment settlement?**
   - Both paths acquire row locks in the global order `business_cases → orders → payment_events` (then `entitlements`): settlement takes `FOR SHARE` on `business_cases` then `FOR UPDATE` on `orders`, while phase-1 case deletion takes `FOR UPDATE` on `business_cases` then `FOR UPDATE` on `orders` and `entitlements`.
