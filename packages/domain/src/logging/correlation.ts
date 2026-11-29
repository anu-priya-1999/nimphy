/**
 * Pure correlation ID validation and normalization utilities.
 *
 * Conforms to:
 * - Principle P-01: Pure, dependency-free domain utilities (zero I/O, zero node:crypto).
 * - Principle P-05: Verify at the boundary.
 * - Doc 11 / Doc 13: Consistent correlation ID policy across requests, logs, and audit events.
 */

export const CORRELATION_ID_HEADER = 'x-correlation-id';
export const CORRELATION_ID_MAX_LENGTH = 128;
export const CORRELATION_ID_REGEX = /^[A-Za-z0-9._-]{1,128}$/;

/**
 * Type guard verifying that a value is a valid correlation ID matching `^[A-Za-z0-9._-]{1,128}$`.
 * Rejects empty strings, whitespace, CRLF, control characters, and oversized strings.
 */
export function isValidCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && CORRELATION_ID_REGEX.test(value);
}

/**
 * Normalizes a raw correlation ID candidate.
 * Returns the string unchanged if valid, or `null` if missing or invalid.
 * Never reflects or salvages malformed or control-character-containing values.
 */
export function normalizeCorrelationId(value: unknown): string | null {
  return isValidCorrelationId(value) ? value : null;
}

/**
 * Resolves a single correlation ID for a request boundary.
 * Uses the incoming header value when valid; otherwise invokes `generateId`
 * (e.g., `crypto.randomUUID` at the application boundary).
 */
export function resolveCorrelationId(
  rawHeader: string | null | undefined,
  generateId: () => string,
): string {
  const normalized = normalizeCorrelationId(rawHeader);
  if (normalized !== null) {
    return normalized;
  }

  const generated = generateId();
  if (!isValidCorrelationId(generated)) {
    throw new Error('Generated correlation ID does not conform to policy.');
  }
  return generated;
}
