# 14 — Local Development Architecture

**Verification status:** Repository scaffolding, core toolchain versions, and base developer commands were verified during STEP-001 (doc 17). Commands and configurations marked `[UNVERIFIED]` represent planned design intent for future roadmap steps (database setup, migrations, seed, integration tests, E2E tests, and docs check) and must be confirmed during their respective steps before being treated as authoritative.

Related: [13](13-deployment-and-infrastructure.md), [12](12-testing-and-ai-evaluation.md), [17](17-implementation-roadmap.md).

## 1. Prerequisites

| Tool | Notes |
|---|---|
| Git | version control |
| Node.js `24.18.0` (Active LTS; pinned in `.nvmrc` and root `package.json` `engines`) | runtime (verified in STEP-001) |
| pnpm `10.34.5` (via Corepack; pinned in root `packageManager`) | package manager (verified in STEP-001) |
| PostgreSQL `18.6` (local install or container; `16.16` also supported) | `18.6` is the primary local development/test version; CI verifies `18.6` (primary) and `16.16` (backward-compatibility) |
| Docker (optional) | simplest local Postgres container |
| PayPal developer sandbox account | for checkout testing (planned for STEP-024 `[UNVERIFIED]`) |
| AI provider key (optional) | otherwise fake provider (planned for STEP-019 `[UNVERIFIED]`) |

## 2. Repository setup (verified in STEP-001)

```bash
git clone <repo-url> nimphy
cd nimphy
corepack enable
pnpm install                  # or pnpm install --frozen-lockfile
cp .env.example .env.local    # on Windows PowerShell: Copy-Item .env.example .env.local; then fill values
```

## 3. Environment variables (names are proposals)

| Variable | Purpose | Secret? |
|---|---|---|
| `DATABASE_URL` | Application runtime connection for `@nimphy/web` (`nimphy_app_login` -> `SET ROLE nimphy_app`) | yes |
| `MIGRATION_DATABASE_URL` | Migration runner connection for `pnpm db:migrate` (`nimphy_migrator_login` -> `SET ROLE nimphy_migrator`; never falls back to `DATABASE_URL`) | yes |
| `DBA_DATABASE_URL` | Administrative PostgreSQL `SUPERUSER` connection for `pnpm db:bootstrap` and `pnpm db:finalize-rule-publisher` (never falls back to `DATABASE_URL`) | yes |
| `NIMPHY_MIGRATOR_PASSWORD`, `NIMPHY_APP_PASSWORD`, `NIMPHY_PURGE_PASSWORD`, `NIMPHY_OPERATOR_PASSWORD` | Distinct >= 12-char passwords for the four service login principals during `pnpm db:bootstrap` | yes |
| `NIMPHY_BOOTSTRAP_POLICY` | Optional bootstrap role-drift policy (`fail_closed` default \| `normalize`) | no |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Clerk publishable key for Nimphy (ADR-011 Accepted) | no |
| `CLERK_SECRET_KEY` | Clerk secret key for Nimphy (ADR-011 Accepted) | yes |
| `CSRF_SECRET` | HMAC-SHA256 secret (≥32 chars) for signed double-submit CSRF cookies | yes |
| `PAYPAL_ENV` | `sandbox` \| `live` | no |
| `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET` | server-only | yes |
| `PAYPAL_WEBHOOK_ID` | webhook verification | yes |
| `LLM_PROVIDER` / `LLM_API_KEY` / `LLM_MODEL` | AI adapter; `fake` allowed | yes (key) |
| `AI_DAILY_BUDGET_*` | cost caps | no |
| `APP_BASE_URL` | return URLs, CSRF origin | no |
| `FEATURE_CHECKOUT_ENABLED`, `FEATURE_AI_MEMO_ENABLED` | kill switches (checkout flag blocks only new orders, never capture or webhooks) | no |
| `PAYPAL_ORDER_TTL_MINUTES`, `PAYPAL_CAPTURE_LEASE_SECONDS`, `PAYPAL_EXPIRY_GRACE_MINUTES` | order TTL, capture lease, expiry grace (doc 08 §6) | no |
| `WEBHOOK_MAX_ATTEMPTS`, `WEBHOOK_BACKOFF_SCHEDULE`, `WEBHOOK_SWEEP_BATCH` | sweeper retry budget and backoff (doc 08 §5.7) | no |
| `DELETION_PURGE_BATCH`, `DELETION_LEDGER_SINK` | purge sweeper and deletion-ledger destination (OPEN) | no |

