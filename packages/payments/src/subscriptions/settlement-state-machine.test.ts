import {
  parseRecurringPaymentId,
  parseSettlementRecordId,
  parseSubscriptionId,
  parseUserId,
} from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  applySettlementEvent,
  evaluateSettlementTransition,
  isTerminalSettlementStatus,
  SETTLEMENT_STATUSES,
  type SettlementEventEvidence,
  type SettlementSnapshot,
  type SettlementStatus,
  type SettlementTransitionEvent,
} from './index';

const ALL_EVENTS: readonly SettlementTransitionEvent[] = [
  'PAYOUT_CREDITED',
  'PAYOUT_HELD',
  'PAYOUT_FAILED',
  'HOLD_RELEASED_AND_SETTLED',
  'PAYOUT_REINITIATED',
  'RECONCILIATION_COMPLETED',
];

function makeSettlement(overrides: Partial<SettlementSnapshot> = {}): SettlementSnapshot {
  return {
    id: parseSettlementRecordId('11111111-1111-4111-8111-111111111111'),
    recurringPaymentId: parseRecurringPaymentId('22222222-2222-4222-8222-222222222222'),
    subscriptionId: parseSubscriptionId('33333333-3333-4333-8333-333333333333'),
    userId: parseUserId('44444444-4444-4444-8444-444444444444'),
    providerKey: 'cashfree_upi_autopay',
    providerPaymentRef: 'cf_pay_001',
    providerPayoutRef: null,
    grossAmountMinor: 168500,
    grossCurrency: 'INR',
    providerFeeMinor: 3977,
    taxOrDeductionMinor: 0,
    fxRate: null,
    netSettlementMinor: 164523,
    settlementCurrency: 'INR',
    status: 'SETTLEMENT_PENDING',
    reconciliationDiffMinor: null,
    ...overrides,
  };
}

function makeEvidence(overrides: Partial<SettlementEventEvidence> = {}): SettlementEventEvidence {
  return {
    event: 'PAYOUT_CREDITED',
    providerKey: 'cashfree_upi_autopay',
    providerPaymentRef: 'cf_pay_001',
    providerPayoutRef: 'UTR123456789',
    grossAmountMinor: 168500,
    grossCurrency: 'INR',
    providerFeeMinor: 3977,
    taxOrDeductionMinor: 0,
    fxRate: null,
    netSettlementMinor: 164523,
    settlementCurrency: 'INR',
    ...overrides,
  };
}

