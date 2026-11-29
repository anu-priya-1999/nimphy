import type { UserId } from '@nimphy/domain';
import { redirect } from 'next/navigation';
import type { NextResponse } from 'next/server';
import {
  createProblemResponse,
  mapErrorToResponse,
  type ApiErrorCode,
  type ApiProblemBody,
} from '../api/errors';
import { resolveRequestCorrelationId } from '../logging/request-logger';
import {
  CSRF_SAFE_METHODS,
  resolveCsrfConfig,
  verifyCsrfRequest,
  type CsrfConfig,
  type CsrfRequestLike,
} from '../security/csrf';
import {
  ForbiddenResourceError,
  InactiveAccountError,
  requireCurrentUser,
  UnauthenticatedError,
  type AuthenticatedUser,
} from './index';

export interface PageGuardOptions {
  readonly redirectTo?: string;
  readonly resolveUser?: () => Promise<AuthenticatedUser>;
  readonly redirectFn?: (url: string) => never;
}

/**
 * Server Component / Page authentication guard.
 * Unauthenticated or inactive users are redirected to sign-in.
 * Infrastructure errors propagate so failures fail closed.
 */
export async function requirePageUser(options: PageGuardOptions = {}): Promise<AuthenticatedUser> {
  const resolveUser = options.resolveUser ?? requireCurrentUser;
  const redirectFn = options.redirectFn ?? redirect;

  try {
    return await resolveUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError || error instanceof InactiveAccountError) {
      const target = options.redirectTo
        ? `/sign-in?redirect_url=${encodeURIComponent(options.redirectTo)}`
        : '/sign-in';
      return redirectFn(target);
    }
    throw error;
  }
}

/**
 * Enforces resource ownership for a pre-loaded resource owner `UserId`.
 * Throws `ForbiddenResourceError` (404 ERR-RES-001) on mismatch to avoid existence leaks.
 */
export function assertResourceOwner(actorUserId: UserId, ownerUserId: UserId): void {
  if (actorUserId !== ownerUserId) {
    throw new ForbiddenResourceError('Resource not found');
  }
}

export type ProblemDetailBody = ApiProblemBody;

export function createErrorResponse(
  code: ApiErrorCode,
  title: string,
  status: number,
  correlationId?: string,
): NextResponse<ProblemDetailBody> {
  return createProblemResponse(code, correlationId, { status, title });
}

/**
 * Maps authentication, authorization, CSRF, and infrastructure errors
 * to RFC 7807 JSON responses without leaking internal details.
 */
export function mapAuthErrorToResponse(
  error: unknown,
  correlationId?: string,
): NextResponse<ProblemDetailBody> {
  return mapErrorToResponse(error, correlationId);
}

export interface ApiGuardOptions {
  readonly enforceCsrf?: boolean;
  readonly correlationId?: string;
  readonly resolveUser?: () => Promise<AuthenticatedUser>;
  readonly getCsrfConfig?: () => CsrfConfig;
}

export type ApiGuardResult =
  | { readonly ok: true; readonly user: AuthenticatedUser; readonly correlationId: string }
  | { readonly ok: false; readonly response: NextResponse<ProblemDetailBody> };

/**
 * Route Handler authentication + CSRF guard.
 * Enforces CSRF on mutating HTTP methods (POST, PUT, PATCH, DELETE) unless explicitly disabled,
 * and resolves/requires an active local Nimphy user.
 */
export async function requireApiUser(
  request: CsrfRequestLike,
  options: ApiGuardOptions = {},
): Promise<ApiGuardResult> {
  const correlationId = options.correlationId ?? resolveRequestCorrelationId(request);
  const method = request.method.toUpperCase();
  const shouldCheckCsrf = options.enforceCsrf ?? !CSRF_SAFE_METHODS.has(method);

  try {
    if (shouldCheckCsrf) {
      const csrfConfig = (options.getCsrfConfig ?? resolveCsrfConfig)();
      verifyCsrfRequest(request, csrfConfig);
    }

    const resolveUser = options.resolveUser ?? requireCurrentUser;
    const user = await resolveUser();
    return { ok: true, user, correlationId };
  } catch (error) {
    return { ok: false, response: mapAuthErrorToResponse(error, correlationId) };
  }
}