`.env.example` contains names and dummy values only; real values never committed. A startup check validates env with a schema and fails fast.

## 4. Local commands

| Purpose | Command | Status |
|---|---|---|
| Dev server | `pnpm dev` | Verified in STEP-001 (Next.js 16.4.5 at `http://localhost:3000`) |
| Build | `pnpm build` | Verified in STEP-001 (Turbopack production build) |
| Typecheck | `pnpm typecheck` | Verified in STEP-001 (TypeScript 5.8.3 across 8 workspace projects) |
| Lint | `pnpm lint` | Verified in STEP-001 (ESLint 10.14.0 flat config) |
| Format check | `pnpm format:check` | Verified in STEP-001 (Prettier 3.5.3) |
| Format write | `pnpm format` | Verified in STEP-001 (Prettier 3.5.3) |
| Unit tests | `pnpm test` | Verified in STEP-001 (Vitest 3.0.8, 2/2 tests passed) |
| Test watch | `pnpm test:watch` | Verified in STEP-001 (Vitest interactive watcher) |
| Docs check | `pnpm docs:check` | Verified in STEP-002 |
| DB bootstrap | `pnpm db:bootstrap` | Verified in STEP-010 (provisions roles and schema ownership on target PostgreSQL cluster) |
| DB migrate | `pnpm db:migrate` | Verified in STEP-010 (applies forward-only migrations via Node pg runner) |
| DB finalize rule publisher | `pnpm db:finalize-rule-publisher` | Added in STEP-013 (transfers `nimphy_publish_rule_pack` ownership to `nimphy_rule_publisher` via `DBA_DATABASE_URL`) |
| Publish Rule Pack | `pnpm rule-pack:publish --file <path>` | Added in STEP-013 (validates & publishes Rule Pack via `OPERATOR_DATABASE_URL`) |
| DB tests | `pnpm test:db` | Verified in STEP-010 (PostgreSQL integration tests against DATABASE_URL or local instance) |
| Integration tests | `pnpm test:integration` | Planned / `[UNVERIFIED]` (scheduled for STEP-012+) |
| E2E | `pnpm test:e2e` | Planned / `[UNVERIFIED]` (scheduled for STEP-028) |

## 5. Database setup (verified in STEP-010)

### Option A: Docker container (recommended for containerized workflows)
```bash
docker run --name nimphy-pg -e POSTGRES_PASSWORD=dev -p 5432:5432 -d postgres:18.6
# (or postgres:16.16 for backward-compatibility testing)
# Provide DBA_DATABASE_URL and 4 distinct >= 12-char passwords for the service login principals:
# export DBA_DATABASE_URL="postgresql://postgres:<admin-password>@localhost:5432/nimphy_dev"
# export NIMPHY_MIGRATOR_PASSWORD="<distinct-secret>"
# export NIMPHY_APP_PASSWORD="<distinct-secret>"
# export NIMPHY_PURGE_PASSWORD="<distinct-secret>"
# export NIMPHY_OPERATOR_PASSWORD="<distinct-secret>"
pnpm db:bootstrap
# Run forward-only migrations using MIGRATION_DATABASE_URL (nimphy_migrator_login):
# export MIGRATION_DATABASE_URL="postgresql://nimphy_migrator_login:<migrator-secret>@localhost:5432/nimphy_dev"
pnpm db:migrate
# Set DATABASE_URL in .env.local for @nimphy/web runtime (nimphy_app_login):
# DATABASE_URL="postgresql://nimphy_app_login:<app-secret>@localhost:5432/nimphy_dev"
pnpm test:db
```

