import { parsePlanId, parseSubscriptionId, parseUserId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { PaymentConfigError } from '../errors/payment-error';
import {
  FakeSubscriptionProviderAdapter,
  evaluateCalculationQuotaAccess,
  evaluateCapabilityAccess,
  evaluateSubscriptionTransition,
  getCanonicalPlan,
  isSubscriptionAccessEligible,
  isValidPlanIntervalCombination,
  listCanonicalPlanCatalog,
  resolvePlanKey,
  resolveSubscriptionEntitlements,
  type SubscriptionSnapshot,
  type SubscriptionStatus,
} from './index';

const USER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const PLAN_ID = parsePlanId('22222222-2222-4222-8222-222222222222');
const SUB_ID = parseSubscriptionId('33333333-3333-4333-8333-333333333333');
const NOW_ISO = '2026-12-21T12:00:00.000Z';

function makeSubscription(overrides?: Partial<SubscriptionSnapshot>): SubscriptionSnapshot {
  return {
    id: SUB_ID,
    userId: USER_ID,
    planId: PLAN_ID,
    planTier: 'creator',
    billingInterval: 'monthly',
    status: 'ACTIVE',
    providerKey: 'fake_subscription_provider',
    providerSubscriptionRef: 'fake_sub_1',
    billingPeriod: {
      interval: 'monthly',
      periodStartIso: '2026-12-01T00:00:00.000Z',
      periodEndIso: '2027-01-01T00:00:00.000Z',
    },
    gracePeriodEndsAtIso: null,
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}

describe('STEP-025 Plan Catalog', () => {
  it('exposes exactly three plans (Free, Creator, Publisher) with pending_policy defaults', () => {
    const catalog = listCanonicalPlanCatalog();
    expect(catalog).toHaveLength(5);
    expect(catalog.map((p) => p.planKey)).toEqual([
      'free_permanent',
      'creator_monthly',
      'creator_annual',
      'publisher_monthly',
      'publisher_annual',
    ]);

    const free = getCanonicalPlan('free', 'permanent');
    expect(free.isPermanentFree).toBe(true);
    expect(free.price).toBeNull();
    expect(free.quotaPolicyStatus).toBe('pending_policy');

    const creatorMonthly = getCanonicalPlan('creator', 'monthly');
    expect(creatorMonthly.pricingStatus).toBe('pending_policy');
    expect(creatorMonthly.price).toBeNull();
  });

  it('rejects invalid plan/interval combinations and invalid price overrides', () => {
    expect(isValidPlanIntervalCombination('free', 'permanent')).toBe(true);
    expect(isValidPlanIntervalCombination('free', 'monthly')).toBe(false);
    expect(isValidPlanIntervalCombination('creator', 'permanent')).toBe(false);
    expect(isValidPlanIntervalCombination('publisher', 'annual')).toBe(true);

    expect(() => resolvePlanKey('free', 'monthly')).toThrow(PaymentConfigError);
    expect(() => resolvePlanKey('creator', 'permanent')).toThrow(PaymentConfigError);

    expect(() =>
      listCanonicalPlanCatalog({
        free_permanent: { price: { amountMinor: 100, currency: 'USD' } },
      }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      listCanonicalPlanCatalog({
        creator_monthly: { price: { amountMinor: 0, currency: 'USD' } },
      }),
    ).toThrow(PaymentConfigError);
  });

  it('supports server-authoritative configured price overrides for paid plans', () => {
    const catalog = listCanonicalPlanCatalog({
      creator_monthly: {
        price: { amountMinor: 1900, currency: 'USD' },
        quotaPolicyStatus: 'configured',
      },
    });
    const creatorMonthly = catalog.find((p) => p.planKey === 'creator_monthly')!;
    expect(creatorMonthly.pricingStatus).toBe('configured');
    expect(creatorMonthly.price).toEqual({ amountMinor: 1900, currency: 'USD' });
    expect(creatorMonthly.quotaPolicyStatus).toBe('configured');
  });
});

describe('STEP-025 Subscription State Machine', () => {
  it('enforces valid and invalid transitions from doc 08 §15.2', () => {
    expect(evaluateSubscriptionTransition('CREATED', 'PSP_SESSION_CREATED')).toEqual({
      allowed: true,
      nextStatus: 'AUTHORIZATION_PENDING',
      grantsPaidAccess: false,
    });
    expect(evaluateSubscriptionTransition('AUTHORIZATION_PENDING', 'MANDATE_AUTHORIZED')).toEqual({
      allowed: true,
      nextStatus: 'ACTIVE',
      grantsPaidAccess: true,
    });
    expect(evaluateSubscriptionTransition('ACTIVE', 'CANCEL_AT_PERIOD_END')).toEqual({
      allowed: true,
      nextStatus: 'CANCELLED_AT_PERIOD_END',
      grantsPaidAccess: true,
    });
    expect(evaluateSubscriptionTransition('RETRY_PENDING', 'RETRIES_EXHAUSTED')).toEqual({
      allowed: true,
      nextStatus: 'GRACE_PERIOD',
      grantsPaidAccess: true,
    });
    expect(evaluateSubscriptionTransition('GRACE_PERIOD', 'GRACE_EXPIRED')).toEqual({
      allowed: true,
      nextStatus: 'EXPIRED',
      grantsPaidAccess: false,
    });
    expect(evaluateSubscriptionTransition('EXPIRED', 'RENEWAL_SUCCEEDED').allowed).toBe(false);
    expect(evaluateSubscriptionTransition('CREATED', 'MANDATE_AUTHORIZED').allowed).toBe(false);
    expect(
      evaluateSubscriptionTransition('UNKNOWN_STATUS' as SubscriptionStatus, 'MANDATE_AUTHORIZED'),
    ).toEqual({
      allowed: false,
      reason: 'Unsupported subscription status "UNKNOWN_STATUS"',
    });
    expect(
      evaluateSubscriptionTransition('toString' as SubscriptionStatus, 'MANDATE_AUTHORIZED'),
    ).toEqual({
      allowed: false,
      reason: 'Unsupported subscription status "toString"',
    });
  });

  it('evaluates subscription access eligibility deterministically using nowIso', () => {
    expect(isSubscriptionAccessEligible(makeSubscription({ status: 'ACTIVE' }), NOW_ISO)).toBe(
      true,
    );
    expect(
      isSubscriptionAccessEligible(makeSubscription({ status: 'AUTHORIZATION_PENDING' }), NOW_ISO),
    ).toBe(false);
    expect(isSubscriptionAccessEligible(makeSubscription({ status: 'EXPIRED' }), NOW_ISO)).toBe(
      false,
    );
    expect(isSubscriptionAccessEligible(makeSubscription({ planTier: 'free' }), NOW_ISO)).toBe(
      false,
    );
    expect(
      isSubscriptionAccessEligible(
        makeSubscription({
          status: 'CANCELLED_AT_PERIOD_END',
          billingPeriod: {
            interval: 'monthly',
            periodStartIso: '2026-12-01T00:00:00.000Z',
            periodEndIso: '2026-12-22T00:00:00.000Z',
          },
        }),
        NOW_ISO,
      ),
    ).toBe(true);
    expect(
      isSubscriptionAccessEligible(
        makeSubscription({
          status: 'CANCELLED_AT_PERIOD_END',
          billingPeriod: {
            interval: 'monthly',
            periodStartIso: '2026-11-01T00:00:00.000Z',
            periodEndIso: '2026-12-20T00:00:00.000Z',
          },
        }),
        NOW_ISO,
      ),
    ).toBe(false);
    expect(
      isSubscriptionAccessEligible(
        makeSubscription({
          status: 'GRACE_PERIOD',
          gracePeriodEndsAtIso: '2026-12-25T00:00:00.000Z',
        }),
        NOW_ISO,
      ),
    ).toBe(true);
    expect(
      isSubscriptionAccessEligible(
        makeSubscription({
          status: 'GRACE_PERIOD',
          gracePeriodEndsAtIso: '2026-12-20T00:00:00.000Z',
        }),
        NOW_ISO,
      ),
    ).toBe(false);
    expect(isSubscriptionAccessEligible(makeSubscription(), 'not-a-date')).toBe(false);
  });
});

describe('STEP-025 Entitlement & Quota Resolver', () => {
  it('grants Free tier meaningful CALCULATE access while gating paid capabilities', () => {
    const summary = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: null,
      nowIso: NOW_ISO,
    });

    expect(summary.effectivePlanTier).toBe('free');
    expect(summary.billingInterval).toBe('permanent');
    expect(summary.isPaidActive).toBe(false);
    expect(evaluateCapabilityAccess(summary, 'calculate.run').allowed).toBe(true);
    expect(evaluateCapabilityAccess(summary, 'calculate.preview_dossier').allowed).toBe(true);
    expect(evaluateCapabilityAccess(summary, 'calculate.export_dossier').allowed).toBe(false);
    expect(evaluateCapabilityAccess(summary, 'ai.memo_draft').allowed).toBe(false);
  });

  it('enforces configured Free calculation quota without compromising calculation correctness', () => {
    const within = evaluateCalculationQuotaAccess({
      effectivePlanTier: 'free',
      calculationUsage: {
        metric: 'calculate_runs_per_period',
        used: 2,
        limit: 3,
        policyStatus: 'configured',
      },
    });
    expect(within.allowed).toBe(true);
    expect(within.remaining).toBe(1);

    const exceeded = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: null,
      calculationUsage: {
        metric: 'calculate_runs_per_period',
        used: 3,
        limit: 3,
        policyStatus: 'configured',
      },
      nowIso: NOW_ISO,
    });
    expect(exceeded.capabilities['calculate.run'].allowed).toBe(false);
    expect(exceeded.capabilities['calculate.run'].reasonCode).toBe(
      'FREE_CALCULATION_QUOTA_EXCEEDED',
    );

    const pendingPeriod = evaluateCalculationQuotaAccess({
      effectivePlanTier: 'free',
      calculationUsage: {
        metric: 'calculate_runs_per_period',
        used: null,
        lifetimeUsed: 4,
        limit: null,
        policyStatus: 'pending_policy',
      },
    });
    expect(pendingPeriod.allowed).toBe(true);
    expect(pendingPeriod.used).toBeNull();
    expect(pendingPeriod.lifetimeUsed).toBe(4);
    expect(pendingPeriod.periodStatus).toBe('pending_policy');
    expect(pendingPeriod.reason).toBe('FREE_QUOTA_PENDING_POLICY');

    const failClosedConfiguredWithoutPeriod = evaluateCalculationQuotaAccess({
      effectivePlanTier: 'free',
      calculationUsage: {
        metric: 'calculate_runs_per_period',
        used: null,
        lifetimeUsed: 4,
        limit: 5,
        policyStatus: 'configured',
      },
      freeCalculationLimitOverride: 5,
    });
    expect(failClosedConfiguredWithoutPeriod.allowed).toBe(false);
    expect(failClosedConfiguredWithoutPeriod.periodStatus).toBe('pending_policy');
    expect(failClosedConfiguredWithoutPeriod.reason).toBe('FREE_QUOTA_PERIOD_UNAVAILABLE');
  });

  it('honors historical ADR-018 case entitlement read-only without treating it as a subscription', () => {
    const summary = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: null,
      hasHistoricalCaseDossierEntitlement: true,
      nowIso: NOW_ISO,
    });

    expect(summary.effectivePlanTier).toBe('free');
    expect(summary.isPaidActive).toBe(false);
    expect(summary.capabilities['calculate.export_dossier']).toEqual({
      capability: 'calculate.export_dossier',
      allowed: true,
      source: 'historical_case_entitlement',
      reasonCode: 'HISTORICAL_ADR018_ENTITLEMENT',
    });
  });

  it('differentiates Creator vs Publisher capabilities and falls back to Free when expired', () => {
    const creator = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: makeSubscription({ planTier: 'creator', status: 'ACTIVE' }),
      nowIso: NOW_ISO,
    });
    expect(creator.capabilities['calculate.export_dossier'].allowed).toBe(true);
    expect(creator.capabilities['produce.workspace'].allowed).toBe(false);

    const publisher = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: makeSubscription({ planTier: 'publisher', status: 'ACTIVE' }),
      nowIso: NOW_ISO,
    });
    expect(publisher.capabilities['produce.workspace'].allowed).toBe(true);
    expect(publisher.capabilities['optimise.workspace'].allowed).toBe(true);

    const expired = resolveSubscriptionEntitlements({
      userId: USER_ID,
      subscription: makeSubscription({ planTier: 'publisher', status: 'EXPIRED' }),
      nowIso: NOW_ISO,
    });
    expect(expired.effectivePlanTier).toBe('free');
    expect(expired.isPaidActive).toBe(false);
    expect(expired.capabilities['calculate.export_dossier'].allowed).toBe(false);
  });
});

