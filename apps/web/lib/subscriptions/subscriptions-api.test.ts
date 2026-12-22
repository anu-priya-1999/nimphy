import { parseCaseId, parsePlanId, parseUserId } from '@nimphy/domain';
import type {
  HistoricalCaseEntitlementRepository,
  SubscriptionPlanRecord,
  SubscriptionRepository,
} from '@nimphy/persistence';
import { describe, expect, it } from 'vitest';
import { UnauthenticatedError } from '../auth/identity';
import { handleGetMySubscription, handleGetPlans } from './handlers';
import {
  assertCalculationQuotaAllowedUseCase,
  getUserEntitlementSummaryUseCase,
} from './use-cases';

const USER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const PLAN_ID = parsePlanId('22222222-2222-4222-8222-222222222222');

function makeFakeSubscriptionRepo(overrides?: {
  readonly plans?: readonly SubscriptionPlanRecord[];
  readonly calculationCount?: number;
}): SubscriptionRepository {
  return {
    async listActivePlans() {
      return (
        overrides?.plans ?? [
          {
            id: PLAN_ID,
            planKey: 'free_permanent',
            planTier: 'free',
            billingInterval: 'permanent',
            displayName: 'Free',
            description: 'Permanent free tier',
            isPermanentFree: true,
            isActive: true,
            pricingStatus: 'configured',
            amountMinor: null,
            currency: null,
            quotaPolicyStatus: 'pending_policy',
            quotaConfig: {},
            createdAt: new Date('2026-12-21T00:00:00.000Z'),
            updatedAt: new Date('2026-12-21T00:00:00.000Z'),
          },
        ]
      );
    },
    async getPlanByTierAndInterval() {
      return null;
    },
    async getCurrentSubscriptionForUser() {
      return null;
    },
    async getActiveEntitlementForUser() {
      return null;
    },
    async countUserCalculationsInPeriod() {
      return overrides?.calculationCount ?? 0;
    },
    async createPendingSubscription() {
      throw new Error('Not used in this test');
    },
  };
}

describe('STEP-025 Subscription API Handlers & Quota Guard', () => {
  it('GET /api/v1/plans returns server-authoritative subscription-only plans', async () => {
    const req = new Request('http://localhost:3000/api/v1/plans', { method: 'GET' });
    const res = await handleGetPlans(req, {
      requireUser: async (_req, options) => ({
        ok: true,
        user: { id: USER_ID, idpSubject: 'sub_1', email: null, status: 'active' },
        correlationId: options?.correlationId ?? 'test-corr-1',
      }),
      getSubscriptionRepo: () => makeFakeSubscriptionRepo(),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      commercialModel: string;
      plans: Array<{ planKey: string }>;
    };
    expect(body.commercialModel).toBe('subscription_only');
    expect(body.plans[0]?.planKey).toBe('free_permanent');
  });

  it('GET /api/v1/subscriptions/me rejects unauthenticated callers with 401', async () => {
    const req = new Request('http://localhost:3000/api/v1/subscriptions/me', { method: 'GET' });
    const res = await handleGetMySubscription(req, {
      requireUser: async () => {
        throw new UnauthenticatedError('Authentication required');
      },
      getSubscriptionRepo: () => makeFakeSubscriptionRepo(),
    });

    expect(res.status).toBe(401);
  });

  it('GET /api/v1/subscriptions/me derives Free tier server-side and ignores client query params', async () => {
    const req = new Request(
      'http://localhost:3000/api/v1/subscriptions/me?plan=publisher&paid=true',
      { method: 'GET' },
    );
    const res = await handleGetMySubscription(req, {
      requireUser: async (_req, options) => ({
        ok: true,
        user: { id: USER_ID, idpSubject: 'sub_1', email: null, status: 'active' },
        correlationId: options?.correlationId ?? 'test-corr-1',
      }),
      getSubscriptionRepo: () => makeFakeSubscriptionRepo({ calculationCount: 2 }),
      now: () => new Date('2026-12-21T12:00:00.000Z'),
      // Numeric limit alone without NIMPHY_FREE_QUOTA_POLICY_STATUS=configured keeps policy pending
      env: { NIMPHY_FREE_CALCULATION_LIMIT: '5' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      commercialModel: string;
      effectivePlanTier: string;
      isPaidActive: boolean;
      quotaPolicyStatus: string;
      calculationQuota: {
        used: number | null;
        lifetimeUsed: number | null;
        limit: number | null;
        remaining: number | null;
        periodStatus: string;
        allowed: boolean;
      };
    };
    expect(body.commercialModel).toBe('subscription_only');
    expect(body.effectivePlanTier).toBe('free');
    expect(body.isPaidActive).toBe(false);
    expect(body.quotaPolicyStatus).toBe('pending_policy');
    expect(body.calculationQuota.used).toBeNull();
    expect(body.calculationQuota.lifetimeUsed).toBe(2);
    expect(body.calculationQuota.limit).toBeNull();
    expect(body.calculationQuota.remaining).toBeNull();
    expect(body.calculationQuota.periodStatus).toBe('pending_policy');
    expect(body.calculationQuota.allowed).toBe(true);
  });

  it('assertCalculationQuotaAllowedUseCase fails closed when Free quota is configured without a period boundary', async () => {
    await expect(
      assertCalculationQuotaAllowedUseCase(
        {
          subscriptionRepo: makeFakeSubscriptionRepo({ calculationCount: 3 }),
          env: {
            NIMPHY_FREE_QUOTA_POLICY_STATUS: 'configured',
            NIMPHY_FREE_CALCULATION_LIMIT: '3',
          },
        },
        { userId: USER_ID },
      ),
    ).rejects.toThrow(/Calculation quota reached/);
  });

  it('grants historical dossier export via read-only HistoricalCaseEntitlementRepository for ADR-018 compatibility', async () => {
    const caseId = parseCaseId('33333333-3333-4333-8333-333333333333');
    const historicalCaseEntitlementRepo: HistoricalCaseEntitlementRepository = {
      async hasActiveEntitlementForCaseForUser(input) {
        return input.caseId === caseId && input.userId === USER_ID;
      },
    };

    const summary = await getUserEntitlementSummaryUseCase(
      {
        subscriptionRepo: makeFakeSubscriptionRepo(),
        historicalCaseEntitlementRepo,
      },
      { userId: USER_ID, caseId },
    );

    expect(summary.effectivePlanTier).toBe('free');
    expect(summary.capabilities['calculate.export_dossier'].allowed).toBe(true);
    expect(summary.capabilities['calculate.export_dossier'].source).toBe(
      'historical_case_entitlement',
    );
  });
});
