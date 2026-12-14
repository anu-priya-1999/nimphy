import {
  parseCaseId,
  parseOrderId,
  parsePricePointId,
  parseUserId,
  type CurrencyCode,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  settleCapture,
  type OrderSnapshot,
  type OrderStatus,
  type SettlementConfig,
  type SettlementEvidence,
  type SettlementEvidenceKind,
  type SettlementEvidenceSource,
} from './index';

const ORDER_ID = parseOrderId('11111111-1111-4111-8111-111111111111');
const USER_ID = parseUserId('22222222-2222-4222-8222-222222222222');
const CASE_ID = parseCaseId('33333333-3333-4333-8333-333333333333');
const PRICE_POINT_ID = parsePricePointId('44444444-4444-4444-8444-444444444444');
const USD: CurrencyCode = 'USD';

const CONFIG: SettlementConfig = {
  expectedPayeeMerchantId: 'MERCHANT-123',
};

function makeOrder(overrides: Partial<OrderSnapshot> = {}): OrderSnapshot {
  return {
    id: ORDER_ID,
    userId: USER_ID,
    caseId: CASE_ID,
    pricePointId: PRICE_POINT_ID,
    amountMinor: 5900,
    currency: USD,
    status: 'CAPTURE_REQUESTED',
    paypalOrderId: 'PP-ORDER-1',
    paypalCaptureId: null,
    captureStatus: null,
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<SettlementEvidence> = {}): SettlementEvidence {
  return {
    source: 'capture_response',
    kind: 'capture_completed',
    paypalOrderId: 'PP-ORDER-1',
    paypalCaptureId: 'PP-CAP-1',
    amountMinor: 5900,
    currency: USD,
    payeeMerchantId: 'MERCHANT-123',
    captureStatus: 'COMPLETED',
    ...overrides,
  };
}

describe('settleCapture', () => {
  it('grants dossier_export entitlement on CAPTURE_REQUESTED -> COMPLETED across S1, S2, S3', () => {
    const sources: readonly SettlementEvidenceSource[] = [
      'capture_response',
      'webhook',
      'reconciliation',
    ];
    for (const source of sources) {
      const decision = settleCapture(makeOrder(), makeEvidence({ source }), CONFIG);
      expect(decision).toEqual({
        outcome: 'APPLIED',
        fromStatus: 'CAPTURE_REQUESTED',
        toStatus: 'COMPLETED',
        paypalCaptureId: 'PP-CAP-1',
        captureStatus: 'COMPLETED',
        entitlementAction: {
          kind: 'grant',
          scope: 'dossier_export',
          caseId: CASE_ID,
        },
      });
    }
  });

  it('returns ALREADY_APPLIED idempotently when capture_completed arrives for COMPLETED, REFUNDED, or REVERSED order', () => {
    for (const status of ['COMPLETED', 'REFUNDED', 'REVERSED'] as const) {
      const decision = settleCapture(
        makeOrder({ status, paypalCaptureId: 'PP-CAP-1', captureStatus: 'COMPLETED' }),
        makeEvidence({ source: 'webhook', kind: 'capture_completed' }),
        CONFIG,
      );
      expect(decision).toEqual({
        outcome: 'ALREADY_APPLIED',
        currentStatus: status,
        outcomeReason: 'ALREADY_APPLIED',
      });
    }
  });

  it('handles capture_pending without granting entitlement and is idempotent once completed', () => {
    const pendingDecision = settleCapture(
      makeOrder({ status: 'CAPTURE_REQUESTED' }),
      makeEvidence({ source: 'webhook', kind: 'capture_pending', captureStatus: 'PENDING' }),
      CONFIG,
    );
    expect(pendingDecision).toEqual({
      outcome: 'PENDING',
      currentStatus: 'CAPTURE_REQUESTED',
      captureStatus: 'PENDING',
      entitlementAction: { kind: 'none' },
    });

    const unexpectedPending = settleCapture(
      makeOrder({ status: 'APPROVAL_PENDING' }),
      makeEvidence({ source: 'webhook', kind: 'capture_pending', captureStatus: 'PENDING' }),
      CONFIG,
    );
    expect(unexpectedPending).toEqual({
      outcome: 'REJECTED',
      reason: 'UNEXPECTED_CAPTURE',
      reviewFlag: 'UNEXPECTED_CAPTURE',
      entitlementAction: { kind: 'none' },
    });

    const alreadyCompleted = settleCapture(
      makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1' }),
      makeEvidence({ source: 'webhook', kind: 'capture_pending', captureStatus: 'PENDING' }),
      CONFIG,
    );
    expect(alreadyCompleted).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'COMPLETED',
      outcomeReason: 'ALREADY_APPLIED',
    });
  });

  it('transitions CAPTURE_REQUESTED -> FAILED on capture_denied and is idempotent on FAILED', () => {
    const denied = settleCapture(
      makeOrder({ status: 'CAPTURE_REQUESTED' }),
      makeEvidence({ source: 'webhook', kind: 'capture_denied', captureStatus: 'DECLINED' }),
      CONFIG,
    );
    expect(denied).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'CAPTURE_REQUESTED',
      toStatus: 'FAILED',
      paypalCaptureId: 'PP-CAP-1',
      captureStatus: 'DECLINED',
      entitlementAction: { kind: 'none' },
    });

    const alreadyFailed = settleCapture(
      makeOrder({ status: 'FAILED', paypalCaptureId: 'PP-CAP-1' }),
      makeEvidence({ source: 'webhook', kind: 'capture_denied', captureStatus: 'DECLINED' }),
      CONFIG,
    );
    expect(alreadyFailed).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'FAILED',
      outcomeReason: 'ALREADY_APPLIED',
    });

    const invalidDenied = settleCapture(
      makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1' }),
      makeEvidence({ source: 'webhook', kind: 'capture_denied', captureStatus: 'DECLINED' }),
      CONFIG,
    );
    expect(invalidDenied.outcome).toBe('REJECTED');
  });

  it('revokes entitlement with refund or reversal on COMPLETED -> REFUNDED | REVERSED (ADR-018)', () => {
    const refunded = settleCapture(
      makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1', caseId: null }),
      makeEvidence({ source: 'webhook', kind: 'refunded', captureStatus: 'REFUNDED' }),
      CONFIG,
    );
    expect(refunded).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'COMPLETED',
      toStatus: 'REFUNDED',
      paypalCaptureId: 'PP-CAP-1',
      captureStatus: 'REFUNDED',
      entitlementAction: {
        kind: 'revoke',
        revokeReason: 'refund',
      },
    });

    const reversed = settleCapture(
      makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1' }),
      makeEvidence({ source: 'reconciliation', kind: 'reversed', captureStatus: 'REVERSED' }),
      CONFIG,
    );
    expect(reversed).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'COMPLETED',
      toStatus: 'REVERSED',
      paypalCaptureId: 'PP-CAP-1',
      captureStatus: 'REVERSED',
      entitlementAction: {
        kind: 'revoke',
        revokeReason: 'reversal',
      },
    });

    expect(
      settleCapture(
        makeOrder({ status: 'REFUNDED', paypalCaptureId: 'PP-CAP-1' }),
        makeEvidence({ source: 'webhook', kind: 'refunded', captureStatus: 'REFUNDED' }),
        CONFIG,
      ),
    ).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'REFUNDED',
      outcomeReason: 'ALREADY_APPLIED',
    });

    // Out-of-order refund before completion is rejected (cannot revoke before COMPLETED)
    expect(
      settleCapture(
        makeOrder({ status: 'CAPTURE_REQUESTED' }),
        makeEvidence({ source: 'webhook', kind: 'refunded', captureStatus: 'REFUNDED' }),
        CONFIG,
      ),
    ).toEqual({
      outcome: 'REJECTED',
      reason: 'INVALID_TRANSITION',
      reviewFlag: 'INVALID_TRANSITION',
      entitlementAction: { kind: 'none' },
    });

    // capture_response cannot trigger refund
    expect(
      settleCapture(
        makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1' }),
        makeEvidence({ source: 'capture_response', kind: 'refunded', captureStatus: 'REFUNDED' }),
        CONFIG,
      ),
    ).toEqual({
      outcome: 'REJECTED',
      reason: 'INVALID_TRANSITION',
      reviewFlag: 'INVALID_TRANSITION',
      entitlementAction: { kind: 'none' },
    });
  });

  it('rejects mismatches, unexpected captures, and purged cases before grant', () => {
    expect(settleCapture(makeOrder({ paypalOrderId: null }), makeEvidence(), CONFIG).outcome).toBe(
      'REJECTED',
    );
    expect(
      settleCapture(makeOrder(), makeEvidence({ paypalOrderId: 'WRONG' }), CONFIG),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'PAYPAL_ORDER_MISMATCH' });

    expect(settleCapture(makeOrder(), makeEvidence({ amountMinor: 9900 }), CONFIG)).toMatchObject({
      outcome: 'REJECTED',
      reason: 'AMOUNT_MISMATCH',
    });

    expect(settleCapture(makeOrder(), makeEvidence({ currency: 'EUR' }), CONFIG)).toMatchObject({
      outcome: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
    });

    expect(
      settleCapture(makeOrder(), makeEvidence({ payeeMerchantId: 'OTHER' }), CONFIG),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'PAYEE_MISMATCH' });

    expect(
      settleCapture(
        makeOrder({ status: 'COMPLETED', paypalCaptureId: 'PP-CAP-1' }),
        makeEvidence({ paypalCaptureId: 'PP-CAP-OTHER' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'CAPTURE_ID_MISMATCH' });

    expect(
      settleCapture(
        makeOrder({ status: 'APPROVAL_PENDING' }),
        makeEvidence({ source: 'webhook', kind: 'capture_completed' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'UNEXPECTED_CAPTURE' });

    expect(
      settleCapture(
        makeOrder({ status: 'CAPTURE_REQUESTED', caseId: null }),
        makeEvidence({ source: 'webhook', kind: 'capture_completed' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'CASE_PURGED_BEFORE_GRANT' });
  });

  it('rejects incomplete or inconsistent evidence and cross-terminal regressions', () => {
    expect(
      settleCapture(makeOrder(), makeEvidence({ paypalOrderId: '   ' }), CONFIG),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_EVIDENCE' });

    expect(settleCapture(makeOrder(), makeEvidence({ paypalCaptureId: '' }), CONFIG)).toMatchObject(
      { outcome: 'REJECTED', reason: 'INVALID_EVIDENCE' },
    );

    expect(settleCapture(makeOrder(), makeEvidence({ payeeMerchantId: '' }), CONFIG)).toMatchObject(
      { outcome: 'REJECTED', reason: 'INVALID_EVIDENCE' },
    );

    expect(
      settleCapture(makeOrder(), makeEvidence(), { expectedPayeeMerchantId: '  ' }),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_EVIDENCE' });

    expect(settleCapture(makeOrder(), makeEvidence({ amountMinor: 0 }), CONFIG)).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_EVIDENCE',
    });

    expect(
      settleCapture(
        makeOrder(),
        makeEvidence({ kind: 'capture_completed', captureStatus: 'PENDING' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_EVIDENCE' });

    expect(
      settleCapture(
        makeOrder(),
        makeEvidence({ kind: 'capture_denied', captureStatus: 'FAILED' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'APPLIED', toStatus: 'FAILED' });

    // Cross-terminal rejections
    expect(
      settleCapture(
        makeOrder({ status: 'REFUNDED', paypalCaptureId: 'PP-CAP-1' }),
        makeEvidence({ source: 'webhook', kind: 'reversed', captureStatus: 'REVERSED' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_TRANSITION' });

    expect(
      settleCapture(
        makeOrder({ status: 'REVERSED', paypalCaptureId: 'PP-CAP-1' }),
        makeEvidence({ source: 'webhook', kind: 'refunded', captureStatus: 'REFUNDED' }),
        CONFIG,
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_TRANSITION' });

    for (const terminal of ['FAILED', 'EXPIRED'] as const) {
      expect(
        settleCapture(
          makeOrder({ status: terminal }),
          makeEvidence({ source: 'webhook', kind: 'capture_completed' }),
          CONFIG,
        ),
      ).toMatchObject({ outcome: 'REJECTED', reason: 'UNEXPECTED_CAPTURE' });
    }
  });

  it('property test: any interleaving of S1/S2/S3 deliveries yields at most one entitlement grant and deterministic terminal state', () => {
    const sources: readonly SettlementEvidenceSource[] = [
      'capture_response',
      'webhook',
      'reconciliation',
    ];
    const events: readonly { kind: SettlementEvidenceKind; status: string }[] = [
      { kind: 'capture_pending', status: 'PENDING' },
      { kind: 'capture_completed', status: 'COMPLETED' },
      { kind: 'capture_completed', status: 'COMPLETED' },
      { kind: 'refunded', status: 'REFUNDED' },
    ];

    // Deterministic seeded PRNG (LCG) for reproducible property testing
    let seed = 0x5f3759df;
    const nextInt = (max: number): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed % max;
    };

    for (let trial = 0; trial < 200; trial++) {
      let order = makeOrder({ status: 'CAPTURE_REQUESTED' });
      let grantCount = 0;
      let activeEntitlement = false;

      // Shuffle a copy of evidence deliveries
      const stream = events.map((e) => ({
        kind: e.kind,
        captureStatus: e.status,
        source: sources[nextInt(sources.length)]!,
      }));
      for (let i = stream.length - 1; i > 0; i--) {
        const j = nextInt(i + 1);
        [stream[i], stream[j]] = [stream[j]!, stream[i]!];
      }

      for (const item of stream) {
        const decision = settleCapture(
          order,
          makeEvidence({
            source: item.source,
            kind: item.kind,
            captureStatus: item.captureStatus,
          }),
          CONFIG,
        );

        if (decision.outcome === 'APPLIED') {
          order = {
            ...order,
            status: decision.toStatus,
            paypalCaptureId: decision.paypalCaptureId,
            captureStatus: decision.captureStatus,
          };
          if (decision.entitlementAction.kind === 'grant') {
            grantCount += 1;
            activeEntitlement = true;
          } else if (decision.entitlementAction.kind === 'revoke') {
            activeEntitlement = false;
          }
        }
      }

      expect(grantCount).toBeLessThanOrEqual(1);
      if (order.status === 'REFUNDED' || order.status === 'REVERSED') {
        expect(activeEntitlement).toBe(false);
      }
      if (order.status === 'COMPLETED') {
        expect(grantCount).toBe(1);
        expect(activeEntitlement).toBe(true);
      }
      // Verify ORDER_STATUSES invariant holds
      const validFinal: ReadonlySet<OrderStatus> = new Set([
        'CAPTURE_REQUESTED',
        'COMPLETED',
        'REFUNDED',
      ]);
      expect(validFinal.has(order.status)).toBe(true);
    }
  });
});
