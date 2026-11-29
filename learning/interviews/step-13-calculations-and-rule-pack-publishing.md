# STEP-013 Interview Preparation — Calculations, Pinning & Least-Privilege Publishing

1. **Why pin a Rule Pack per `case_revision` instead of selecting fresh on every `EP-009` call?**
   - Selecting fresh on each call breaks determinism if a newer SemVer Rule Pack is published or an older one is retired between retries or concurrent requests. Pinning in `revision_rule_pack_selections` guarantees all runs on a revision converge on the same Rule Pack, while adopting newer rules is explicit via creating a new `case_revision`.
2. **How do you prevent duplicate `calculation.run_completed` audit events under concurrent identical requests?**
   - `INSERT INTO calculation_runs ... ON CONFLICT (revision_id, engine_version, request_params_hash) DO NOTHING RETURNING ...`. Only the transaction that receives a returned row writes `calculation.run_completed` in the same transaction; race losers roll back and read the winning row.
3. **Why does Migration 003 NOT grant `EXECUTE` on `nimphy_publish_rule_pack` to `nimphy_operator`?**
   - Migration 003 runs as `nimphy_migrator`, so the function is initially owned by `nimphy_migrator` (`SECURITY DEFINER`). Granting `EXECUTE` to `nimphy_operator` before ownership transfer to `nimphy_rule_publisher` would allow `nimphy_operator` to execute with `nimphy_migrator` privileges. Ownership transfer and `GRANT EXECUTE` occur atomically in the privileged DBA finalization transaction.
4. **Why is `trace` excluded from `results_hash`?**
   - `results_hash` binds financial outputs to inputs, parameters, Rule Pack, and engine version (`ADR-023`). Trace formatting or diagnostic detail improvements should not invalidate historical `results_hash` identity.