describe('STEP-025 FakeSubscriptionProviderAdapter', () => {
  it('supports idempotent session creation, test activation, status lookup, and cancellation', async () => {
    const adapter = new FakeSubscriptionProviderAdapter();

    const first = await adapter.createSubscriptionSession({
      subscriptionId: SUB_ID,
      userId: USER_ID,
      planId: PLAN_ID,
      planTier: 'creator',
      billingInterval: 'monthly',
      currency: 'USD',
      amountMinor: 1900,
      returnUrl: 'http://localhost:3000/subscriptions/return',
      cancelUrl: 'http://localhost:3000/subscriptions/cancel',
      idempotencyKey: 'idem-sub-1',
    });

    const replay = await adapter.createSubscriptionSession({
      subscriptionId: SUB_ID,
      userId: USER_ID,
      planId: PLAN_ID,
      planTier: 'creator',
      billingInterval: 'monthly',
      currency: 'USD',
      amountMinor: 1900,
      returnUrl: 'http://localhost:3000/subscriptions/return',
      cancelUrl: 'http://localhost:3000/subscriptions/cancel',
      idempotencyKey: 'idem-sub-1',
    });

    expect(replay.providerSubscriptionRef).toBe(first.providerSubscriptionRef);
    expect(first.providerStatus).toBe('AUTHORIZATION_PENDING');

    adapter.activateForTest(
      first.providerSubscriptionRef,
      '2026-12-21T00:00:00.000Z',
      '2027-01-21T00:00:00.000Z',
    );
    const active = await adapter.getSubscriptionStatus(first.providerSubscriptionRef);
    expect(active.providerStatus).toBe('ACTIVE');

    const cancelled = await adapter.cancelSubscription({
      providerSubscriptionRef: first.providerSubscriptionRef,
      cancelAtPeriodEnd: true,
      idempotencyKey: 'idem-cancel-1',
    });
    expect(cancelled.providerStatus).toBe('CANCELLED_AT_PERIOD_END');
  });

  it('rejects unsupported currencies and unknown subscription references', async () => {
    const adapter = new FakeSubscriptionProviderAdapter({ supportedCurrencies: ['EUR'] });

    await expect(
      adapter.createSubscriptionSession({
        subscriptionId: SUB_ID,
        userId: USER_ID,
        planId: PLAN_ID,
        planTier: 'creator',
        billingInterval: 'monthly',
        currency: 'USD',
        amountMinor: 1900,
        returnUrl: 'http://localhost:3000/subscriptions/return',
        cancelUrl: 'http://localhost:3000/subscriptions/cancel',
        idempotencyKey: 'idem-sub-bad-ccy',
      }),
    ).rejects.toThrow(PaymentConfigError);

    await expect(adapter.getSubscriptionStatus('missing_ref')).rejects.toThrow(PaymentConfigError);
  });
});
