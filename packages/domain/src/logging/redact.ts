/**
 * Centralized, pure, deterministic sensitive-data redaction and safe error serialization.
 *
 * Conforms to:
 * - Principle P-01: Zero I/O, zero external dependencies, deterministic behavior.
 * - Doc 11 TH-15: Secrets leakage prevention and centralized log scrubbing.
 */

export const REDACTED_VALUE = '[REDACTED]';

export interface SafeErrorPayload {
  readonly name: string;
  readonly message: string;
  readonly code?: string | number;
  readonly status?: number;
  readonly cause?: SafeErrorPayload;
}

const SENSITIVE_KEY_TERMS: readonly string[] = [
  'authorization',
  'cookie',
  'set_cookie',
  'password',
  'passwd',
  'passphrase',
  'secret',
  'token',
  'api_key',
  'apikey',
  'credential',
  'prompt',
  'completion',
  'raw_body',
  'rawbody',
  'signature',
  'email',
  'connection_string',
  'connectionstring',
  'database_url',
  'private_key',
  'privatekey',
];

const SENSITIVE_KV_KEY_PATTERN =
  'password|passwd|passphrase|secret|token|api_?key|apikey|credential|authorization|cookie|set-cookie|csrf(?:_?token)?|signature|webhook_?secret|client_?secret|access_?token|refresh_?token|id_?token|private_?key';

const POSTGRES_URI_REGEX = /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s]+@/gi;
const OTHER_DB_URI_REGEX =
  /\b(mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps|mssql|sqlserver):\/\/[^:\s/]+:[^@\s]+@/gi;
const HTTP_USERINFO_REGEX = /\b(https?):\/\/[^:\s/]+:[^@\s]+@/gi;

const BEARER_REGEX = /\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*)?\b/g;

const API_KEY_PREFIX_REGEX =
  /\b(?:sk-[A-Za-z0-9_-]{8,}|pk_(?:live_|test_)?[A-Za-z0-9_-]{6,}|rk_(?:live_|test_)?[A-Za-z0-9_-]{6,}|whsec_[A-Za-z0-9+/=_-]{8,}|ghp_[A-Za-z0-9]{10,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16})\b/g;

const KV_ASSIGNMENT_REGEX = new RegExp(
  `(\\b(?:${SENSITIVE_KV_KEY_PATTERN})\\s*=\\s*)(?:(")(?:[^"\\\\]|\\\\.)*(")|(')(?:[^'\\\\]|\\\\.)*(')|([^\\s;,&]+))`,
  'gi',
);

const JSON_KV_REGEX = new RegExp(
  `(["'](?:${SENSITIVE_KV_KEY_PATTERN})["']\\s*:\\s*)(?:(["'])((?:(?!\\2)[^\\\\]|\\\\.)*)\\2|([^\\s,}]+))`,
  'gi',
);

const HEADER_LINE_REGEX =
  /\b(Authorization|Cookie|Set-Cookie|X-CSRF-Token|PayPal-Transmission-Sig|X-Api-Key)\s*:\s*([^\r\n]+)/gi;

const QUERY_PARAM_REGEX =
  /([?&](?:token|access_token|refresh_token|id_token|api_key|apikey|key|secret|password|passwd|auth|authorization|signature|sig|csrf|session|session_id)=)([^&#\s]+)/gi;

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

function normalizeKeyForMatching(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-\s]+/g, '_')
    .toLowerCase();
}

/**
 * Returns `true` when an object key name indicates sensitive data, credentials, or PII.
 * Handles camelCase, snake_case, and hyphenated names case-insensitively.
 */
export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKeyForMatching(key);
  return SENSITIVE_KEY_TERMS.some((term) => normalized.includes(term));
}

/**
 * Redacts embedded credentials, tokens, API keys, passwords, cookies, signatures,
 * sensitive query parameters, and email addresses from arbitrary strings.
 * Preserves harmless values such as UUIDs, SemVer versions, and `sha256:` hashes.
 */