### Option B: Local PostgreSQL instance (native install or service)
```bash
# Ensure PostgreSQL 18.6 (primary) or 16.16 (backward-compatibility) is running locally.
# When DATABASE_URL is omitted during local development/tests, `pnpm test:db`
# automatically spins up an ephemeral test database cluster on a free loopback port
# (or NIMPHY_TEST_PG_PORT when set) using local pg_ctl/initdb
# and automatically bootstraps roles and schema ownership.
pnpm test:db
```

Database setup, migration runner, and integration test suite were verified in STEP-010 (ADR-015). Database seeding (`pnpm db:seed:dev`) is deferred; synthetic Rule Packs (`TEST_*`) are loaded from `fixtures/rules/` in tests without requiring production seeds. Real Rule Packs are published by an explicit operator command after sourcing (OQ-006).

### Provisioning boundaries & database environments
- **Bootstrap vs. Migration:** `pnpm db:bootstrap` (`scripts/db-bootstrap.mjs` → `packages/persistence/scripts/bootstrap.sql`) runs once per cluster/database using a `SUPERUSER` `DBA_DATABASE_URL` to provision cluster-wide roles/logins, audit role drift, and set per-database `public` schema ownership/privileges. `pnpm db:migrate` runs afterward using `MIGRATION_DATABASE_URL` (`nimphy_migrator_login` + `SET ROLE nimphy_migrator`, never falling back to `DATABASE_URL`) to apply forward-only schema migrations. `@nimphy/web` (`apps/web/lib/db/server-db.ts`) uses `DATABASE_URL` exclusively (`nimphy_app_login` + `SET ROLE nimphy_app`).
- **Separate development and E2E databases:** Because PostgreSQL roles are cluster-wide while schema ownership and `CONNECT, CREATE ON DATABASE` grants are database-specific, you can provision separate databases (e.g., `nimphy_dev` and `nimphy_e2e`) on the same cluster by running `pnpm db:bootstrap` against each database's `DBA_DATABASE_URL`, followed by `pnpm db:migrate` against each database's `MIGRATION_DATABASE_URL`. Ordinary `pnpm dev` continues to use `DATABASE_URL` pointing to `nimphy_dev` (`nimphy_app_login`). For `pnpm test:e2e`, `playwright.config.ts` (via `tests/e2e/playwright-env.ts`) requires `E2E_DATABASE_URL` pointing specifically to `nimphy_e2e` (`nimphy_app_login`), rejects missing `E2E_DATABASE_URL` or URLs targeting `nimphy_dev` (preventing silent fallback to `.env.local`'s `DATABASE_URL`), and injects `E2E_DATABASE_URL` as `DATABASE_URL` into its managed `@nimphy/web` `webServer` on port `3100` (`reuseExistingServer: false`). `E2E_BASE_URL` only identifies an external HTTP application URL (disabling the managed `webServer`) and does not inject `E2E_DATABASE_URL` into that external server, so the external server's database configuration must independently target `nimphy_e2e`. On Windows PowerShell, set `$env:E2E_DATABASE_URL = "postgresql://nimphy_app_login:<app-secret>@localhost:5432/nimphy_e2e"` before running `pnpm test:e2e`.
- **Persistent Nimphy development database:** Not yet provisioned (no persistent local development database has been manually provisioned).
- **PostgreSQL integration-test database (`pnpm test:db`):** Managed by `scripts/run-db-tests.mjs` and `tests/db/test-helper.ts` (`vitest.db.config.ts`, sequential execution). When `DATABASE_URL` is unset, `run-db-tests.mjs` allocates an available loopback port on `127.0.0.1` (or uses `NIMPHY_TEST_PG_PORT` if set), initializes and starts an ephemeral temporary PostgreSQL cluster in `os.tmpdir()` using local `initdb`/`pg_ctl`, then stops and deletes it afterward. When `DATABASE_URL` is set, it connects to that externally provisioned PostgreSQL instance. In both modes, `createIsolatedTestDb` creates an isolated temporary database (`nimphy_test_<prefix>_<timestamp>_<hex>`), bootstraps roles and ownership, runs migrations/tests, and drops the temporary database on teardown.
- **PostgreSQL version policy (local, CI, and production):** PostgreSQL `18.6` is the primary local development and test version (`scripts/run-db-tests.mjs` prefers PostgreSQL 18 when installed locally). CI (`.github/workflows/ci.yml`) verifies both `postgres:18.6` (primary) and `postgres:16.16` (backward-compatibility) using identical bootstrap, migration, and test steps to catch cross-version SQL/diagnostic differences (e.g., `ON DELETE RESTRICT` SQLSTATE `23001` vs `23503`). The production PostgreSQL version remains undecided until the hosting/deployment decision (`ADR-010`) is made.
- **Future fresh Nimphy database:** Must follow the documented bootstrap and migration sequence (`pnpm db:bootstrap` followed by `pnpm db:migrate`).
- **Historical backfill preconditions:** Apply only when an existing populated database contains relevant records; never assume an existing database has zero rows without inspecting it, and do not run preflight queries against a nonexistent persistent database.

## 6. Webhook testing locally

Options (**OPEN**): (a) replay recorded sandbox payloads against the local endpoint using a script; (b) expose the local port with a tunnelling tool and register that URL as a sandbox webhook. Option (a) is the default for CI-friendly tests; (b) for manual end-to-end sandbox checks. Real signature verification requires the sandbox webhook id, and PayPal's postback verification does not support simulator mock events, so local tests use recorded real sandbox events (or self-verification). A script that replays one stored event many times in parallel is the standard duplicate/concurrency check (doc 08 §10).

## 7. Windows development considerations

- Prefer **WSL2** (Ubuntu) for the toolchain; keep the repo inside the WSL filesystem (not `/mnt/c`) for speed and file-watching reliability.
- If using native Windows: use PowerShell or Git Bash consistently; avoid shell scripts with bash-only syntax in `package.json` (use cross-platform Node scripts); `cp .env.example .env.local` becomes `Copy-Item .env.example .env.local`.
- Line endings: set `.gitattributes` (`* text=auto eol=lf`) to keep LF and avoid hash/lockfile churn; golden fixture and hash tests are sensitive to line endings.
- Long path and file-watcher limits can break dev servers; WSL2 avoids most.
- Docker Desktop with WSL2 backend for Postgres.
- Path handling: use `path` utilities in scripts; never hard-code `/`.
- PDF rendering may behave differently across OS (fonts); PDF tests assert text content, not pixel equality.

## 8. Troubleshooting (anticipated)

| Symptom | Likely cause | Action |
|---|---|---|
| Cannot connect to DB | container down / wrong URL | check container, `DATABASE_URL` |
| Webhook verification fails locally | wrong `PAYPAL_WEBHOOK_ID` or modified body | use raw body; use sandbox webhook id |
| Golden tests differ on Windows | CRLF line endings | enforce LF |
| Memo always fails validation | fake provider not seeded / prompt version mismatch | check `LLM_PROVIDER=fake` fixture set |
| Type errors after pull | lockfile change | `pnpm install` |
| Port in use | stale dev server | free the port |

## 9. Definition of a working local setup (for STEP-001 acceptance)

Fresh clone → install (`pnpm install --frozen-lockfile`) → env (`.env.example` verified) → typecheck (`pnpm typecheck` green) → lint (`pnpm lint` green) → format (`pnpm format:check` green) → test (`pnpm test` green) → build (`pnpm build` green) → `pnpm dev` serves the app. (Database setup and migrations are planned for STEP-010). Anyone failing this has found a documentation defect to fix here.