describe('Merchant Settlement State Machine (STEP-028)', () => {
  it('permits every valid transition in doc 08 §15.4, rejects invalid ones, and never affects customer access', () => {
    const expectedValid: Record<string, SettlementStatus> = {
      'SETTLEMENT_PENDING:PAYOUT_CREDITED': 'SETTLEMENT_COMPLETED',
      'SETTLEMENT_PENDING:PAYOUT_HELD': 'SETTLEMENT_DELAYED_OR_HELD',
      'SETTLEMENT_PENDING:PAYOUT_FAILED': 'SETTLEMENT_FAILED',
      'SETTLEMENT_DELAYED_OR_HELD:HOLD_RELEASED_AND_SETTLED': 'SETTLEMENT_COMPLETED',
      'SETTLEMENT_DELAYED_OR_HELD:PAYOUT_FAILED': 'SETTLEMENT_FAILED',
      'SETTLEMENT_FAILED:PAYOUT_REINITIATED': 'SETTLEMENT_PENDING',
      'SETTLEMENT_COMPLETED:RECONCILIATION_COMPLETED': 'RECONCILED_OR_DISCREPANT',
    };

    for (const status of SETTLEMENT_STATUSES) {
      for (const event of ALL_EVENTS) {
        const key = `${status}:${event}`;
        const result = evaluateSettlementTransition(status, event);
        if (expectedValid[key]) {
          expect(result).toEqual({
            allowed: true,
            nextStatus: expectedValid[key],
            isTerminal: expectedValid[key] === 'RECONCILED_OR_DISCREPANT',
            affectsCustomerAccess: false,
          });
        } else {
          expect(result.allowed).toBe(false);
        }
      }
    }
  });

  it('identifies terminal settlement status and rejects unknown runtime status', () => {
    expect(isTerminalSettlementStatus('SETTLEMENT_PENDING')).toBe(false);
    expect(isTerminalSettlementStatus('SETTLEMENT_COMPLETED')).toBe(false);
    expect(isTerminalSettlementStatus('SETTLEMENT_DELAYED_OR_HELD')).toBe(false);
    expect(isTerminalSettlementStatus('SETTLEMENT_FAILED')).toBe(false);
    expect(isTerminalSettlementStatus('RECONCILED_OR_DISCREPANT')).toBe(true);

    expect(evaluateSettlementTransition('UNKNOWN' as SettlementStatus, 'PAYOUT_CREDITED')).toEqual({
      allowed: false,
      reason: 'Unsupported settlement status "UNKNOWN"',
    });
  });

  it('computes single-currency reconciliation diff deterministically and preserves cross-currency FX separation', () => {
    const completed = makeSettlement({
      status: 'SETTLEMENT_COMPLETED',
      providerPayoutRef: 'UTR123456789',
    });

    const reconciled = applySettlementEvent(
      completed,
      makeEvidence({ event: 'RECONCILIATION_COMPLETED' }),
    );
    expect(reconciled).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'SETTLEMENT_COMPLETED',
      toStatus: 'RECONCILED_OR_DISCREPANT',
      isTerminal: true,
      affectsCustomerAccess: false,
      providerPayoutRef: 'UTR123456789',
      reconciliationDiffMinor: 0,
    });

    // Discrepancy detected: netSettlementMinor is 100 minor units lower than expected
    const discrepant = applySettlementEvent(
      completed,
      makeEvidence({ event: 'RECONCILIATION_COMPLETED', netSettlementMinor: 164423 }),
    );
    expect(discrepant).toMatchObject({
      outcome: 'APPLIED',
      toStatus: 'RECONCILED_OR_DISCREPANT',
      reconciliationDiffMinor: 100,
    });

    // Cross-currency settlement (USD -> INR) preserves fxRate string and separate currencies
    const usdToInr = makeSettlement({
      providerKey: 'paypal_subscriptions',
      grossAmountMinor: 2000,
      grossCurrency: 'USD',
      providerFeeMinor: 118,
      taxOrDeductionMinor: 21,
      fxRate: '84.2500',
      netSettlementMinor: 156789,
      settlementCurrency: 'INR',
      status: 'SETTLEMENT_COMPLETED',
    });
    const fxReconciled = applySettlementEvent(
      usdToInr,
      makeEvidence({
        event: 'RECONCILIATION_COMPLETED',
        providerKey: 'paypal_subscriptions',
        grossAmountMinor: 2000,
        grossCurrency: 'USD',
        providerFeeMinor: 118,
        taxOrDeductionMinor: 21,
        fxRate: '84.2500',
        netSettlementMinor: 156789,
        settlementCurrency: 'INR',
      }),
    );
    expect(fxReconciled).toMatchObject({
      outcome: 'APPLIED',
      toStatus: 'RECONCILED_OR_DISCREPANT',
      affectsCustomerAccess: false,
      reconciliationDiffMinor: 0,
    });
  });

  it('handles duplicate and delayed payout events idempotently', () => {
    const completed = makeSettlement({
      status: 'SETTLEMENT_COMPLETED',
      providerPayoutRef: 'UTR123456789',
    });
    expect(applySettlementEvent(completed, makeEvidence({ event: 'PAYOUT_CREDITED' }))).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'SETTLEMENT_COMPLETED',
      outcomeReason: 'ALREADY_APPLIED',
      affectsCustomerAccess: false,
    });

    expect(applySettlementEvent(completed, makeEvidence({ event: 'PAYOUT_HELD' }))).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'SETTLEMENT_COMPLETED',
      outcomeReason: 'ALREADY_APPLIED',
      affectsCustomerAccess: false,
    });
  });

  it('rejects invalid monetary values, invalid FX rates, and mismatches', () => {
    const settlement = makeSettlement();

    expect(applySettlementEvent(settlement, makeEvidence({ grossAmountMinor: -10 }))).toMatchObject(
      { outcome: 'REJECTED', reason: 'INVALID_EVIDENCE', affectsCustomerAccess: false },
    );

    expect(applySettlementEvent(settlement, makeEvidence({ providerFeeMinor: 1.5 }))).toMatchObject(
      { outcome: 'REJECTED', reason: 'INVALID_EVIDENCE', affectsCustomerAccess: false },
    );

    expect(
      applySettlementEvent(settlement, makeEvidence({ fxRate: 'not-a-decimal' })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_FX_RATE',
      affectsCustomerAccess: false,
    });

    expect(
      applySettlementEvent(settlement, makeEvidence({ grossCurrency: 'usd' as never })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_CURRENCY',
      affectsCustomerAccess: false,
    });

    expect(
      applySettlementEvent(settlement, makeEvidence({ settlementCurrency: 'USD' })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
      affectsCustomerAccess: false,
    });

    expect(
      applySettlementEvent(settlement, makeEvidence({ grossAmountMinor: 169000 })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'AMOUNT_MISMATCH',
      affectsCustomerAccess: false,
    });

    expect(
      applySettlementEvent(settlement, makeEvidence({ providerKey: 'razorpay_upi_autopay' })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'PROVIDER_MISMATCH',
      affectsCustomerAccess: false,
    });
  });

  it('enforces supported payment currencies, positive fxRate, and exact cross-currency reconciliation arithmetic', () => {
    // Rejects arbitrary unsupported 3-letter uppercase currencies
    const base = makeSettlement({
      status: 'SETTLEMENT_COMPLETED',
      providerPayoutRef: 'UTR123456789',
    });
    expect(
      applySettlementEvent(
        base,
        makeEvidence({
          event: 'RECONCILIATION_COMPLETED',
          grossCurrency: 'XXX' as unknown as SettlementSnapshot['grossCurrency'],
        }),
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_CURRENCY' });

    // Rejects zero fxRate
    expect(
      applySettlementEvent(
        base,
        makeEvidence({ event: 'RECONCILIATION_COMPLETED', fxRate: '0.00' }),
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_FX_RATE' });

    // Rejects non-unity fxRate on same-currency settlement
    expect(
      applySettlementEvent(
        base,
        makeEvidence({ event: 'RECONCILIATION_COMPLETED', fxRate: '1.25' }),
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_FX_RATE' });

    // Rejects cross-currency settlement without fxRate
    const usdToInrNoRate = makeSettlement({
      providerKey: 'paypal_subscriptions',
      grossAmountMinor: 2000,
      grossCurrency: 'USD',
      providerFeeMinor: 118,
      taxOrDeductionMinor: 21,
      fxRate: null,
      netSettlementMinor: 156789,
      settlementCurrency: 'INR',
      status: 'SETTLEMENT_COMPLETED',
    });
    expect(
      applySettlementEvent(
        usdToInrNoRate,
        makeEvidence({
          event: 'RECONCILIATION_COMPLETED',
          providerKey: 'paypal_subscriptions',
          grossAmountMinor: 2000,
          grossCurrency: 'USD',
          providerFeeMinor: 118,
          taxOrDeductionMinor: 21,
          fxRate: null,
          netSettlementMinor: 156789,
          settlementCurrency: 'INR',
        }),
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_FX_RATE' });

    // Computes cross-currency discrepancy accurately when netSettlementMinor differs from FX-converted expected net
    const usdToInr = makeSettlement({
      providerKey: 'paypal_subscriptions',
      grossAmountMinor: 2000,
      grossCurrency: 'USD',
      providerFeeMinor: 118,
      taxOrDeductionMinor: 21,
      fxRate: '84.2500',
      netSettlementMinor: 156689,
      settlementCurrency: 'INR',
      status: 'SETTLEMENT_COMPLETED',
    });
    expect(
      applySettlementEvent(
        usdToInr,
        makeEvidence({
          event: 'RECONCILIATION_COMPLETED',
          providerKey: 'paypal_subscriptions',
          grossAmountMinor: 2000,
          grossCurrency: 'USD',
          providerFeeMinor: 118,
          taxOrDeductionMinor: 21,
          fxRate: '84.2500',
          netSettlementMinor: 156689,
          settlementCurrency: 'INR',
        }),
      ),
    ).toMatchObject({
      outcome: 'APPLIED',
      toStatus: 'RECONCILED_OR_DISCREPANT',
      reconciliationDiffMinor: 100,
      affectsCustomerAccess: false,
    });

    // Handles different minor-unit exponents accurately (JPY exponent 0 -> INR exponent 2)
    const jpyToInr = makeSettlement({
      providerKey: 'paypal_subscriptions',
      grossAmountMinor: 1000,
      grossCurrency: 'JPY',
      providerFeeMinor: 0,
      taxOrDeductionMinor: 0,
      fxRate: '0.55',
      netSettlementMinor: 55000,
      settlementCurrency: 'INR',
      status: 'SETTLEMENT_COMPLETED',
    });
    expect(
      applySettlementEvent(
        jpyToInr,
        makeEvidence({
          event: 'RECONCILIATION_COMPLETED',
          providerKey: 'paypal_subscriptions',
          grossAmountMinor: 1000,
          grossCurrency: 'JPY',
          providerFeeMinor: 0,
          taxOrDeductionMinor: 0,
          fxRate: '0.55',
          netSettlementMinor: 55000,
          settlementCurrency: 'INR',
        }),
      ),
    ).toMatchObject({
      outcome: 'APPLIED',
      toStatus: 'RECONCILED_OR_DISCREPANT',
      reconciliationDiffMinor: 0,
      affectsCustomerAccess: false,
    });
  });
});
