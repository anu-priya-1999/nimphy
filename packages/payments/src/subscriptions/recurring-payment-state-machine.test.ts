import { parseRecurringPaymentId, parseSubscriptionId, parseUserId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  applyRecurringPaymentEvent,
  evaluateRecurringPaymentTransition,
  isTerminalRecurringPaymentStatus,
  RECURRING_PAYMENT_STATUSES,
  TERMINAL_RECURRING_PAYMENT_STATUSES,
  type RecurringPaymentEventEvidence,
  type RecurringPaymentSnapshot,
  type RecurringPaymentStatus,
  type RecurringPaymentTransitionEvent,
} from './index';

const ALL_EVENTS: readonly RecurringPaymentTransitionEvent[] = [
  'SUBMITTED_TO_PSP',
  'PAYMENT_SUCCEEDED',
  'DEBIT_FAILED',
  'REFUND_VERIFIED',
  'REVERSAL_VERIFIED',
];

function makePayment(overrides: Partial<RecurringPaymentSnapshot> = {}): RecurringPaymentSnapshot {
  return {
    id: parseRecurringPaymentId('11111111-1111-4111-8111-111111111111'),
    subscriptionId: parseSubscriptionId('22222222-2222-4222-8222-222222222222'),
    userId: parseUserId('33333333-3333-4333-8333-333333333333'),
    billingCycleNumber: 1,
    attemptNumber: 1,
    amountMinor: 168500,
    currency: 'INR',
    status: 'INITIATED',
    providerKey: 'cashfree_upi_autopay',
    providerPaymentRef: null,
    ...overrides,
  };
}

function makeEvidence(
  overrides: Partial<RecurringPaymentEventEvidence> = {},
): RecurringPaymentEventEvidence {
  return {
    event: 'SUBMITTED_TO_PSP',
    providerKey: 'cashfree_upi_autopay',
    providerPaymentRef: 'cf_pay_001',
    amountMinor: 168500,
    currency: 'INR',
    ...overrides,
  };
}

