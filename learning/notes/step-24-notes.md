# STEP-024 Engineering Notes

- **Migration numbering:** `007_payments_schema.sql` follows `006_dossier_artifacts_and_lifecycle.sql` (STEP-023).
- **ADR-018 / OQ-007:** Closed on 2026-12-13. Per-case `dossier_export` entitlement covers eligible exports across runs, revisions, and regenerated dossier versions for that case.
- **No external network / PayPal calls:** `@nimphy/payments` depends strictly on `@nimphy/domain`. PayPal adapter, checkout, capture endpoint (`EP-023`), and webhook HTTP intake (`EP-020`) remain in STEP-025..027.
- **Global lock order:** `business_cases → orders → payment_events` (doc 06 §7) is preserved in `PgCaseRepository.requestCaseDeletion`.
