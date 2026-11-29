# STEP-014 Architecture & Security Interview — Structured Logging and Audit Mapper Hardening

## Q1: Why keep correlation validation and redaction in `@nimphy/domain` while generating UUIDs in `apps/web`?

`@nimphy/domain` must remain pure and dependency-free (`P-01`), with no `node:crypto`, process, or Next.js imports. Placing `isValidCorrelationId`, `resolveCorrelationId(raw, generator)`, `redactString`, `redactValue`, `containsSensitiveValue`, and `serializeSafeError` in `@nimphy/domain` lets both `apps/web` and `@nimphy/persistence` share a single policy without violating inward dependency boundaries.

## Q2: How do we guarantee exactly one correlation ID and one log record per request?

`withRequestLogging` resolves `correlationId` once at the request boundary via `resolveRequestCorrelationId(request)` and passes it into `requireApiUser(request, { correlationId })` and `mapErrorToResponse(error, correlationId)`. Neither `requireApiUser` nor `mapErrorToResponse` emits logs; `withRequestLogging` emits a single completion record at the end of the request lifecycle.

## Q3: Why does `validateAuditEvent` throw `AuditValidationError` instead of redacting unsafe detail strings?

Audit logs are immutable compliance/security evidence (`P-04`). Silently mutating and persisting redacted PII or secrets would mask caller bugs and could still corrupt audit semantics. Failing closed with `AuditValidationError` prevents unsafe events from ever reaching PostgreSQL.
