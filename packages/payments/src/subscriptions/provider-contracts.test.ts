import { parsePlanId, parseSubscriptionId, parseUserId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
  isRetryablePaymentError,
} from '../errors/payment-error';
import {
  FakePayPalSubscriptionsAdapter,
  FakeUpiAutoPayAdapter,
  validateCancelSubscriptionRequest,
  validateCreateSubscriptionSessionRequest,
  type CreateSubscriptionSessionRequest,
  type SubscriptionProviderPort,
} from './index';

const SUB_ID = parseSubscriptionId('33333333-3333-4333-8333-333333333333');
const USER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const OTHER_USER_ID = parseUserId('44444444-4444-4444-8444-444444444444');
const PLAN_ID = parsePlanId('22222222-2222-4222-8222-222222222222');
const OTHER_PLAN_ID = parsePlanId('55555555-5555-4555-8555-555555555555');

function makeSessionRequest(
  overrides?: Partial<CreateSubscriptionSessionRequest>,
): CreateSubscriptionSessionRequest {
  return {
    subscriptionId: SUB_ID,
    userId: USER_ID,
    planId: PLAN_ID,
    planTier: 'creator',
    billingInterval: 'monthly',
    currency: 'INR',
    amountMinor: 169900,
    returnUrl: 'https://nimphy.app/billing/return',
    cancelUrl: 'https://nimphy.app/billing/cancel',
    idempotencyKey: 'idem-key-001',
    correlationId: 'corr-001',
    ...overrides,
  };
}

describe('SubscriptionProviderPort contract validation', () => {
  it('rejects invalid amounts, URLs, idempotency keys, and correlation IDs', () => {
    expect(() =>
      validateCreateSubscriptionSessionRequest(makeSessionRequest({ amountMinor: 0 })),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateCreateSubscriptionSessionRequest(makeSessionRequest({ amountMinor: 12.5 })),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateCreateSubscriptionSessionRequest(
        makeSessionRequest({ returnUrl: 'javascript:alert(1)' }),
      ),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateCreateSubscriptionSessionRequest(makeSessionRequest({ idempotencyKey: '  ' })),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateCreateSubscriptionSessionRequest(makeSessionRequest({ correlationId: 'bad corr!' })),
    ).toThrow(PaymentConfigError);
    expect(() =>
      validateCancelSubscriptionRequest({
        providerSubscriptionRef: '   ',
        cancelAtPeriodEnd: true,
        idempotencyKey: 'idem-1',
      }),
    ).toThrow(PaymentConfigError);
  });

  it('checks provider capabilities for currency and billing interval', () => {
    const upi: SubscriptionProviderPort = new FakeUpiAutoPayAdapter({
      supportedBillingIntervals: ['monthly'],
    });

    expect(() =>
      validateCreateSubscriptionSessionRequest(makeSessionRequest({ currency: 'USD' }), upi),
    ).toThrow(PaymentUnsupportedCapabilityError);

    expect(() =>
      validateCreateSubscriptionSessionRequest(
        makeSessionRequest({ billingInterval: 'annual' }),
        upi,
      ),
    ).toThrow(PaymentUnsupportedCapabilityError);
  });

  it('restricts HTTP redirect URLs to local development and requires HTTPS in production', () => {
    expect(() =>
      validateCreateSubscriptionSessionRequest(
        makeSessionRequest({
          returnUrl: 'http://localhost:3000/billing/return',
          cancelUrl: 'http://127.0.0.1:3000/billing/cancel',
        }),
      ),
    ).not.toThrow();

    expect(() =>
      validateCreateSubscriptionSessionRequest(
        makeSessionRequest({ returnUrl: 'http://nimphy.app/billing/return' }),
      ),
    ).toThrow(PaymentConfigError);

    const originalNodeEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    try {
      expect(() =>
        validateCreateSubscriptionSessionRequest(
          makeSessionRequest({ returnUrl: 'http://localhost:3000/billing/return' }),
        ),
      ).toThrow(PaymentConfigError);

      expect(() =>
        validateCreateSubscriptionSessionRequest(
          makeSessionRequest({
            returnUrl: 'https://nimphy.app/billing/return',
            cancelUrl: 'https://nimphy.app/billing/cancel',
          }),
        ),
      ).not.toThrow();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    }
  });
});

