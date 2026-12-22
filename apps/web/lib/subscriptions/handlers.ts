import { createPgSubscriptionRepository, type SubscriptionRepository } from '@nimphy/persistence';
import { NextResponse } from 'next/server';
import type { ApiGuardOptions, ApiGuardResult } from '../auth/guards';
import { getServerDatabasePool } from '../db/server-db';
import type { AppLogger } from '../logging/logger';
import { executeAuthenticatedRequest } from '../logging/request-logger';
import { getUserSubscriptionMeUseCase, listSubscriptionPlansUseCase } from './use-cases';

export interface SubscriptionRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
  readonly getSubscriptionRepo?: () => SubscriptionRepository;
  readonly now?: () => Date;
  readonly env?: Record<string, string | undefined>;
}

function resolveSubscriptionRepo(deps?: SubscriptionRouteDeps): SubscriptionRepository {
  return deps?.getSubscriptionRepo
    ? deps.getSubscriptionRepo()
    : createPgSubscriptionRepository(getServerDatabasePool());
}

function jsonWithCorrelation(body: unknown, status: number, correlationId: string): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'x-correlation-id': correlationId,
    },
  });
}

/**
 * GET /api/v1/plans
 * Server-authoritative three-plan subscription catalogue (`Free`, `Creator`, `Publisher`).
 */
export async function handleGetPlans(
  request: Request,
  deps?: SubscriptionRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(request, '/api/v1/plans', deps, async ({ correlationId }) => {
    const result = await listSubscriptionPlansUseCase({
      subscriptionRepo: resolveSubscriptionRepo(deps),
    });
    return jsonWithCorrelation(result, 200, correlationId);
  });
}

/**
 * GET /api/v1/subscriptions/me
 * Server-derived subscription status and resolved entitlements for the authenticated user.
 */
export async function handleGetMySubscription(
  request: Request,
  deps?: SubscriptionRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/subscriptions/me',
    deps,
    async ({ user, correlationId }) => {
      const result = await getUserSubscriptionMeUseCase(
        {
          subscriptionRepo: resolveSubscriptionRepo(deps),
          now: deps?.now,
          env: deps?.env,
        },
        { userId: user.id },
      );
      return jsonWithCorrelation(result, 200, correlationId);
    },
  );
}