describe('Recurring Payment State Machine (STEP-028)', () => {
  it('permits every valid transition in doc 08 §15.3 and rejects all invalid transitions', () => {
    const expectedValid: Record<string, RecurringPaymentStatus> = {
      'INITIATED:SUBMITTED_TO_PSP': 'PENDING',
      'INITIATED:DEBIT_FAILED': 'FAILED',
      'PENDING:PAYMENT_SUCCEEDED': 'SUCCESSFUL',
      'PENDING:DEBIT_FAILED': 'FAILED',
      'SUCCESSFUL:REFUND_VERIFIED': 'REFUNDED',
      'SUCCESSFUL:REVERSAL_VERIFIED': 'REVERSED',
    };

    for (const status of RECURRING_PAYMENT_STATUSES) {
      for (const event of ALL_EVENTS) {
        const key = `${status}:${event}`;
        const result = evaluateRecurringPaymentTransition(status, event);
        if (expectedValid[key]) {
          expect(result).toEqual({
            allowed: true,
            nextStatus: expectedValid[key],
            isTerminal: TERMINAL_RECURRING_PAYMENT_STATUSES.includes(
              expectedValid[key] as (typeof TERMINAL_RECURRING_PAYMENT_STATUSES)[number],
            ),
            eligibleForSettlement: expectedValid[key] === 'SUCCESSFUL',
          });
        } else {
          expect(result.allowed).toBe(false);
        }
      }
    }
  });

  it('identifies terminal statuses accurately and rejects unknown runtime statuses', () => {
    expect(isTerminalRecurringPaymentStatus('INITIATED')).toBe(false);
    expect(isTerminalRecurringPaymentStatus('PENDING')).toBe(false);
    expect(isTerminalRecurringPaymentStatus('SUCCESSFUL')).toBe(false);
    expect(isTerminalRecurringPaymentStatus('FAILED')).toBe(true);
    expect(isTerminalRecurringPaymentStatus('REFUNDED')).toBe(true);
    expect(isTerminalRecurringPaymentStatus('REVERSED')).toBe(true);

    const unknownResult = evaluateRecurringPaymentTransition(
      'UNKNOWN_STATUS' as RecurringPaymentStatus,
      'PAYMENT_SUCCEEDED',
    );
    expect(unknownResult).toEqual({
      allowed: false,
      reason: 'Unsupported recurring payment status "UNKNOWN_STATUS"',
    });
  });

  it('applies valid transitions deterministically and sets failureCode only on FAILED', () => {
    const initiated = makePayment({ status: 'INITIATED' });
    const toPending = applyRecurringPaymentEvent(
      initiated,
      makeEvidence({ event: 'SUBMITTED_TO_PSP' }),
    );
    expect(toPending).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'INITIATED',
      toStatus: 'PENDING',
      isTerminal: false,
      eligibleForSettlement: false,
      providerKey: 'cashfree_upi_autopay',
      providerPaymentRef: 'cf_pay_001',
      failureCode: null,
    });

    const pending = makePayment({ status: 'PENDING', providerPaymentRef: 'cf_pay_001' });
    const toSuccessful = applyRecurringPaymentEvent(
      pending,
      makeEvidence({ event: 'PAYMENT_SUCCEEDED' }),
    );
    expect(toSuccessful).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'PENDING',
      toStatus: 'SUCCESSFUL',
      isTerminal: false,
      eligibleForSettlement: true,
      providerKey: 'cashfree_upi_autopay',
      providerPaymentRef: 'cf_pay_001',
      failureCode: null,
    });

    const toFailed = applyRecurringPaymentEvent(
      pending,
      makeEvidence({ event: 'DEBIT_FAILED', failureCode: 'INSUFFICIENT_FUNDS' }),
    );
    expect(toFailed).toEqual({
      outcome: 'APPLIED',
      fromStatus: 'PENDING',
      toStatus: 'FAILED',
      isTerminal: true,
      eligibleForSettlement: false,
      providerKey: 'cashfree_upi_autopay',
      providerPaymentRef: 'cf_pay_001',
      failureCode: 'INSUFFICIENT_FUNDS',
    });
  });

  it('handles duplicate and delayed events idempotently without mutating terminal states', () => {
    const successful = makePayment({ status: 'SUCCESSFUL', providerPaymentRef: 'cf_pay_001' });
    expect(
      applyRecurringPaymentEvent(successful, makeEvidence({ event: 'PAYMENT_SUCCEEDED' })),
    ).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'SUCCESSFUL',
      outcomeReason: 'ALREADY_APPLIED',
    });

    // Delayed SUBMITTED_TO_PSP arriving after SUCCESSFUL
    expect(
      applyRecurringPaymentEvent(successful, makeEvidence({ event: 'SUBMITTED_TO_PSP' })),
    ).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'SUCCESSFUL',
      outcomeReason: 'ALREADY_APPLIED',
    });

    // Delayed PAYMENT_SUCCEEDED arriving after REFUNDED
    const refunded = makePayment({ status: 'REFUNDED', providerPaymentRef: 'cf_pay_001' });
    expect(
      applyRecurringPaymentEvent(refunded, makeEvidence({ event: 'PAYMENT_SUCCEEDED' })),
    ).toEqual({
      outcome: 'ALREADY_APPLIED',
      currentStatus: 'REFUNDED',
      outcomeReason: 'ALREADY_APPLIED',
    });

    // Contradictory event on terminal REFUNDED (e.g. REVERSAL_VERIFIED) is rejected
    expect(
      applyRecurringPaymentEvent(refunded, makeEvidence({ event: 'REVERSAL_VERIFIED' })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_TRANSITION',
    });
  });

  it('rejects invalid inputs, currency/amount mismatches, and provider/payment-ref mismatches', () => {
    const payment = makePayment({ status: 'PENDING', providerPaymentRef: 'cf_pay_001' });

    expect(applyRecurringPaymentEvent(payment, makeEvidence({ amountMinor: 0 }))).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_EVIDENCE',
    });

    expect(applyRecurringPaymentEvent(payment, makeEvidence({ amountMinor: 12.5 }))).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_EVIDENCE',
    });

    expect(applyRecurringPaymentEvent(payment, makeEvidence({ providerKey: '  ' }))).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_EVIDENCE',
    });

    expect(
      applyRecurringPaymentEvent(payment, makeEvidence({ currency: 'inr' as never })),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_CURRENCY',
    });

    expect(
      applyRecurringPaymentEvent(payment, makeEvidence({ providerKey: 'razorpay_upi_autopay' })),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'PROVIDER_MISMATCH' });

    expect(
      applyRecurringPaymentEvent(payment, makeEvidence({ providerPaymentRef: 'cf_pay_999' })),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'PAYMENT_REF_MISMATCH' });

    expect(
      applyRecurringPaymentEvent(payment, makeEvidence({ amountMinor: 169000 })),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'AMOUNT_MISMATCH' });

    expect(applyRecurringPaymentEvent(payment, makeEvidence({ currency: 'USD' }))).toMatchObject({
      outcome: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
    });
  });

  it('accepts INR and supported international currencies while rejecting arbitrary 3-letter codes', () => {
    for (const currency of ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'] as const) {
      const p = makePayment({ status: 'PENDING', providerPaymentRef: 'cf_pay_001', currency });
      const res = applyRecurringPaymentEvent(
        p,
        makeEvidence({ event: 'PAYMENT_SUCCEEDED', currency }),
      );
      expect(res).toMatchObject({ outcome: 'APPLIED', toStatus: 'SUCCESSFUL' });
    }

    const pValid = makePayment({
      status: 'PENDING',
      providerPaymentRef: 'cf_pay_001',
      currency: 'INR',
    });
    expect(
      applyRecurringPaymentEvent(
        pValid,
        makeEvidence({ currency: 'XXX' as unknown as RecurringPaymentSnapshot['currency'] }),
      ),
    ).toMatchObject({ outcome: 'REJECTED', reason: 'INVALID_CURRENCY' });

    const pInvalid = makePayment({
      status: 'PENDING',
      providerPaymentRef: 'cf_pay_001',
      currency: 'ZZZ' as unknown as RecurringPaymentSnapshot['currency'],
    });
    expect(applyRecurringPaymentEvent(pInvalid, makeEvidence({ currency: 'INR' }))).toMatchObject({
      outcome: 'REJECTED',
      reason: 'INVALID_CURRENCY',
    });
  });
});
