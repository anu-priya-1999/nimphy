import crypto from 'node:crypto';
import {
  CORRELATION_ID_HEADER,
  resolveCorrelationId,
  serializeSafeError,
  type SafeErrorPayload,
} from '@nimphy/domain';
import type { NextResponse } from 'next/server';
import { mapErrorToResponse } from '../api/errors';
import type { AuthenticatedUser } from '../auth';
import { requireApiUser, type ApiGuardOptions, type ApiGuardResult } from '../auth/guards';
import { appLogger, selectLogLevelForStatus, type AppLogger } from './logger';

export interface RequestLoggingOptions {
  readonly request: Pick<Request, 'method' | 'headers'>;
  readonly route: string;
  readonly logger?: AppLogger;
  readonly now?: () => number;
}

export interface RequestLogContext {
  readonly correlationId: string;
  setUserId(userId: string): void;
  setError(error: unknown): void;
  setMeta(meta: Record<string, unknown>): void;
}

/**
 * Resolves a single valid correlation ID for an incoming request.
 * Uses `x-correlation-id` when it matches `^[A-Za-z0-9._-]{1,128}$`;
 * otherwise generates a fresh UUIDv4 without reflecting the invalid header.
 */
export function resolveRequestCorrelationId(request: {
  readonly headers: { get(name: string): string | null };
}): string {
  return resolveCorrelationId(request.headers.get(CORRELATION_ID_HEADER), () =>
    crypto.randomUUID(),
  );
}

/**
 * Wraps an HTTP route handler to own correlation ID resolution and emit exactly
 * one structured JSON completion record per request (including auth/CSRF failures
 * and unexpected 500/503 errors).
 */
export async function withRequestLogging(
  options: RequestLoggingOptions,
  handler: (ctx: RequestLogContext) => Promise<NextResponse>,
): Promise<NextResponse> {
  const getNow = options.now ?? (() => Date.now());
  const startedAt = getNow();
  const correlationId = resolveRequestCorrelationId(options.request);
  const logger = options.logger ?? appLogger;
  const method = options.request.method.toUpperCase();

  let userId: string | undefined;
  let capturedError: SafeErrorPayload | undefined;
  let extraMeta: Record<string, unknown> | undefined;
  let response: NextResponse;

  const ctx: RequestLogContext = {
    correlationId,
    setUserId(id: string) {
      userId = id;
    },
    setError(error: unknown) {
      capturedError = serializeSafeError(error);
    },
    setMeta(meta: Record<string, unknown>) {
      extraMeta = meta;
    },
  };

  try {
    response = await handler(ctx);
  } catch (error) {
    capturedError = serializeSafeError(error);
    response = mapErrorToResponse(error, correlationId);
  }

  const durationMs = Math.max(0, getNow() - startedAt);
  const status = response.status;
  const level = selectLogLevelForStatus(status);

  logger.log({
    timestamp: new Date(getNow()).toISOString(),
    level,
    event: 'http.request.completed',
    correlationId,
    method,
    route: options.route,
    status,
    durationMs,
    ...(userId !== undefined ? { userId } : {}),
    ...(capturedError !== undefined ? { error: capturedError } : {}),
    ...(extraMeta !== undefined ? { meta: extraMeta } : {}),
  });

  return response;
}

export interface AuthenticatedRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
}

/**
 * Executes an authenticated API route inside `withRequestLogging`, resolving a single
 * correlation ID, enforcing auth/CSRF via `requireApiUser`, and mapping errors without
 * duplicate log records.
 */
export async function executeAuthenticatedRequest(
  request: Request,
  route: string,
  deps: AuthenticatedRouteDeps | undefined,
  handler: (auth: {
    readonly user: AuthenticatedUser;
    readonly correlationId: string;
  }) => Promise<NextResponse>,
): Promise<NextResponse> {
  return withRequestLogging({ request, route, logger: deps?.logger }, async (ctx) => {
    const authResult = await (deps?.requireUser ?? requireApiUser)(request, {
      correlationId: ctx.correlationId,
    });
    if (!authResult.ok) {
      return authResult.response;
    }

    ctx.setUserId(authResult.user.id);
    try {
      return await handler({
        user: authResult.user,
        correlationId: authResult.correlationId,
      });
    } catch (error) {
      ctx.setError(error);
      return mapErrorToResponse(error, authResult.correlationId);
    }
  });
}
