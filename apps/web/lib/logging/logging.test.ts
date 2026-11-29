import { parseUserId } from '@nimphy/domain';
import type { CaseRepository } from '@nimphy/persistence';
import { NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { GET as getCsrf } from '../../app/api/auth/csrf/route';
import { ApiProblemError } from '../api/errors';
import { IdentityInfrastructureError, UnauthenticatedError, type AuthenticatedUser } from '../auth';
import { requireApiUser } from '../auth/guards';
import { handleListCases } from '../cases/handlers';
import { createLogger, type LogLevel } from './logger';
import { withRequestLogging } from './request-logger';

const TEST_USER: AuthenticatedUser = {
  id: parseUserId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  idpSubject: 'user_clerk_test',
  email: 'sentinel-author@example.com',
};

function createMemoryLogger() {
  const lines: Array<{ level: LogLevel; line: string; parsed: Record<string, unknown> }> = [];
  const logger = createLogger({
    write(level, line) {
      lines.push({ level, line, parsed: JSON.parse(line) as Record<string, unknown> });
    },
  });
  return { logger, lines };
}

describe('Application structured logging & correlation IDs (STEP-014)', () => {
  it('emits exactly one structured JSON completion record for successful requests and preserves valid correlation IDs', async () => {
    const { logger, lines } = createMemoryLogger();
    const request = new Request('https://nimphy.example/api/v1/cases?status=active&limit=10', {
      method: 'GET',
      headers: {
        'x-correlation-id': 'corr-step-013',
        cookie: '__session=sentinel-session-cookie',
        authorization: 'Bearer sentinel-bearer-token-123456',
      },
    });

    const response = await handleListCases(request, {
      logger,
      requireUser: async (req, opts) =>
        requireApiUser(req, {
          ...opts,
          resolveUser: async () => TEST_USER,
        }),
      getCaseRepo: () =>
        ({
          listCases: async () => ({ items: [], nextCursor: null }),
        }) as unknown as CaseRepository,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('x-correlation-id')).toBe('corr-step-013');
    expect(lines).toHaveLength(1);

    const log = lines[0]!.parsed;
    expect(log.level).toBe('info');
    expect(log.event).toBe('http.request.completed');
    expect(log.correlationId).toBe('corr-step-013');
    expect(log.method).toBe('GET');
    expect(log.route).toBe('/api/v1/cases');
    expect(log.status).toBe(200);
    expect(typeof log.durationMs).toBe('number');
    expect(log.userId).toBe(TEST_USER.id);
    expect(typeof log.timestamp).toBe('string');

    // Never log raw URLs or query strings
    expect(lines[0]!.line).not.toContain('?status=active');
    expect(lines[0]!.line).not.toContain('limit=10');
  });

  it('generates a fresh UUID correlation ID when header is missing or malformed (including CRLF/oversized) and never reflects invalid raw headers', async () => {
    const { logger, lines } = createMemoryLogger();
    const invalidHeaders = ['corr-bad\r\nX-Injected: evil', 'corr with spaces', 'x'.repeat(129)];

    for (const badHeader of invalidHeaders) {
      const request = {
        method: 'GET',
        url: 'https://nimphy.example/api/v1/cases',
        headers: {
          get: (name: string) => (name.toLowerCase() === 'x-correlation-id' ? badHeader : null),
        } as unknown as Headers,
      } as Request;

      const response = await handleListCases(request, {
        logger,
        requireUser: async (req, opts) =>
          requireApiUser(req, {
            ...opts,
            resolveUser: async () => {
              throw new UnauthenticatedError();
            },
          }),
      });

      expect(response.status).toBe(401);
      const headerId = response.headers.get('x-correlation-id');
      const body = (await response.json()) as { correlationId: string; code: string };
      expect(headerId).toMatch(/^[0-9a-f-]{36}$/i);
      expect(body.correlationId).toBe(headerId);
      expect(body.code).toBe('ERR-AUTH-001');
      expect(headerId).not.toBe(badHeader);
    }

    expect(lines).toHaveLength(3);
    for (const entry of lines) {
      expect(entry.level).toBe('warn');
      expect(entry.line).not.toContain('X-Injected');
      expect(entry.line).not.toContain('corr with spaces');
    }
  });

  it('logs CSRF failures and unexpected 500/503 errors once without exposing internal secrets or stacks', async () => {
    const { logger, lines } = createMemoryLogger();

    // 1. CSRF failure (403)
    const csrfFailReq = new Request('https://nimphy.example/api/v1/cases', {
      method: 'POST',
      headers: {
        'x-correlation-id': 'corr-csrf-fail-1',
        origin: 'https://evil.example',
      },
    });
    const csrfFailRes = await withRequestLogging(
      { request: csrfFailReq, route: '/api/v1/cases', logger },
      async (ctx) => {
        const auth = await requireApiUser(csrfFailReq, {
          correlationId: ctx.correlationId,
          getCsrfConfig: () => ({
            secret: 'sentinel-csrf-secret-value-at-least-32-chars',
            allowedOrigin: 'https://nimphy.example',
            isProduction: true,
          }),
          resolveUser: async () => TEST_USER,
        });
        return auth.ok ? NextResponse.json({ ok: true }) : auth.response;
      },
    );
    expect(csrfFailRes.status).toBe(403);
    expect(csrfFailRes.headers.get('x-correlation-id')).toBe('corr-csrf-fail-1');

    // 2. Infrastructure error (503)
    const infraReq = new Request('https://nimphy.example/api/v1/cases', {
      method: 'GET',
      headers: { 'x-correlation-id': 'corr-infra-503' },
    });
    const infraRes = await withRequestLogging(
      { request: infraReq, route: '/api/v1/cases', logger },
      async () => {
        throw new IdentityInfrastructureError(
          'persistence',
          'Connection failed: postgresql://app:sentinel_db_pass@db.internal:5432/nimphy',
        );
      },
    );
    expect(infraRes.status).toBe(503);
    const infraBody = (await infraRes.json()) as { correlationId: string; title: string };
    expect(infraBody.correlationId).toBe('corr-infra-503');
    expect(infraBody.title).toBe('Authentication service unavailable');

    // 3. Unexpected error (500)
    const errReq = new Request('https://nimphy.example/api/v1/cases', {
      method: 'GET',
      headers: { 'x-correlation-id': 'corr-err-500' },
    });
    const errRes = await withRequestLogging(
      { request: errReq, route: '/api/v1/cases', logger },
      async () => {
        throw new Error('Unexpected crash with sk-sentinel-openai-key-12345');
      },
    );
    expect(errRes.status).toBe(500);
    const errBody = (await errRes.json()) as { code: string; correlationId: string };
    expect(errBody.code).toBe('ERR-SYS-001');
    expect(errBody.correlationId).toBe('corr-err-500');

    expect(lines).toHaveLength(3);
    expect(lines[0]!.level).toBe('warn');
    expect(lines[1]!.level).toBe('error');
    expect(lines[2]!.level).toBe('error');
    expect(lines[1]!.line).not.toContain('sentinel_db_pass');
    expect(lines[2]!.line).not.toContain('sk-sentinel-openai-key-12345');
    expect(lines[2]!.parsed.error).not.toHaveProperty('stack');
  });

  it('instruments /api/auth/csrf GET route with correlation ID and structured log', async () => {
    const stdoutSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const prevSecret = process.env.CSRF_SECRET;
    const prevBaseUrl = process.env.APP_BASE_URL;

    try {
      process.env.CSRF_SECRET = 'sentinel-csrf-secret-value-at-least-32-chars';
      process.env.APP_BASE_URL = 'http://localhost:3000';

      const req = new Request('http://localhost:3000/api/auth/csrf', {
        method: 'GET',
        headers: { 'x-correlation-id': 'corr-csrf-ok' },
      });
      const res = await getCsrf(req);
      expect(res.status).toBe(200);
      expect(res.headers.get('x-correlation-id')).toBe('corr-csrf-ok');
      expect(stdoutSpy).toHaveBeenCalledTimes(1);
      const written = String(stdoutSpy.mock.calls[0]![0]);
      const parsed = JSON.parse(written) as Record<string, unknown>;
      expect(parsed.route).toBe('/api/auth/csrf');
      expect(parsed.correlationId).toBe('corr-csrf-ok');
      expect(parsed.status).toBe(200);
      expect(written).not.toContain('sentinel-csrf-secret');
    } finally {
      stdoutSpy.mockRestore();
      stderrSpy.mockRestore();
      if (prevSecret === undefined) delete process.env.CSRF_SECRET;
      else process.env.CSRF_SECRET = prevSecret;
      if (prevBaseUrl === undefined) delete process.env.APP_BASE_URL;
      else process.env.APP_BASE_URL = prevBaseUrl;
    }
  });

  describe('no-secret-in-logs regression suite', () => {
    it('never emits any synthetic sentinel secret or raw PII in serialized logs', async () => {
      const sentinels = {
        databaseUrl: 'postgresql://nimphy_admin:SENTINEL_DB_PWD_991@db.prod.local:5432/nimphy',
        bearerToken: 'SENTINEL_BEARER_TOKEN_88219',
        jwt: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzZW50aW5lbCI6InRydWUifQ.SENTINEL_JWT_SIG_771',
        paypalSecret: 'SENTINEL_PAYPAL_CLIENT_SECRET_661',
        aiApiKey: 'sk-SENTINEL_AI_API_KEY_551234',
        clerkSession: 'SENTINEL_CLERK_SESSION_TOK_441',
        cookie: 'nimphy_session=SENTINEL_COOKIE_VAL_331',
        csrfSecret: 'SENTINEL_CSRF_SECRET_2219988',
        webhookSig: 'SENTINEL_WEBHOOK_SIG_1119988',
        webhookRawBody:
          '{"event":"PAYMENT.CAPTURE.COMPLETED","payer":{"email":"sentinel@example.com"}}',
        prompt: 'SENTINEL_SYSTEM_PROMPT_TEXT_001',
        completion: 'SENTINEL_AI_COMPLETION_TEXT_002',
        email: 'sentinel-author-pii@example.com',
      };

      const { logger, lines } = createMemoryLogger();

      const req = new Request(
        'https://nimphy.example/api/v1/cases?token=' + sentinels.bearerToken,
        {
          method: 'POST',
          headers: {
            'x-correlation-id': 'corr-sentinel-check',
            authorization: `Bearer ${sentinels.bearerToken}`,
            cookie: sentinels.cookie,
          },
        },
      );

      const res = await withRequestLogging(
        { request: req, route: '/api/v1/cases', logger },
        async (ctx) => {
          ctx.setMeta({
            databaseUrl: sentinels.databaseUrl,
            authorization: `Bearer ${sentinels.bearerToken}`,
            jwt: sentinels.jwt,
            paypalSecret: sentinels.paypalSecret,
            apiKey: sentinels.aiApiKey,
            sessionToken: sentinels.clerkSession,
            cookie: sentinels.cookie,
            csrfSecret: sentinels.csrfSecret,
            signature: sentinels.webhookSig,
            rawBody: sentinels.webhookRawBody,
            prompt: sentinels.prompt,
            completion: sentinels.completion,
            email: sentinels.email,
            nested: {
              note: `Failed with ${sentinels.databaseUrl} and ${sentinels.email} and Bearer ${sentinels.bearerToken} and ${sentinels.jwt} and ${sentinels.aiApiKey}`,
            },
          });
          throw new ApiProblemError(
            'ERR-SYS-001',
            `DB ${sentinels.databaseUrl} user ${sentinels.email} key ${sentinels.aiApiKey}`,
          );
        },
      );

      expect(res.status).toBe(500);
      expect(lines).toHaveLength(1);

      const serialized = lines[0]!.line;
      for (const [name, sentinel] of Object.entries(sentinels)) {
        expect(serialized, `Sentinel "${name}" leaked in logs`).not.toContain(sentinel);
      }
      expect(serialized).not.toContain('SENTINEL_');
      expect(serialized).not.toContain('sentinel-author-pii@example.com');
    });
  });
});
