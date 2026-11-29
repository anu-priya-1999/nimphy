# STEP-014 Implementation Report — Structured Logging and Audit Mapper Hardening

**Date:** 2026-11-29
**Status:** Implemented & Verified — Awaiting Formal Repository-Owner Review

## 1. Summary

STEP-014 implements centralized sensitive-data redaction, consistent correlation ID validation and propagation, lightweight one-line structured JSON request logging, consolidated RFC 7807 error mapping, database error sanitization delegation, and fail-closed audit event validation with zero new dependencies.

## 2. Key Changes

- **`@nimphy/domain` (`packages/domain/src/logging/`):**
  - `correlation.ts`: `CORRELATION_ID_REGEX` (`^[A-Za-z0-9._-]{1,128}$`), `isValidCorrelationId`, `normalizeCorrelationId`, `resolveCorrelationId`.
  - `redact.ts`: `isSensitiveKey`, `redactString`, `containsSensitiveValue`, `redactValue`, `serializeSafeError`.
- **`@nimphy/persistence`:**
  - `db/pool.ts`: `sanitizeErrorMessage` delegates to `redactString` and fails closed (`'[REDACTED_ERROR]'`) on error.
  - `audit/audit-writer.ts`: `validateAuditEvent` uses `Object.hasOwn`, rejects non-object/null/array inputs, unknown top-level keys, invalid actor/entity types, non-finite numbers, oversized strings, control chars/newlines in identifiers, invalid correlation IDs, and embedded PII/secrets (`AuditValidationError`).
- **`apps/web`:**
  - `lib/logging/logger.ts`: one-line JSON logger writing to `process.stdout`/`process.stderr`.
  - `lib/logging/request-logger.ts`: `resolveRequestCorrelationId`, `withRequestLogging`, `executeAuthenticatedRequest`.
  - `lib/api/errors.ts` & `lib/auth/guards.ts`: consolidated RFC 7807 response creation and error mapping.
  - Integrated into `app/api/auth/csrf/route.ts`, `lib/cases/handlers.ts`, and `lib/calculations/handlers.ts`.
