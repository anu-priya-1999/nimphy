import { parseCaseId, parseOrderId, parseUserId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import type { ApiGuardResult } from '../auth/guards';
import { UnauthenticatedError } from '../auth/identity';
import type { AppLogger } from '../logging/logger';
import {
  handleCreateOrder,
  handleGetActivePricePoints,
  handleGetOrderStatus,
  type RetiredPaymentRouteDeps,
} from './handlers';

const OWNER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const CASE_ID = parseCaseId('33333333-3333-4333-8333-333333333333');
const ORDER_ID = parseOrderId('55555555-5555-4555-8555-555555555555');

const noopLogger: AppLogger = {
  log: () => {},
};

function makeDeps(authUserId: typeof OWNER_ID | null): RetiredPaymentRouteDeps {
  return {
    logger: noopLogger,
    requireUser: async (_req, options): Promise<ApiGuardResult> => {
      if (!authUserId) {
        throw new UnauthenticatedError('Authentication required');
      }
      return {
        ok: true,
        user: {
          id: authUserId,
          idpSubject: `user_${authUserId}`,
          email: 'author@example.com',
        },
        correlationId: options?.correlationId ?? 'test-corr-id',
      };
    },
  };
}

describe('Retired Legacy One-Time Payment Endpoints (410 Gone)', () => {
  it('rejects unauthenticated callers with 401 ERR-AUTH-001 on all retired endpoints', async () => {
    const unauthPricePoints = await handleGetActivePricePoints(
      new Request('http://localhost:3000/api/v1/price-points/active'),
      makeDeps(null),
    );
    expect(unauthPricePoints.status).toBe(401);
    expect(((await unauthPricePoints.json()) as { code: string }).code).toBe('ERR-AUTH-001');

    const unauthCreate = await handleCreateOrder(
      new Request(`http://localhost:3000/api/v1/cases/${CASE_ID}/orders`, {
        method: 'POST',
        body: '{}',
      }),
      { caseId: CASE_ID },
      makeDeps(null),
    );
    expect(unauthCreate.status).toBe(401);
    expect(((await unauthCreate.json()) as { code: string }).code).toBe('ERR-AUTH-001');

    const unauthStatus = await handleGetOrderStatus(
      new Request(`http://localhost:3000/api/v1/orders/${ORDER_ID}`),
      { orderId: ORDER_ID },
      makeDeps(null),
    );
    expect(unauthStatus.status).toBe(401);
    expect(((await unauthStatus.json()) as { code: string }).code).toBe('ERR-AUTH-001');
  });

  it('returns 410 ERR-PAY-006 for authenticated callers on all retired endpoints', async () => {
    const pricePointsRes = await handleGetActivePricePoints(
      new Request('http://localhost:3000/api/v1/price-points/active'),
      makeDeps(OWNER_ID),
    );
    expect(pricePointsRes.status).toBe(410);
    expect(((await pricePointsRes.json()) as { code: string }).code).toBe('ERR-PAY-006');

    const createOrderRes = await handleCreateOrder(
      new Request(
        `http://localhost:3000/api/v1/cases/${CASE_ID}/orders?approved=true&status=COMPLETED&token=PP-123`,
        {
          method: 'POST',
          headers: { 'idempotency-key': 'legacy-create-1', 'content-type': 'application/json' },
          body: JSON.stringify({ pricePointCode: 'dossier_standard_usd', status: 'COMPLETED' }),
        },
      ),
      { caseId: CASE_ID },
      makeDeps(OWNER_ID),
    );
    expect(createOrderRes.status).toBe(410);
    expect(((await createOrderRes.json()) as { code: string }).code).toBe('ERR-PAY-006');

    const orderStatusRes = await handleGetOrderStatus(
      new Request(
        `http://localhost:3000/api/v1/orders/${ORDER_ID}?status=COMPLETED&entitlement=active`,
      ),
      { orderId: ORDER_ID },
      makeDeps(OWNER_ID),
    );
    expect(orderStatusRes.status).toBe(410);
    expect(((await orderStatusRes.json()) as { code: string }).code).toBe('ERR-PAY-006');
  });
});
