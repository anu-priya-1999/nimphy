# STEP-014 — Structured Logging and Audit Mapper Hardening

**Authorization:** Explicitly approved by repository owner on 2026-11-29.

## Scope

1. **Pure Domain Utilities (`@nimphy/domain`):**

   - `packages/domain/src/logging/correlation.ts`: pure correlation ID validation and normalization (`^[A-Za-z0-9._-]{1,128}$`).
   - `packages/domain/src/logging/redact.ts`: centralized sensitive-key and embedded-credential redaction (`redactString`, `redactValue`, `containsSensitiveValue`, `serializeSafeError`).
   - `packages/domain/src/logging/logging.test.ts`: deterministic unit tests for correlation validation, redaction, circular references, non-mutation, and stack-free error serialization.

2. **Database Error Sanitizer & Audit Mapper Hardening (`@nimphy/persistence`):**

   - `packages/persistence/src/db/pool.ts`: delegate `sanitizeErrorMessage` to `@nimphy/domain`'s `redactString` with fail-closed fallback.
   - `packages/persistence/src/audit/audit-writer.ts`: harden `validateAuditEvent` with `Object.hasOwn`, strict structural/type/identifier/non-finite checks, correlation ID validation, and fail-closed `AuditValidationError` on embedded PII or credentials.
   - `tests/db/audit-writer.db.test.ts` & `tests/db/migration.db.test.ts`: regression tests for audit rejection and DB error sanitization.

3. **Structured Application Logger & Error Consolidation (`apps/web`):**

   - `apps/web/lib/logging/logger.ts`: one-line JSON logger writing to `process.stdout`/`process.stderr`.
   - `apps/web/lib/logging/request-logger.ts`: single-emission request lifecycle wrapper (`withRequestLogging`, `executeAuthenticatedRequest`) and `resolveRequestCorrelationId`.
   - Consolidate RFC 7807 builders across `apps/web/lib/api/errors.ts` and `apps/web/lib/auth/guards.ts`.
   - Integrate into `apps/web/app/api/auth/csrf/route.ts`, `apps/web/lib/cases/handlers.ts`, and `apps/web/lib/calculations/handlers.ts`.
   - `apps/web/lib/logging/logging.test.ts`: `no-secret-in-logs` synthetic sentinel suite and request lifecycle tests.

4. **Documentation:**
   - Update `docs/architecture/11-security-and-privacy-architecture.md`, `docs/architecture/13-deployment-and-infrastructure.md`, and `docs/DESIGN.md`.
   - Create STEP-014 prompt and learning records.