export function redactString(value: string): string {
  return value
    .replace(POSTGRES_URI_REGEX, `postgresql://${REDACTED_VALUE}:${REDACTED_VALUE}@`)
    .replace(OTHER_DB_URI_REGEX, `$1://${REDACTED_VALUE}:${REDACTED_VALUE}@`)
    .replace(HTTP_USERINFO_REGEX, `$1://${REDACTED_VALUE}:${REDACTED_VALUE}@`)
    .replace(BEARER_REGEX, `Bearer ${REDACTED_VALUE}`)
    .replace(JWT_REGEX, REDACTED_VALUE)
    .replace(API_KEY_PREFIX_REGEX, REDACTED_VALUE)
    .replace(KV_ASSIGNMENT_REGEX, (_match, prefix, dqOpen, _dqClose, sqOpen) => {
      const quote = dqOpen || sqOpen || '';
      return `${prefix}${quote}${REDACTED_VALUE}${quote}`;
    })
    .replace(JSON_KV_REGEX, (_match, prefix, quoteOpen) => {
      const quote = quoteOpen || '';
      return `${prefix}${quote}${REDACTED_VALUE}${quote}`;
    })
    .replace(HEADER_LINE_REGEX, `$1: ${REDACTED_VALUE}`)
    .replace(QUERY_PARAM_REGEX, `$1${REDACTED_VALUE}`)
    .replace(EMAIL_REGEX, REDACTED_VALUE);
}

/**
 * Returns `true` if a string contains any sensitive or PII pattern recognized by the central redactor.
 * Used by fail-closed validators (e.g., audit event validation) to reject unsafe values.
 */
export function containsSensitiveValue(value: string): boolean {
  return redactString(value) !== value;
}

/**
 * Serializes an unknown error into a safe, stack-free payload with redacted messages.
 * Never emits raw stack traces.
 */
export function serializeSafeError(
  error: unknown,
  seen: WeakSet<object> = new WeakSet(),
): SafeErrorPayload {
  if (error instanceof Error) {
    if (seen.has(error)) {
      return { name: 'Error', message: '[Circular]' };
    }
    seen.add(error);

    const record = error as unknown as Record<string, unknown>;
    const rawCode = record['code'];
    const rawStatus = record['status'];
    const rawCause = record['cause'];

    return {
      name: redactString(error.name || 'Error'),
      message: redactString(error.message || 'Unknown error'),
      ...(typeof rawCode === 'string'
        ? { code: redactString(rawCode) }
        : typeof rawCode === 'number' && Number.isFinite(rawCode)
          ? { code: rawCode }
          : {}),
      ...(typeof rawStatus === 'number' && Number.isFinite(rawStatus) ? { status: rawStatus } : {}),
      ...(rawCause !== undefined ? { cause: serializeSafeError(rawCause, seen) } : {}),
    };
  }

  if (typeof error === 'string') {
    return {
      name: 'NonError',
      message: redactString(error),
    };
  }

  if (typeof error === 'object' && error !== null) {
    if (seen.has(error)) {
      return { name: 'NonError', message: '[Circular]' };
    }
    seen.add(error);
    const maybeMessage = (error as Record<string, unknown>)['message'];
    if (typeof maybeMessage === 'string') {
      return {
        name: 'NonError',
        message: redactString(maybeMessage),
      };
    }
  }

  return {
    name: 'NonError',
    message: '[Non-Error thrown]',
  };
}

/**
 * Recursively redacts sensitive keys and embedded sensitive string values without mutating
 * caller-owned inputs. Safely handles circular references, Error instances, Dates, Arrays,
 * Maps, Sets, and non-serializable values.
 */
export function redactValue(
  value: unknown,
  key?: string,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (key !== undefined && isSensitiveKey(key)) {
    return REDACTED_VALUE;
  }

  if (value === null || value === undefined || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'symbol') {
    return value.toString();
  }

  if (typeof value === 'function') {
    return '[Function]';
  }

  if (typeof value === 'string') {
    return redactString(value);
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }

  if (value instanceof RegExp) {
    return value.toString();
  }

  if (value instanceof Error) {
    return serializeSafeError(value, seen);
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item, undefined, seen));
    }

    if (value instanceof Map) {
      const result: Record<string, unknown> = {};
      for (const [entryKey, entryVal] of value.entries()) {
        const keyStr = String(entryKey);
        result[keyStr] = redactValue(entryVal, keyStr, seen);
      }
      return result;
    }

    if (value instanceof Set) {
      return Array.from(value.values()).map((item) => redactValue(item, undefined, seen));
    }

    const output: Record<string, unknown> = {};
    for (const [entryKey, entryVal] of Object.entries(value)) {
      output[entryKey] = redactValue(entryVal, entryKey, seen);
    }
    return output;
  }

  return '[Unsupported]';
}
