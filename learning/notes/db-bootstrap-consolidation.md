# PostgreSQL Bootstrap Consolidation Notes

## Root Cause of Original Defect

Nimphy previously had diverging PostgreSQL bootstrap paths:

1. `scripts/db-bootstrap.mjs` (invoked by `pnpm db:bootstrap` and CI) created roles with hard-coded passwords (`migrator_pwd`, `app_pwd`, `purge_pwd`, `operator_pwd`) and skipped role-attribute and membership-drift audits, and later still duplicated functional-role and login provisioning in JavaScript while allowing `CREATEROLE`-only connections, `DATABASE_URL` fallback, and unguarded `pool.connect()` calls.
2. `packages/persistence/scripts/bootstrap.sql` (and a duplicated copy in `packages/persistence/src/migrations/bootstrap.ts`) enforced strict fail-closed audits (`INHERIT FALSE, SET TRUE`, zero members on `nimphy_rule_publisher`, recursive transitive-membership checks).

## Canonical Bootstrap Flow

`pnpm db:bootstrap` → `scripts/db-bootstrap.mjs` → `packages/persistence/scripts/bootstrap.sql`

1. **Pre-connection validation (`resolveBootstrapConfig`)**: Requires dedicated `DBA_DATABASE_URL` (never falls back to `DATABASE_URL`) with a valid PostgreSQL scheme, host, and database name, plus four distinct >= 12-character passwords (`NIMPHY_MIGRATOR_PASSWORD`, `NIMPHY_APP_PASSWORD`, `NIMPHY_PURGE_PASSWORD`, `NIMPHY_OPERATOR_PASSWORD`) rejecting empty, NUL, and weak/placeholder values.
2. **Protected connection & transaction lifecycle (`bootstrap`)**:
   - Creates the `pg.Pool` and enters `try/finally` _before_ calling `pool.connect()` so failed connection attempts still call `pool.end()` and cleanup failures never mask or leak the original error.
   - Begins a single transaction (`BEGIN`) and verifies PostgreSQL `SUPERUSER` (`rolsuper = true`), rejecting `CREATEROLE`-only or ordinary connections before any provisioning SQL executes.
   - Passes `nimphy.bootstrap_policy`, `nimphy.bootstrap_provision_logins = 'true'`, and the 4 passwords via parameterized transaction-local `set_config(..., true)`.
   - Executes the complete canonical `packages/persistence/scripts/bootstrap.sql` (which creates the 5 `NOLOGIN` functional roles, provisions/syncs the 4 service login principals via `format('%I ... %L')`, clears sensitive transaction-local settings immediately, grants `WITH INHERIT FALSE, SET TRUE` only when absent, runs all attribute/membership/transitive drift audits, and configures per-database `public` schema ownership and `CONNECT, CREATE ON DATABASE` grants).
   - Commits on success or rolls back on failure, always releasing an acquired client and ending the pool.
3. **Single SQL source**: Both `scripts/db-bootstrap.mjs` and `packages/persistence/src/migrations/bootstrap.ts` load `packages/persistence/scripts/bootstrap.sql` directly with zero duplicated provisioning or schema-permission SQL.

## Cluster vs. Database Scope

- Functional roles and login principals are **cluster-wide** in PostgreSQL; `public` schema ownership and `CONNECT, CREATE ON DATABASE` grants are **per-database**.
- Separate Nimphy databases on the same cluster (e.g., `nimphy_dev` and `nimphy_e2e`) are provisioned by running `pnpm db:bootstrap` with each database's `DBA_DATABASE_URL`, followed by `pnpm db:migrate` with each database's `MIGRATION_DATABASE_URL` (`nimphy_migrator_login` + `SET ROLE nimphy_migrator`).

## Verification Boundary

All unit tests (`tests/db-bootstrap.test.ts` and `packages/persistence/src/migrations/bootstrap.test.ts`), typecheck, lint, formatting, and architecture checks run without connecting to a live PostgreSQL server. Live database execution (`pnpm db:bootstrap`, `pnpm db:migrate`, `pnpm test:db`) is deferred to CI or authorized environments.
