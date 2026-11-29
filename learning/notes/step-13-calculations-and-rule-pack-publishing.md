# STEP-013 Engineering Notes — Calculation Use-Case & Rule Pack Publishing

- **Local Development & Test Commands:**
  - `pnpm typecheck` — typechecks all 8 workspace packages.
  - `pnpm lint` — runs ESLint 10 with architectural boundary rules.
  - `pnpm arch:check` — validates architecture docs and import boundaries.
  - `pnpm test` — runs unit and API tests (no DB required).
  - `pnpm test:db` — runs PostgreSQL integration tests against ephemeral PG 18.6 (or `DATABASE_URL`).
  - `pnpm db:bootstrap` / `pnpm db:migrate` / `pnpm db:finalize-rule-publisher` — database lifecycle CLIs (`DBA_DATABASE_URL` required for finalization).
  - `pnpm rule-pack:publish --file <path>` — operator Rule Pack publication CLI (`OPERATOR_DATABASE_URL` required).
- **Date Column Handling in `pg`:**
  - PostgreSQL `date` columns (`effective_from`, `effective_to`, `source_retrieved_at`, `selected_as_of`) are cast with `::text` in SQL queries so `YYYY-MM-DD` strings are never shifted by local JS `Date` timezone conversions.
- **Canonical Decimal Normalization:**
  - `costVariancePercent` perturbations are normalized via pure string manipulation (`"010.500"` -> `"10.5"`, `"010.00"` -> `"10"`) with zero floating-point arithmetic.