describe('FakeUpiAutoPayAdapter', () => {
  it('supports INR sessions, idempotent replay, conflict detection, and mandate lifecycle', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    expect(adapter.capabilities.supportsPreDebitNotification).toBe(true);
    expect(adapter.supportedCurrencies).toEqual(['INR']);

    const req = makeSessionRequest({ currency: 'INR', amountMinor: 169900 });
    const first = await adapter.createSubscriptionSession(req);
    const replay = await adapter.createSubscriptionSession(req);

    expect(replay).toEqual(first);
    expect(first.providerStatus).toBe('AUTHORIZATION_PENDING');

    await expect(
      adapter.createSubscriptionSession(makeSessionRequest({ amountMinor: 200000 })),
    ).rejects.toThrow(PaymentIdempotencyConflictError);

    adapter.authorizeMandateForTest(
      first.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    const active = await adapter.getSubscriptionStatus(first.providerSubscriptionRef);
    expect(active.providerStatus).toBe('ACTIVE');

    const pdn = adapter.simulatePreDebitNotificationForTest(
      first.providerSubscriptionRef,
      '2027-01-01T00:00:00.000Z',
      '2026-12-30T23:00:00.000Z',
    );
    expect(pdn.amountMinor).toBe(169900);
    expect(pdn.meetsMinimum24hInterval).toBe(true);
    expect(adapter.getPreDebitNotifications()).toHaveLength(1);

    const failedDebit = adapter.simulateRecurringDebitForTest(
      first.providerSubscriptionRef,
      'failure',
      'INSUFFICIENT_FUNDS',
    );
    expect(failedDebit.event).toBe('DEBIT_FAILED');
    expect(
      (await adapter.getSubscriptionStatus(first.providerSubscriptionRef)).providerStatus,
    ).toBe('PAST_DUE');

    const okDebit = adapter.simulateRecurringDebitForTest(first.providerSubscriptionRef, 'success');
    expect(okDebit.event).toBe('PAYMENT_SUCCEEDED');

    const held = adapter.simulateSettlementForTest(okDebit.providerPaymentRef, 169900, 'delayed');
    expect(held.event).toBe('PAYOUT_HELD');
    const settled = adapter.simulateSettlementForTest(
      okDebit.providerPaymentRef,
      169900,
      'completed',
      3500,
      630,
    );
    expect(settled.event).toBe('PAYOUT_CREDITED');
    expect(settled.netSettlementMinor).toBe(169900 - 3500 - 630);

    adapter.revokeMandateFromUpiAppForTest(first.providerSubscriptionRef);
    expect(
      (await adapter.getSubscriptionStatus(first.providerSubscriptionRef)).providerStatus,
    ).toBe('SUSPENDED_OR_REVOKED');
  });

  it('rejects USD and simulates configurable failure modes', async () => {
    const adapter = new FakeUpiAutoPayAdapter();
    await expect(
      adapter.createSubscriptionSession(makeSessionRequest({ currency: 'USD' })),
    ).rejects.toThrow(PaymentUnsupportedCapabilityError);

    adapter.setFailureMode('unavailable');
    await expect(adapter.createSubscriptionSession(makeSessionRequest())).rejects.toSatisfy(
      (err) => err instanceof PaymentProviderUnavailableError && isRetryablePaymentError(err),
    );

    adapter.setFailureMode('auth');
    await expect(adapter.createSubscriptionSession(makeSessionRequest())).rejects.toThrow(
      PaymentProviderAuthError,
    );

    adapter.setFailureMode('rejected');
    await expect(adapter.createSubscriptionSession(makeSessionRequest())).rejects.toThrow(
      PaymentProviderRejectedError,
    );

    adapter.setFailureMode('response_invalid');
    await expect(adapter.createSubscriptionSession(makeSessionRequest())).rejects.toThrow(
      PaymentProviderResponseInvalidError,
    );
  });
});

