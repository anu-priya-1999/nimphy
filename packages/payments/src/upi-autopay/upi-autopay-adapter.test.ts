import { parsePlanId, parseSubscriptionId, parseUserId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderRejectedError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
} from '../errors/payment-error';
import { FakePayPalSubscriptionsAdapter } from '../subscriptions/fake-paypal-subscriptions-adapter';
import { FakeUpiAutoPayAdapter } from '../subscriptions/fake-upi-autopay-adapter';
import {
  validateMandatePauseRequest,
  validateMandateResumeRequest,
  validateRecurringDebitRequest,
} from '../subscriptions/provider-port';

const SUB_ID = parseSubscriptionId('00000000-0000-4000-8000-000000000101');
const USER_ID = parseUserId('00000000-0000-4000-8000-000000000102');
const PLAN_ID = parsePlanId('00000000-0000-4000-8000-000000000103');

function createBaseSessionRequest(amountMinor = 171_000, idempotencyKey = 'idem_create_1') {
  return {
    subscriptionId: SUB_ID,
    userId: USER_ID,
    planId: PLAN_ID,
    planTier: 'creator' as const,
    billingInterval: 'monthly' as const,
    currency: 'INR' as const,
    amountMinor,
    returnUrl: 'https://nimphy.example.com/checkout/return',
    cancelUrl: 'https://nimphy.example.com/checkout/cancel',
    idempotencyKey,
  };
}

