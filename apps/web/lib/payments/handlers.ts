import type { NextResponse } from 'next/server';
import { ApiProblemError } from '../api/errors';
import type { ApiGuardOptions, ApiGuardResult } from '../auth/guards';
import type { AppLogger } from '../logging/logger';
import { executeAuthenticatedRequest } from '../logging/request-logger';

export interface RetiredPaymentRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
}

/**
 * EP-015: GET /api/v1/price-points/active
 * Permanently retired with 410 Gone under the subscription-only commercial model.
 */
export async function handleGetActivePricePoints(
  request: Request,
  deps?: RetiredPaymentRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(request, '/api/v1/price-points/active', deps, async () => {
    throw new ApiProblemError(
      'ERR-PAY-006',
      'Legacy one-time price-point endpoint is retired under the subscription-only model',
    );
  });
}

/**
 * EP-016: POST /api/v1/cases/{caseId}/orders
 * Permanently retired with 410 Gone under the subscription-only commercial model.
 */
export async function handleCreateOrder(
  request: Request,
  _context: { readonly caseId: string },
  deps?: RetiredPaymentRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(request, '/api/v1/cases/[caseId]/orders', deps, async () => {
    throw new ApiProblemError(
      'ERR-PAY-006',
      'Legacy one-time order creation is retired under the subscription-only model',
    );
  });
}

/**
 * EP-017: GET /api/v1/orders/{orderId}
 * Permanently retired with 410 Gone under the subscription-only commercial model.
 */
export async function handleGetOrderStatus(
  request: Request,
  _context: { readonly orderId: string },
  deps?: RetiredPaymentRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(request, '/api/v1/orders/[orderId]', deps, async () => {
    throw new ApiProblemError(
      'ERR-PAY-006',
      'Legacy one-time order status polling is retired under the subscription-only model',
    );
  });
}