describe('FakePayPalSubscriptionsAdapter', () => {
  it('rejects INR fail-closed and supports USD lifecycle, renewal failure, and FX settlement lag', async () => {
    const adapter = new FakePayPalSubscriptionsAdapter();
    expect(adapter.capabilities.supportsPreDebitNotification).toBe(false);

    await expect(
      adapter.createSubscriptionSession(makeSessionRequest({ currency: 'INR' })),
    ).rejects.toThrow(PaymentUnsupportedCapabilityError);

    const req = makeSessionRequest({ currency: 'USD', amountMinor: 2000 });
    const created = await adapter.createSubscriptionSession(req);
    const replay = await adapter.createSubscriptionSession(req);
    expect(replay).toEqual(created);

    await expect(
      adapter.createSubscriptionSession(makeSessionRequest({ currency: 'USD', amountMinor: 4000 })),
    ).rejects.toThrow(PaymentIdempotencyConflictError);

    adapter.activateSubscriptionForTest(
      created.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    const sale = adapter.simulateRenewalSaleForTest(created.providerSubscriptionRef, 'success');
    expect(sale.currency).toBe('USD');

    const held = adapter.simulateSettlementForTest(sale.providerPaymentRef, 2000, 'USD', 'delayed');
    expect(held.event).toBe('PAYOUT_HELD');
    const settled = adapter.simulateSettlementForTest(
      sale.providerPaymentRef,
      2000,
      'USD',
      'completed',
      { providerFeeMinor: 120, fxRate: '84.2500', netSettlementInrMinor: 158390 },
    );
    expect(settled.settlementCurrency).toBe('INR');
    expect(settled.netSettlementMinor).toBe(158390);

    const cancelled = await adapter.cancelSubscription({
      providerSubscriptionRef: created.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'cancel-1',
    });
    expect(cancelled.providerStatus).toBe('CANCELLED_AT_PERIOD_END');

    adapter.suspendOrRevokeSubscriptionForTest(created.providerSubscriptionRef);
    expect(
      (await adapter.getSubscriptionStatus(created.providerSubscriptionRef)).providerStatus,
    ).toBe('SUSPENDED_OR_REVOKED');
  });

  it('does not advertise unimplemented mandate-pause or settlement-lookup port capabilities', () => {
    const upi = new FakeUpiAutoPayAdapter();
    const paypal = new FakePayPalSubscriptionsAdapter();

    expect(upi.capabilities.supportsCustomerMandatePause).toBe(true);
    expect(paypal.capabilities.supportsCustomerMandatePause).toBe(false);
    for (const adapter of [upi, paypal]) {
      expect(adapter.capabilities.supportsSettlementLookup).toBe(false);
    }
  });

  it('detects create-session idempotency conflicts on planId, userId, returnUrl, and cancelUrl while allowing correlationId retries', async () => {
    for (const [adapter, currency, amountMinor] of [
      [new FakeUpiAutoPayAdapter(), 'INR', 169900] as const,
      [new FakePayPalSubscriptionsAdapter(), 'USD', 2000] as const,
    ]) {
      const baseReq = makeSessionRequest({ currency, amountMinor });
      const first = await adapter.createSubscriptionSession(baseReq);

      // Retrying with a different correlationId is a safe replay
      const retryWithNewCorr = await adapter.createSubscriptionSession(
        makeSessionRequest({ currency, amountMinor, correlationId: 'corr-retry-2' }),
      );
      expect(retryWithNewCorr).toEqual(first);

      // Changing material fields with the same idempotencyKey must throw conflict
      await expect(
        adapter.createSubscriptionSession(
          makeSessionRequest({ currency, amountMinor, planId: OTHER_PLAN_ID }),
        ),
      ).rejects.toThrow(PaymentIdempotencyConflictError);

      await expect(
        adapter.createSubscriptionSession(
          makeSessionRequest({ currency, amountMinor, userId: OTHER_USER_ID }),
        ),
      ).rejects.toThrow(PaymentIdempotencyConflictError);

      await expect(
        adapter.createSubscriptionSession(
          makeSessionRequest({
            currency,
            amountMinor,
            returnUrl: 'https://nimphy.app/billing/return-v2',
          }),
        ),
      ).rejects.toThrow(PaymentIdempotencyConflictError);

      await expect(
        adapter.createSubscriptionSession(
          makeSessionRequest({
            currency,
            amountMinor,
            cancelUrl: 'https://nimphy.app/billing/cancel-v2',
          }),
        ),
      ).rejects.toThrow(PaymentIdempotencyConflictError);
    }
  });

  it('enforces deterministic cancellation idempotency replay and conflict on both regional adapters', async () => {
    const upi = new FakeUpiAutoPayAdapter();
    const upiCreated = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900 }),
    );
    upi.authorizeMandateForTest(
      upiCreated.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );

    const upiCancel1 = await upi.cancelSubscription({
      providerSubscriptionRef: upiCreated.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'upi-cancel-1',
    });
    const upiCancelReplay = await upi.cancelSubscription({
      providerSubscriptionRef: upiCreated.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'upi-cancel-1',
      correlationId: 'corr-cancel-retry',
    });
    expect(upiCancelReplay).toEqual(upiCancel1);
    expect(upiCancel1.providerStatus).toBe('CANCELLED_AT_PERIOD_END');

    await expect(
      upi.cancelSubscription({
        providerSubscriptionRef: upiCreated.providerSubscriptionRef,
        cancelAtPeriodEnd: false,
        idempotencyKey: 'upi-cancel-1',
      }),
    ).rejects.toThrow(PaymentIdempotencyConflictError);

    const paypal = new FakePayPalSubscriptionsAdapter();
    const ppCreated = await paypal.createSubscriptionSession(
      makeSessionRequest({ currency: 'USD', amountMinor: 2000 }),
    );
    paypal.activateSubscriptionForTest(
      ppCreated.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );

    const ppCancel1 = await paypal.cancelSubscription({
      providerSubscriptionRef: ppCreated.providerSubscriptionRef,
      cancelAtPeriodEnd: false,
      idempotencyKey: 'pp-cancel-1',
    });
    const ppCancelReplay = await paypal.cancelSubscription({
      providerSubscriptionRef: ppCreated.providerSubscriptionRef,
      cancelAtPeriodEnd: false,
      idempotencyKey: 'pp-cancel-1',
    });
    expect(ppCancelReplay).toEqual(ppCancel1);
    expect(ppCancel1.providerStatus).toBe('CANCELLED_IMMEDIATELY');

    await expect(
      paypal.cancelSubscription({
        providerSubscriptionRef: ppCreated.providerSubscriptionRef,
        cancelAtPeriodEnd: true,
        idempotencyKey: 'pp-cancel-1',
      }),
    ).rejects.toThrow(PaymentIdempotencyConflictError);
  });

  it('does not reactivate cancelled or revoked subscriptions on delayed payment events while still recording evidence', async () => {
    // UPI AutoPay: period-end cancellation, immediate cancellation, and mandate revocation
    const upi = new FakeUpiAutoPayAdapter();
    const upiPeriodEnd = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900, idempotencyKey: 'u-1' }),
    );
    upi.authorizeMandateForTest(
      upiPeriodEnd.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    await upi.cancelSubscription({
      providerSubscriptionRef: upiPeriodEnd.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'uc-1',
    });
    upi.simulateRecurringDebitForTest(upiPeriodEnd.providerSubscriptionRef, 'success');
    upi.simulateRecurringDebitForTest(upiPeriodEnd.providerSubscriptionRef, 'failure');
    expect(
      (await upi.getSubscriptionStatus(upiPeriodEnd.providerSubscriptionRef)).providerStatus,
    ).toBe('CANCELLED_AT_PERIOD_END');
    expect(upi.getSimulatedPayments(upiPeriodEnd.providerSubscriptionRef)).toHaveLength(2);

    const upiRevoked = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900, idempotencyKey: 'u-2' }),
    );
    upi.authorizeMandateForTest(
      upiRevoked.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    upi.revokeMandateFromUpiAppForTest(upiRevoked.providerSubscriptionRef);
    upi.simulateRecurringDebitForTest(upiRevoked.providerSubscriptionRef, 'success');
    upi.simulateRecurringDebitForTest(upiRevoked.providerSubscriptionRef, 'failure');
    expect(
      (await upi.getSubscriptionStatus(upiRevoked.providerSubscriptionRef)).providerStatus,
    ).toBe('SUSPENDED_OR_REVOKED');
    expect(upi.getSimulatedPayments(upiRevoked.providerSubscriptionRef)).toHaveLength(2);

    // PayPal: immediate cancellation and suspension/revocation
    const paypal = new FakePayPalSubscriptionsAdapter();
    const ppImmediate = await paypal.createSubscriptionSession(
      makeSessionRequest({ currency: 'USD', amountMinor: 2000, idempotencyKey: 'p-1' }),
    );
    paypal.activateSubscriptionForTest(
      ppImmediate.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    await paypal.cancelSubscription({
      providerSubscriptionRef: ppImmediate.providerSubscriptionRef,
      cancelAtPeriodEnd: false,
      idempotencyKey: 'pc-1',
    });
    paypal.simulateRenewalSaleForTest(ppImmediate.providerSubscriptionRef, 'success');
    paypal.simulateRenewalSaleForTest(ppImmediate.providerSubscriptionRef, 'failure');
    expect(
      (await paypal.getSubscriptionStatus(ppImmediate.providerSubscriptionRef)).providerStatus,
    ).toBe('CANCELLED_IMMEDIATELY');
    expect(paypal.getSimulatedPayments(ppImmediate.providerSubscriptionRef)).toHaveLength(2);

    const ppRevoked = await paypal.createSubscriptionSession(
      makeSessionRequest({ currency: 'USD', amountMinor: 2000, idempotencyKey: 'p-2' }),
    );
    paypal.activateSubscriptionForTest(
      ppRevoked.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    paypal.suspendOrRevokeSubscriptionForTest(ppRevoked.providerSubscriptionRef);
    paypal.simulateRenewalSaleForTest(ppRevoked.providerSubscriptionRef, 'success');
    paypal.simulateRenewalSaleForTest(ppRevoked.providerSubscriptionRef, 'failure');
    expect(
      (await paypal.getSubscriptionStatus(ppRevoked.providerSubscriptionRef)).providerStatus,
    ).toBe('SUSPENDED_OR_REVOKED');
    expect(paypal.getSimulatedPayments(ppRevoked.providerSubscriptionRef)).toHaveLength(2);

    // UPI immediate cancellation and expiration
    const upiImmediate = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900, idempotencyKey: 'u-3' }),
    );
    upi.authorizeMandateForTest(
      upiImmediate.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    await upi.cancelSubscription({
      providerSubscriptionRef: upiImmediate.providerSubscriptionRef,
      cancelAtPeriodEnd: false,
      idempotencyKey: 'uc-3',
    });
    upi.simulateRecurringDebitForTest(upiImmediate.providerSubscriptionRef, 'success');
    upi.simulateRecurringDebitForTest(upiImmediate.providerSubscriptionRef, 'failure');
    expect(
      (await upi.getSubscriptionStatus(upiImmediate.providerSubscriptionRef)).providerStatus,
    ).toBe('CANCELLED_IMMEDIATELY');

    const upiExpired = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900, idempotencyKey: 'u-4' }),
    );
    upi.authorizeMandateForTest(
      upiExpired.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    upi.expireMandateForTest(upiExpired.providerSubscriptionRef);
    upi.simulateRecurringDebitForTest(upiExpired.providerSubscriptionRef, 'success');
    upi.simulateRecurringDebitForTest(upiExpired.providerSubscriptionRef, 'failure');
    expect(
      (await upi.getSubscriptionStatus(upiExpired.providerSubscriptionRef)).providerStatus,
    ).toBe('EXPIRED');

    // PayPal period-end cancellation and expiration
    const ppPeriodEnd = await paypal.createSubscriptionSession(
      makeSessionRequest({ currency: 'USD', amountMinor: 2000, idempotencyKey: 'p-3' }),
    );
    paypal.activateSubscriptionForTest(
      ppPeriodEnd.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    await paypal.cancelSubscription({
      providerSubscriptionRef: ppPeriodEnd.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'pc-3',
    });
    paypal.simulateRenewalSaleForTest(ppPeriodEnd.providerSubscriptionRef, 'success');
    paypal.simulateRenewalSaleForTest(ppPeriodEnd.providerSubscriptionRef, 'failure');
    expect(
      (await paypal.getSubscriptionStatus(ppPeriodEnd.providerSubscriptionRef)).providerStatus,
    ).toBe('CANCELLED_AT_PERIOD_END');

    const ppExpired = await paypal.createSubscriptionSession(
      makeSessionRequest({ currency: 'USD', amountMinor: 2000, idempotencyKey: 'p-4' }),
    );
    paypal.activateSubscriptionForTest(
      ppExpired.providerSubscriptionRef,
      '2026-12-01T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    paypal.expireSubscriptionForTest(ppExpired.providerSubscriptionRef);
    paypal.simulateRenewalSaleForTest(ppExpired.providerSubscriptionRef, 'success');
    paypal.simulateRenewalSaleForTest(ppExpired.providerSubscriptionRef, 'failure');
    expect(
      (await paypal.getSubscriptionStatus(ppExpired.providerSubscriptionRef)).providerStatus,
    ).toBe('EXPIRED');
  });

  it('validates pre-debit notification timestamps and never falsely reports 24h interval compliance', async () => {
    const upi = new FakeUpiAutoPayAdapter();
    const created = await upi.createSubscriptionSession(
      makeSessionRequest({ currency: 'INR', amountMinor: 169900, idempotencyKey: 'pdn-1' }),
    );

    expect(() =>
      upi.simulatePreDebitNotificationForTest(created.providerSubscriptionRef, 'not-a-timestamp'),
    ).toThrow(PaymentConfigError);

    expect(() =>
      upi.simulatePreDebitNotificationForTest(
        created.providerSubscriptionRef,
        '2027-01-01T00:00:00.000Z',
        '2027-01-02T00:00:00.000Z',
      ),
    ).toThrow(PaymentConfigError);

    const withoutNotifiedAt = upi.simulatePreDebitNotificationForTest(
      created.providerSubscriptionRef,
      '2027-01-01T00:00:00.000Z',
    );
    expect(withoutNotifiedAt.notifiedAtIso).toBeNull();
    expect(withoutNotifiedAt.meetsMinimum24hInterval).toBe(false);

    const shortLead = upi.simulatePreDebitNotificationForTest(
      created.providerSubscriptionRef,
      '2027-01-01T12:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    expect(shortLead.meetsMinimum24hInterval).toBe(false);

    const validLead = upi.simulatePreDebitNotificationForTest(
      created.providerSubscriptionRef,
      '2027-01-02T00:00:00.000Z',
      '2027-01-01T00:00:00.000Z',
    );
    expect(validLead.meetsMinimum24hInterval).toBe(true);
  });

  it('validates PayPal settlement amounts and requires explicit FX rate and net settlement for completed cross-currency payouts', () => {
    const paypal = new FakePayPalSubscriptionsAdapter();

    // Non-completed foreign settlement must not inject a hardcoded FX rate
    const delayedEur = paypal.simulateSettlementForTest('PP-SALE-1', 2000, 'EUR', 'delayed');
    expect(delayedEur.fxRate).toBeNull();
    expect(delayedEur.netSettlementMinor).toBe(0);

    // Completed cross-currency settlement without explicit fxRate or netSettlementInrMinor must fail
    expect(() => paypal.simulateSettlementForTest('PP-SALE-1', 2000, 'EUR', 'completed')).toThrow(
      PaymentConfigError,
    );

    expect(() =>
      paypal.simulateSettlementForTest('PP-SALE-1', 2000, 'EUR', 'completed', {
        fxRate: '91.5000',
      }),
    ).toThrow(PaymentConfigError);

    // Invalid settlement amounts must fail
    expect(() => paypal.simulateSettlementForTest('PP-SALE-1', 0, 'USD', 'pending')).toThrow(
      PaymentConfigError,
    );

    expect(() =>
      paypal.simulateSettlementForTest('PP-SALE-1', 2000, 'USD', 'completed', {
        providerFeeMinor: 1500,
        taxOrDeductionMinor: 600,
        fxRate: '84.2500',
        netSettlementInrMinor: 1000,
      }),
    ).toThrow(PaymentConfigError);

    // Explicit currency-specific FX rate and net settlement succeeds
    const completedEur = paypal.simulateSettlementForTest('PP-SALE-1', 2000, 'EUR', 'completed', {
      providerFeeMinor: 100,
      fxRate: '91.5000',
      netSettlementInrMinor: 173850,
    });
    expect(completedEur.fxRate).toBe('91.5000');
    expect(completedEur.netSettlementMinor).toBe(173850);
  });
});