describe('FakeUpiAutoPayAdapter STEP-030 mandate & recurring debit contracts', () => {
  it('separates mandate registration, authorization, and recurring debit collection', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest());

    expect(created.providerStatus).toBe('AUTHORIZATION_PENDING');
    expect(adapter.getMandateState(created.providerSubscriptionRef)).toBe('PENDING_AUTHORIZATION');
    expect(adapter.getSimulatedPayments(created.providerSubscriptionRef)).toHaveLength(0);

    // Cannot debit before mandate is authorized
    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: created.providerSubscriptionRef,
        billingCycleNumber: 1,
        amountMinor: 171_000,
        currency: 'INR',
        idempotencyKey: 'debit_before_auth',
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);

    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );
    expect(adapter.getMandateState(created.providerSubscriptionRef)).toBe('ACTIVE');

    const debit = await adapter.initiateRecurringDebit({
      providerSubscriptionRef: created.providerSubscriptionRef,
      billingCycleNumber: 1,
      amountMinor: 171_000,
      currency: 'INR',
      idempotencyKey: 'debit_cycle_1',
    });
    expect(debit.status).toBe('SUCCESSFUL');
    expect(debit.providerPaymentRef).toMatch(/^upi_pay_/);
  });

  it('supports idempotent mandate pause and resume and rejects conflicting keys', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest());
    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );

    const pause1 = await adapter.pauseMandate({
      providerSubscriptionRef: created.providerSubscriptionRef,
      idempotencyKey: 'pause_1',
      reason: 'customer_requested',
    });
    const pause2 = await adapter.pauseMandate({
      providerSubscriptionRef: created.providerSubscriptionRef,
      idempotencyKey: 'pause_1',
      reason: 'customer_requested',
    });
    expect(pause1.mandateState).toBe('PAUSED');
    expect(pause2).toEqual(pause1);

    await expect(
      adapter.pauseMandate({
        providerSubscriptionRef: created.providerSubscriptionRef,
        idempotencyKey: 'pause_1',
        reason: 'different_reason',
      }),
    ).rejects.toThrow(PaymentIdempotencyConflictError);

    // Recurring debit is rejected while mandate is paused
    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: created.providerSubscriptionRef,
        billingCycleNumber: 2,
        amountMinor: 171_000,
        currency: 'INR',
        idempotencyKey: 'debit_while_paused',
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);

    const resume1 = await adapter.resumeMandate({
      providerSubscriptionRef: created.providerSubscriptionRef,
      idempotencyKey: 'resume_1',
    });
    const resume2 = await adapter.resumeMandate({
      providerSubscriptionRef: created.providerSubscriptionRef,
      idempotencyKey: 'resume_1',
    });
    expect(resume1.mandateState).toBe('ACTIVE');
    expect(resume2).toEqual(resume1);
  });

  it('never reactivates a revoked or expired mandate via delayed payment callbacks or resume', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest());
    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );
    adapter.revokeMandateFromUpiAppForTest(created.providerSubscriptionRef);

    expect(adapter.getMandateState(created.providerSubscriptionRef)).toBe('REVOKED');

    // Delayed success callback simulated on revoked mandate must not reactivate subscription
    adapter.simulateRecurringDebitForTest(created.providerSubscriptionRef, 'success');
    const status = await adapter.getSubscriptionStatus(created.providerSubscriptionRef);
    expect(status.providerStatus).toBe('SUSPENDED_OR_REVOKED');

    await expect(
      adapter.resumeMandate({
        providerSubscriptionRef: created.providerSubscriptionRef,
        idempotencyKey: 'resume_revoked',
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);

    const created2 = await adapter.createSubscriptionSession(
      createBaseSessionRequest(171_000, 'idem_create_2'),
    );
    adapter.expireMandateForTest(created2.providerSubscriptionRef);
    expect(adapter.getMandateState(created2.providerSubscriptionRef)).toBe('EXPIRED');
    adapter.simulateRecurringDebitForTest(created2.providerSubscriptionRef, 'success');
    expect(
      (await adapter.getSubscriptionStatus(created2.providerSubscriptionRef)).providerStatus,
    ).toBe('EXPIRED');
  });

  it('enforces recurring debit idempotency, mandate ceiling, and RBI ₹15,000 AFA threshold', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest(1_900_000));
    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2027-05-01T00:00:00Z',
    );

    // Over mandate ceiling
    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: created.providerSubscriptionRef,
        billingCycleNumber: 1,
        amountMinor: 1_900_001,
        currency: 'INR',
        idempotencyKey: 'debit_over_limit',
        afaVerified: true,
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);

    // Over ₹15,000 without AFA
    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: created.providerSubscriptionRef,
        billingCycleNumber: 1,
        amountMinor: 1_900_000,
        currency: 'INR',
        idempotencyKey: 'debit_no_afa',
        afaVerified: false,
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);

    // Over ₹15,000 with verified AFA succeeds and replays idempotently
    const d1 = await adapter.initiateRecurringDebit({
      providerSubscriptionRef: created.providerSubscriptionRef,
      billingCycleNumber: 1,
      amountMinor: 1_900_000,
      currency: 'INR',
      idempotencyKey: 'debit_with_afa',
      afaVerified: true,
    });
    const d2 = await adapter.initiateRecurringDebit({
      providerSubscriptionRef: created.providerSubscriptionRef,
      billingCycleNumber: 1,
      amountMinor: 1_900_000,
      currency: 'INR',
      idempotencyKey: 'debit_with_afa',
      afaVerified: true,
    });
    expect(d1.status).toBe('SUCCESSFUL');
    expect(d2).toEqual(d1);

    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: created.providerSubscriptionRef,
        billingCycleNumber: 2,
        amountMinor: 1_900_000,
        currency: 'INR',
        idempotencyKey: 'debit_with_afa',
        afaVerified: true,
      }),
    ).rejects.toThrow(PaymentIdempotencyConflictError);
  });

  it('handles recurring debit failure and simulated provider unavailability', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest());
    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );

    adapter.setNextDebitOutcome('failure', 'INSUFFICIENT_FUNDS');
    const failed = await adapter.initiateRecurringDebit({
      providerSubscriptionRef: created.providerSubscriptionRef,
      billingCycleNumber: 1,
      amountMinor: 171_000,
      currency: 'INR',
      idempotencyKey: 'debit_fail_1',
    });
    expect(failed.status).toBe('FAILED');
    expect(failed.failureCode).toBe('INSUFFICIENT_FUNDS');
    expect(
      (await adapter.getSubscriptionStatus(created.providerSubscriptionRef)).providerStatus,
    ).toBe('PAST_DUE');

    adapter.setFailureMode('unavailable');
    await expect(
      adapter.pauseMandate({
        providerSubscriptionRef: created.providerSubscriptionRef,
        idempotencyKey: 'pause_unavail',
      }),
    ).rejects.toThrow(PaymentProviderUnavailableError);
  });

  it('records delayed settlement outcomes and duplicate payment events without altering mandate state', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    const created = await adapter.createSubscriptionSession(createBaseSessionRequest());
    adapter.authorizeMandateForTest(
      created.providerSubscriptionRef,
      '2026-05-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );

    const debit = await adapter.initiateRecurringDebit({
      providerSubscriptionRef: created.providerSubscriptionRef,
      billingCycleNumber: 1,
      amountMinor: 171_000,
      currency: 'INR',
      idempotencyKey: 'debit_delayed_1',
    });

    const delayed = adapter.simulateSettlementForTest(debit.providerPaymentRef, 171_000, 'delayed');
    expect(delayed.event).toBe('PAYOUT_HELD');
    expect(delayed.netSettlementMinor).toBe(0);

    // Duplicate payment event delivery recorded deterministically
    const dupEvent = adapter.simulateRecurringDebitForTest(
      created.providerSubscriptionRef,
      'success',
    );
    expect(dupEvent.event).toBe('PAYMENT_SUCCEEDED');
    expect(adapter.getSimulatedPayments(created.providerSubscriptionRef)).toHaveLength(2);
    expect(adapter.getMandateState(created.providerSubscriptionRef)).toBe('ACTIVE');
  });

  it('validates port boundaries and rejects unsupported mandate pause/currency on non-UPI providers', () => {
    const paypal = new FakePayPalSubscriptionsAdapter();
    expect(() =>
      validateMandatePauseRequest(
        { providerSubscriptionRef: 'sub_1', idempotencyKey: 'k1' },
        paypal,
      ),
    ).toThrow(PaymentUnsupportedCapabilityError);

    expect(() =>
      validateMandateResumeRequest(
        { providerSubscriptionRef: 'sub_1', idempotencyKey: 'k2' },
        paypal,
      ),
    ).toThrow(PaymentUnsupportedCapabilityError);

    expect(() =>
      validateRecurringDebitRequest(
        {
          providerSubscriptionRef: 'sub_1',
          billingCycleNumber: 0,
          amountMinor: 100,
          currency: 'INR',
          idempotencyKey: 'k3',
        },
        paypal,
      ),
    ).toThrow(PaymentConfigError);

    expect(() =>
      validateRecurringDebitRequest(
        {
          providerSubscriptionRef: 'sub_1',
          billingCycleNumber: 1,
          amountMinor: 100,
          currency: 'INR',
          idempotencyKey: 'k4',
        },
        paypal,
      ),
    ).toThrow(PaymentUnsupportedCapabilityError);
  });
});
