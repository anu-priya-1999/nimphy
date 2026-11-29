import { describe, expect, it } from 'vitest';
import {
  CORRELATION_ID_MAX_LENGTH,
  REDACTED_VALUE,
  containsSensitiveValue,
  isSensitiveKey,
  isValidCorrelationId,
  normalizeCorrelationId,
  redactString,
  redactValue,
  resolveCorrelationId,
  serializeSafeError,
} from './index';

describe('Domain logging & correlation utilities (STEP-014)', () => {
  describe('correlation ID validation & normalization', () => {
    it('preserves valid existing correlation IDs and UUIDs', () => {
      const validIds = [
        'corr-step-013',
        'corr-unauth-1',
        'corr-1',
        'req_abc123',
        '550e8400-e29b-41d4-a716-446655440000',
        'a.b_c-123',
        'A'.repeat(CORRELATION_ID_MAX_LENGTH),
      ];

      for (const id of validIds) {
        expect(isValidCorrelationId(id)).toBe(true);
        expect(normalizeCorrelationId(id)).toBe(id);
        expect(resolveCorrelationId(id, () => 'generated-fallback')).toBe(id);
      }
    });

    it('rejects missing, empty, oversized, whitespace, and control-character IDs', () => {
      const invalidIds: unknown[] = [
        null,
        undefined,
        '',
        ' ',
        'corr-1\r\nX-Injected: true',
        'corr-1\nline2',
        'corr-1\0null',
        'corr-1\tspace',
        'corr with spaces',
        'corr/slash',
        'A'.repeat(CORRELATION_ID_MAX_LENGTH + 1),
        12345,
        {},
      ];

      for (const bad of invalidIds) {
        expect(isValidCorrelationId(bad)).toBe(false);
        expect(normalizeCorrelationId(bad)).toBeNull();
      }
    });

    it('invokes generator when header is absent or invalid and rejects invalid generator output', () => {
      expect(resolveCorrelationId(undefined, () => 'fresh-uuid-1')).toBe('fresh-uuid-1');
      expect(resolveCorrelationId('bad\r\nid', () => 'fresh-uuid-2')).toBe('fresh-uuid-2');
      expect(() => resolveCorrelationId(undefined, () => 'bad id')).toThrow(
        /does not conform to policy/i,
      );
    });
  });

  describe('sensitive key matching', () => {
    it('matches sensitive keys across camelCase, snake_case, kebab-case, and mixed case', () => {
      const sensitiveKeys = [
        'authorization',
        'Authorization',
        'cookie',
        'set-cookie',
        'setCookie',
        'set_cookie',
        'password',
        'dbPassword',
        'client_secret',
        'secret',
        'token',
        'csrfToken',
        'access_token',
        'apiKey',
        'api_key',
        'x-api-key',
        'credential',
        'prompt',
        'userPrompt',
        'completion',
        'rawBody',
        'raw_body',
        'signature',
        'email',
        'user_email',
      ];

      for (const key of sensitiveKeys) {
        expect(isSensitiveKey(key)).toBe(true);
      }

      const safeKeys = [
        'correlationId',
        'userId',
        'caseId',
        'rulePackId',
        'status',
        'method',
        'route',
        'durationMs',
        'ip_hash',
        'user_agent',
      ];

      for (const key of safeKeys) {
        expect(isSensitiveKey(key)).toBe(false);
      }
    });
  });

  describe('embedded sensitive value redaction', () => {
    it('redacts database URLs, Bearer tokens, JWTs, API keys, assignments, query params, and emails', () => {
      const pgUrl = 'postgresql://dbuser:Sup3rS3cret!@db.internal:5432/nimphy_prod';
      expect(redactString(`Failed connecting to ${pgUrl}`)).toBe(
        'Failed connecting to postgresql://[REDACTED]:[REDACTED]@db.internal:5432/nimphy_prod',
      );

      expect(redactString('Authorization: Bearer eyJhbGciOiJIUzI1Ni.abc123.sig456')).toBe(
        'Authorization: [REDACTED]',
      );
      expect(redactString('Bearer eyJhbGciOiJIUzI1Ni.abc123.sig456')).toBe('Bearer [REDACTED]');

      const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzEyMyJ9.sig_abc123';
      expect(redactString(`token=${jwt}`)).toBe('token=[REDACTED]');
      expect(redactString(`Received ${jwt} in header`)).toBe('Received [REDACTED] in header');

      expect(
        redactString('keys sk-proj-1234567890abcdef pk_live_abcdef123456 rk_test_9876543210'),
      ).toBe('keys [REDACTED] [REDACTED] [REDACTED]');

      expect(redactString('password="my secret" secret=abc123')).toBe(
        'password="[REDACTED]" secret=[REDACTED]',
      );

      expect(
        redactString('https://example.com/cb?token=secret_tok_123&caseId=123&api_key=xyz_999'),
      ).toBe('https://example.com/cb?token=[REDACTED]&caseId=123&api_key=[REDACTED]');

      expect(redactString('User alice.smith@example.com signed in')).toBe(
        'User [REDACTED] signed in',
      );
    });

    it('preserves harmless UUIDs, SemVer versions, and sha256 hashes', () => {
      const safe =
        'runId=550e8400-e29b-41d4-a716-446655440000 version=1.2.3 hash=sha256:9f86d081884c7d659a2feaa0c55ad015';
      expect(redactString(safe)).toBe(safe);
      expect(containsSensitiveValue(safe)).toBe(false);
    });

    it('detects sensitive values via containsSensitiveValue', () => {
      expect(containsSensitiveValue('alice@example.com')).toBe(true);
      expect(containsSensitiveValue('Bearer my-secret-token-value')).toBe(true);
      expect(containsSensitiveValue('postgresql://u:p@localhost:5432/db')).toBe(true);
      expect(containsSensitiveValue('kdp_standard')).toBe(false);
    });
  });

  describe('recursive value redaction and safe error serialization', () => {
    it('redacts nested objects and arrays without mutating original caller inputs', () => {
      const original = {
        correlationId: 'corr-1',
        user: {
          email: 'author@example.com',
          apiKey: 'sk-1234567890',
          note: 'Bearer tok_abcdef123456',
        },
        items: [{ password: 'pw1' }, 'safe-item'],
      };
      const snapshot = structuredClone(original);

      const redacted = redactValue(original) as Record<string, unknown>;

      expect(original).toEqual(snapshot);
      expect(redacted).toEqual({
        correlationId: 'corr-1',
        user: {
          email: REDACTED_VALUE,
          apiKey: REDACTED_VALUE,
          note: 'Bearer [REDACTED]',
        },
        items: [{ password: REDACTED_VALUE }, 'safe-item'],
      });
    });

    it('handles circular references, Dates, Maps, Sets, non-finite numbers, and functions', () => {
      const circular: Record<string, unknown> = { ok: 'yes' };
      circular.self = circular;

      const map = new Map<string, unknown>([
        ['secret', 'top-secret'],
        ['safe', 'ok'],
      ]);
      const set = new Set<unknown>(['alice@example.com', 'plain']);

      const result = redactValue({
        circular,
        map,
        set,
        nanVal: Number.NaN,
        infVal: Number.POSITIVE_INFINITY,
        date: new Date('2026-11-29T00:00:00.000Z'),
        fn: () => 'x',
      }) as Record<string, unknown>;

      expect((result.circular as Record<string, unknown>).self).toBe('[Circular]');
      expect(result.map).toEqual({ secret: REDACTED_VALUE, safe: 'ok' });
      expect(result.set).toEqual([REDACTED_VALUE, 'plain']);
      expect(result.nanVal).toBe('NaN');
      expect(result.infVal).toBe('Infinity');
      expect(result.date).toBe('2026-11-29T00:00:00.000Z');
      expect(result.fn).toBe('[Function]');
    });

    it('serializes Error instances safely without stack traces and handles circular causes', () => {
      const rootCause = new Error('postgres://u:secret123@db:5432/app');
      const err = new Error('Auth failed for user@example.com with Bearer abcdef12345', {
        cause: rootCause,
      }) as Error & { code?: string; status?: number };
      err.code = 'ERR_DB';
      err.status = 500;

      const safe = serializeSafeError(err);
      expect(safe).toEqual({
        name: 'Error',
        message: 'Auth failed for [REDACTED] with Bearer [REDACTED]',
        code: 'ERR_DB',
        status: 500,
        cause: {
          name: 'Error',
          message: 'postgresql://[REDACTED]:[REDACTED]@db:5432/app',
        },
      });
      expect('stack' in safe).toBe(false);

      const cyclicErr = new Error('boom') as Error & { cause?: unknown };
      cyclicErr.cause = cyclicErr;
      const safeCyclic = serializeSafeError(cyclicErr);
      expect(safeCyclic.cause).toEqual({ name: 'Error', message: '[Circular]' });
    });
  });
});
