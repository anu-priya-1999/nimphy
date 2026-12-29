import { createHmac } from 'node:crypto';
import { parsePlanId, parseSubscriptionId, parseUserId } from '@nimphy/domain';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
  PaymentWebhookSignatureError,
} from '@nimphy/payments';
import { describe, expect, it } from 'vitest';
import {
  CASHFREE_PROVIDER_KEY,
  CASHFREE_SANDBOX_BASE_URL,
  CashfreeUpiAutoPaySandboxAdapter,
  buildCashfreePlanId,
  buildCashfreeSubscriptionId,
  deriveCashfreeIdempotencyKey,
  inrMajorToPaise,
  mapCashfreeSubscriptionStatus,
  normalizeCashfreeWebhookEvent,
  paiseToInrMajorAmount,
  resolveCashfreeSandboxConfig,
  verifyCashfreeWebhookSignature,
  type CashfreeCreateSubscriptionSessionRequest,
  type CashfreeSandboxConfig,
} from './index';

const SUB_ID = parseSubscriptionId('33333333-3333-4333-8333-333333333333');
const USER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const PLAN_ID = parsePlanId('22222222-2222-4222-8222-222222222222');

function makeSandboxConfig(overrides?: Partial<CashfreeSandboxConfig>): CashfreeSandboxConfig {
  return {
    env: 'sandbox',
    baseUrl: CASHFREE_SANDBOX_BASE_URL,
    appId: 'TEST_CF_APP_ID_12345',
    secretKey: 'cfsk_ma_test_secret_key_never_leak_99999',
    apiVersion: '2025-01-01',
    timeoutMs: 5_000,
    authorizationAmountMinor: 100,
    authorizationAmountRefund: true,
    afaEnabled: false,
    allowAnnualUpi: false,
    ...overrides,
  };
}

function makeSessionRequest(
  overrides?: Partial<CashfreeCreateSubscriptionSessionRequest>,
): CashfreeCreateSubscriptionSessionRequest {
  return {
    subscriptionId: SUB_ID,
    userId: USER_ID,
    planId: PLAN_ID,
    planTier: 'creator',
    billingInterval: 'monthly',
    currency: 'INR',
    amountMinor: 170000,
    returnUrl: 'https://nimphy.app/billing/return',
    cancelUrl: 'https://nimphy.app/billing/cancel',
    idempotencyKey: 'idem-cf-001',
    correlationId: 'corr-cf-001',
    customerName: 'Aarav Sharma',
    customerEmail: 'aarav@example.com',
    customerPhone: '9876543210',
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Cashfree sandbox configuration', () => {
  it('resolves strict sandbox configuration and enforces sandbox URL', () => {
    const config = resolveCashfreeSandboxConfig({
      CASHFREE_ENV: 'sandbox',
      CASHFREE_APP_ID: 'app_123',
      CASHFREE_SECRET_KEY: 'secret_123',
      CASHFREE_API_VERSION: '2025-01-01',
    });

    expect(config.env).toBe('sandbox');
    expect(config.baseUrl).toBe('https://sandbox.cashfree.com/pg');
    expect(config.apiVersion).toBe('2025-01-01');
    expect(config.authorizationAmountMinor).toBe(100);
    expect(config.authorizationAmountRefund).toBe(true);
    expect(config.afaEnabled).toBe(false);
    expect(config.allowAnnualUpi).toBe(false);
  });

  it('fails closed on production env, missing credentials, or unsupported API version', () => {
    expect(() =>
      resolveCashfreeSandboxConfig({
        CASHFREE_ENV: 'production',
        CASHFREE_APP_ID: 'app_123',
        CASHFREE_SECRET_KEY: 'secret_123',
        CASHFREE_API_VERSION: '2025-01-01',
      }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      resolveCashfreeSandboxConfig({
        CASHFREE_ENV: 'sandbox',
        CASHFREE_APP_ID: '',
        CASHFREE_SECRET_KEY: 'secret_123',
        CASHFREE_API_VERSION: '2025-01-01',
      }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      resolveCashfreeSandboxConfig({
        CASHFREE_ENV: 'sandbox',
        CASHFREE_APP_ID: 'app_123',
        CASHFREE_SECRET_KEY: 'secret_123',
      }),
    ).toThrow(PaymentConfigError);

    expect(() =>
      resolveCashfreeSandboxConfig({
        CASHFREE_ENV: 'sandbox',
        CASHFREE_APP_ID: 'app_123',
        CASHFREE_SECRET_KEY: 'secret_123',
        CASHFREE_API_VERSION: '2021-01-01',
      }),
    ).toThrow(PaymentConfigError);
  });
});

describe('Cashfree INR minor-unit conversion', () => {
  it('converts paise to major INR and back without float drift around ₹15,000 boundary', () => {
    expect(paiseToInrMajorAmount(1499999)).toBe(14999.99);
    expect(paiseToInrMajorAmount(1500000)).toBe(15000);
    expect(paiseToInrMajorAmount(1500001)).toBe(15000.01);

    expect(inrMajorToPaise(14999.99)).toBe(1499999);
    expect(inrMajorToPaise(15000)).toBe(1500000);
    expect(inrMajorToPaise('15000.01')).toBe(1500001);
  });

  it('rejects invalid minor or major amounts', () => {
    expect(() => paiseToInrMajorAmount(0)).toThrow(PaymentConfigError);
    expect(() => paiseToInrMajorAmount(100.5)).toThrow(PaymentConfigError);
    expect(() => inrMajorToPaise(-10)).toThrow(PaymentProviderResponseInvalidError);
    expect(() => inrMajorToPaise('10.123')).toThrow(PaymentProviderResponseInvalidError);
  });
});

describe('Cashfree plan ID restrictions and idempotency key derivation', () => {
  const CASHFREE_PLAN_ID_REGEX = /^[A-Za-z0-9._-]{1,40}$/;
  const UUID_V5_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('enforces 1-40 character [A-Za-z0-9._-] bounds and deterministic generation for buildCashfreePlanId', () => {
    const standard = buildCashfreePlanId('creator', 'monthly', 170000);
    expect(standard).toBe('nimphy_creator_monthly_inr_170000');
    expect(standard).toMatch(CASHFREE_PLAN_ID_REGEX);

    // Boundary: 11-digit paise on longest prefix ('nimphy_publisher_monthly_inr_' = 29 chars) -> exact 40 chars
    const exact40 = buildCashfreePlanId('publisher', 'monthly', 99_999_999_999);
    expect(exact40).toHaveLength(40);
    expect(exact40).toMatch(CASHFREE_PLAN_ID_REGEX);

    // Boundary: 12-digit paise and MAX_SAFE_INTEGER -> deterministic compact fallback <= 40 chars
    const over40A = buildCashfreePlanId('publisher', 'monthly', 100_000_000_000);
    const over40B = buildCashfreePlanId('publisher', 'monthly', 100_000_000_001);
    const maxSafe = buildCashfreePlanId('publisher', 'annual', Number.MAX_SAFE_INTEGER);

    expect(over40A.length).toBeLessThanOrEqual(40);
    expect(over40B.length).toBeLessThanOrEqual(40);
    expect(maxSafe.length).toBeLessThanOrEqual(40);
    expect(over40A).toMatch(CASHFREE_PLAN_ID_REGEX);
    expect(over40B).toMatch(CASHFREE_PLAN_ID_REGEX);
    expect(maxSafe).toMatch(CASHFREE_PLAN_ID_REGEX);
    expect(over40A).toBe(buildCashfreePlanId('publisher', 'monthly', 100_000_000_000));
    expect(over40A).not.toBe(over40B);
  });

  it('rejects invalid planTier, billingInterval, and amountMinor inputs in buildCashfreePlanId', () => {
    expect(() => buildCashfreePlanId('creator', 'monthly', 0)).toThrow(PaymentConfigError);
    expect(() => buildCashfreePlanId('creator', 'monthly', -100)).toThrow(PaymentConfigError);
    expect(() => buildCashfreePlanId('creator', 'monthly', 100.5)).toThrow(PaymentConfigError);
    expect(() => buildCashfreePlanId('creator', 'monthly', Number.NaN)).toThrow(PaymentConfigError);
    expect(() => buildCashfreePlanId('free' as 'creator', 'monthly', 170000)).toThrow(
      PaymentConfigError,
    );
    expect(() => buildCashfreePlanId('creator', 'weekly' as 'monthly', 170000)).toThrow(
      PaymentConfigError,
    );
  });

  it('keeps x-idempotency-key stable across retries and distinct across logical operations', async () => {
    const capturedCalls: Array<{ url: string; method: string; idempotencyHeader?: string }> = [];
    let currentStatus = 'ACTIVE';

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      capturedCalls.push({
        url,
        method,
        idempotencyHeader: headers['x-idempotency-key'],
      });

      if (url.endsWith('/plans')) {
        const body = JSON.parse(String(init?.body)) as { plan_id: string };
        return jsonResponse({ plan_id: body.plan_id, plan_status: 'ACTIVE' }, 200);
      }
      if (url.endsWith('/subscriptions')) {
        const body = JSON.parse(String(init?.body)) as { subscription_id: string };
        return jsonResponse({
          subscription_id: body.subscription_id,
          subscription_session_id: 'sess_idem_1',
          subscription_status: 'INITIALIZED',
        });
      }
      if (method === 'GET') {
        return jsonResponse({
          subscription_id: 'sub_cf_idem',
          subscription_status: currentStatus,
        });
      }
      const body = JSON.parse(String(init?.body)) as { action: string };
      if (body.action === 'PAUSE') {
        currentStatus = 'PAUSED';
      } else if (body.action === 'ACTIVATE') {
        currentStatus = 'ACTIVE';
      } else if (body.action === 'CANCEL') {
        currentStatus = 'CANCELLED';
      }
      return jsonResponse({
        subscription_id: 'sub_cf_idem',
        subscription_status: currentStatus,
      });
    };

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl,
    });

    // Retry same createSubscriptionSession twice with same idempotencyKey -> identical headers
    await adapter.createSubscriptionSession(makeSessionRequest({ idempotencyKey: 'shared-key' }));
    await adapter.createSubscriptionSession(makeSessionRequest({ idempotencyKey: 'shared-key' }));

    expect(capturedCalls[0]?.idempotencyHeader).toMatch(UUID_V5_REGEX);
    expect(capturedCalls[1]?.idempotencyHeader).toMatch(UUID_V5_REGEX);
    expect(capturedCalls[0]?.idempotencyHeader).toBe(capturedCalls[2]?.idempotencyHeader);
    expect(capturedCalls[1]?.idempotencyHeader).toBe(capturedCalls[3]?.idempotencyHeader);
    expect(capturedCalls[0]?.idempotencyHeader).not.toBe(capturedCalls[1]?.idempotencyHeader);

    // Separate manage operations using the same caller idempotencyKey must still emit distinct headers,
    // while GET status checks must not send x-idempotency-key.
    await adapter.pauseMandate({
      providerSubscriptionRef: 'sub_cf_idem',
      idempotencyKey: 'shared-key',
    });
    await adapter.resumeMandate({
      providerSubscriptionRef: 'sub_cf_idem',
      idempotencyKey: 'shared-key',
    });
    await adapter.cancelSubscription({
      providerSubscriptionRef: 'sub_cf_idem',
      cancelAtPeriodEnd: false,
      idempotencyKey: 'shared-key',
    });

    const getCalls = capturedCalls.filter((call) => call.method === 'GET');
    for (const getCall of getCalls) {
      expect(getCall.idempotencyHeader).toBeUndefined();
    }

    const manageHeaders = capturedCalls
      .filter((call) => call.url.endsWith('/manage'))
      .map((call) => call.idempotencyHeader);
    expect(manageHeaders).toHaveLength(3);
    for (const header of manageHeaders) {
      expect(header).toMatch(UUID_V5_REGEX);
    }
    expect(new Set(manageHeaders).size).toBe(3);
    expect(manageHeaders).not.toContain(capturedCalls[1]?.idempotencyHeader);
  });
});

describe('CashfreeUpiAutoPaySandboxAdapter', () => {
  it('creates a monthly periodic plan and UPI-only subscription session with sandbox headers', async () => {
    const calls: Array<{
      url: string;
      method: string;
      headers: Record<string, string>;
      body: unknown;
    }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url, method: init?.method ?? 'GET', headers, body });

      if (url.endsWith('/plans')) {
        return jsonResponse({ plan_id: body.plan_id, plan_status: 'ACTIVE' }, 200);
      }

      return jsonResponse(
        {
          subscription_id: body.subscription_id,
          cf_subscription_id: 'cf_sub_9001',
          subscription_session_id: 'subs_session_xyz_123',
          subscription_status: 'INITIALIZED',
          authorization_details: {
            authorization_status: 'INITIALIZED',
          },
        },
        200,
      );
    };

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl,
    });

    const result = await adapter.createSubscriptionSession(makeSessionRequest());

    expect(calls).toHaveLength(2);
    const planCall = calls[0]!;
    const subCall = calls[1]!;
    expect(planCall.url).toBe('https://sandbox.cashfree.com/pg/plans');
    expect(planCall.headers['x-client-id']).toBe('TEST_CF_APP_ID_12345');
    expect(planCall.headers['x-client-secret']).toBe('cfsk_ma_test_secret_key_never_leak_99999');
    expect(planCall.headers['x-api-version']).toBe('2025-01-01');
    expect(planCall.headers['x-idempotency-key']).toBe(
      deriveCashfreeIdempotencyKey(
        'create_plan',
        buildCashfreePlanId('creator', 'monthly', 170000),
        'idem-cf-001',
      ),
    );
    expect(subCall.headers['x-idempotency-key']).toBe(
      deriveCashfreeIdempotencyKey('create_subscription', SUB_ID, 'idem-cf-001'),
    );
    expect(planCall.headers['x-idempotency-key']).not.toBe(subCall.headers['x-idempotency-key']);
    expect(planCall.body).toMatchObject({
      plan_id: buildCashfreePlanId('creator', 'monthly', 170000),
      plan_type: 'PERIODIC',
      plan_currency: 'INR',
      plan_recurring_amount: 1700,
      plan_max_amount: 1700,
      plan_intervals: 1,
      plan_interval_type: 'MONTH',
      plan_note: 'Nimphy creator monthly dynamic INR quote',
    });
    expect((planCall.body as { plan_note: string }).plan_note).toMatch(/^[A-Za-z0-9 ]+$/);
    expect((planCall.body as { plan_note: string }).plan_note).not.toMatch(/[()]/);

    expect(subCall.url).toBe('https://sandbox.cashfree.com/pg/subscriptions');
    expect(subCall.body).toMatchObject({
      subscription_id: buildCashfreeSubscriptionId(SUB_ID, 'idem-cf-001'),
      plan_details: { plan_id: buildCashfreePlanId('creator', 'monthly', 170000) },
      authorization_details: {
        authorization_amount: 1,
        authorization_amount_refund: true,
        payment_methods: ['upi'],
      },
    });

    expect(result.providerKey).toBe(CASHFREE_PROVIDER_KEY);
    expect(result.subscriptionSessionId).toBe('subs_session_xyz_123');
    expect(result.cfSubscriptionId).toBe('cf_sub_9001');
    expect(result.providerStatus).toBe('AUTHORIZATION_PENDING');
    expect(result.checkoutMode).toBe('cashfree_hosted_checkout');
    expect(result.supportedFlows).toEqual(['desktop_qr', 'mobile_upi_intent']);
    expect(result.authorizationAmountMinor).toBe(100);
    expect(result.authorizationAmountRefund).toBe(true);
    expect(result.afaEvaluation.requiresPerCycleAfa).toBe(false);
  });

  it('supports annual plan mapping when allowAnnualUpi is enabled and enforces ₹15,000 AFA boundaries', async () => {
    const capturedPlanBodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.endsWith('/plans')) {
        capturedPlanBodies.push(body);
        return jsonResponse({ plan_id: body.plan_id }, 200);
      }
      return jsonResponse({
        subscription_id: body.subscription_id,
        subscription_session_id: 'subs_session_annual',
        subscription_status: 'INITIALIZED',
      });
    };

    const noAfaAdapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig({ allowAnnualUpi: true, afaEnabled: false }),
      fetchImpl,
    });

    // ₹14,999.99 and ₹15,000.00 succeed without AFA
    await expect(
      noAfaAdapter.createSubscriptionSession(
        makeSessionRequest({
          billingInterval: 'annual',
          amountMinor: 1499999,
          idempotencyKey: 'idem-1499999',
        }),
      ),
    ).resolves.toMatchObject({
      afaEvaluation: { requiresPerCycleAfa: false },
    });

    await expect(
      noAfaAdapter.createSubscriptionSession(
        makeSessionRequest({
          billingInterval: 'annual',
          amountMinor: 1500000,
          idempotencyKey: 'idem-1500000',
        }),
      ),
    ).resolves.toMatchObject({
      afaEvaluation: { requiresPerCycleAfa: false },
    });

    // ₹15,000.01 fails closed when account AFA is not enabled
    await expect(
      noAfaAdapter.createSubscriptionSession(
        makeSessionRequest({
          billingInterval: 'annual',
          amountMinor: 1500001,
          idempotencyKey: 'idem-1500001',
        }),
      ),
    ).rejects.toThrow(PaymentUnsupportedCapabilityError);

    // Succeeds when account AFA is explicitly enabled
    const afaAdapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig({ allowAnnualUpi: true, afaEnabled: true }),
      fetchImpl,
    });

    const annualResult = await afaAdapter.createSubscriptionSession(
      makeSessionRequest({
        billingInterval: 'annual',
        amountMinor: 1500001,
        idempotencyKey: 'idem-1500001-ok',
      }),
    );
    expect(annualResult.afaEvaluation.requiresPerCycleAfa).toBe(true);
    expect(capturedPlanBodies[capturedPlanBodies.length - 1]).toMatchObject({
      plan_interval_type: 'YEAR',
      plan_intervals: 1,
      plan_recurring_amount: 15000.01,
    });
  });

  it('generates safe alphanumeric plan_note values without punctuation across all tiers and intervals while preserving idempotency', async () => {
    const SAFE_PLAN_NOTE_REGEX = /^[A-Za-z0-9 ]+$/;
    const capturedPlanCalls: Array<{
      planNote: string;
      planId: string;
      idempotencyHeader?: string;
    }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = (init?.headers ?? {}) as Record<string, string>;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.endsWith('/plans')) {
        capturedPlanCalls.push({
          planNote: String(body.plan_note),
          planId: String(body.plan_id),
          idempotencyHeader: headers['x-idempotency-key'],
        });
        return jsonResponse({ plan_id: body.plan_id, plan_status: 'ACTIVE' }, 200);
      }
      return jsonResponse({
        subscription_id: body.subscription_id,
        subscription_session_id: 'subs_session_note_check',
        subscription_status: 'INITIALIZED',
      });
    };

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig({ allowAnnualUpi: true }),
      fetchImpl,
    });

    const cases: Array<{
      planTier: 'creator' | 'publisher';
      billingInterval: 'monthly' | 'annual';
      expectedNote: string;
    }> = [
      {
        planTier: 'creator',
        billingInterval: 'monthly',
        expectedNote: 'Nimphy creator monthly dynamic INR quote',
      },
      {
        planTier: 'creator',
        billingInterval: 'annual',
        expectedNote: 'Nimphy creator annual dynamic INR quote',
      },
      {
        planTier: 'publisher',
        billingInterval: 'monthly',
        expectedNote: 'Nimphy publisher monthly dynamic INR quote',
      },
      {
        planTier: 'publisher',
        billingInterval: 'annual',
        expectedNote: 'Nimphy publisher annual dynamic INR quote',
      },
    ];

    for (const testCase of cases) {
      await adapter.createSubscriptionSession(
        makeSessionRequest({
          planTier: testCase.planTier,
          billingInterval: testCase.billingInterval,
          amountMinor: 19900,
          idempotencyKey: `idem-note-${testCase.planTier}-${testCase.billingInterval}`,
        }),
      );
    }

    expect(capturedPlanCalls).toHaveLength(4);
    for (let i = 0; i < cases.length; i += 1) {
      const testCase = cases[i]!;
      const call = capturedPlanCalls[i]!;
      expect(call.planNote).toBe(testCase.expectedNote);
      expect(call.planNote).toMatch(SAFE_PLAN_NOTE_REGEX);
      expect(call.planNote).not.toMatch(/[()]/);
      expect(call.planNote).toContain(testCase.planTier);
      expect(call.planNote).toContain(testCase.billingInterval);
      expect(call.idempotencyHeader).toBe(
        deriveCashfreeIdempotencyKey(
          'create_plan',
          call.planId,
          `idem-note-${testCase.planTier}-${testCase.billingInterval}`,
        ),
      );
    }
  });

  it('reconciles existing subscription on POST timeout/5xx instead of creating duplicates', async () => {
    let postSubAttempts = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/plans')) {
        return jsonResponse({ message: 'Plan exists', code: 'plan_already_exists' }, 409);
      }
      if (url.endsWith('/subscriptions') && init?.method === 'POST') {
        postSubAttempts += 1;
        return jsonResponse({ message: 'Gateway timeout' }, 504);
      }
      if (url.includes('/subscriptions/nimphy_sub_') && init?.method === 'GET') {
        return jsonResponse({
          subscription_id: buildCashfreeSubscriptionId(SUB_ID, 'idem-reconcile'),
          cf_subscription_id: 'cf_reconciled_1',
          subscription_session_id: 'subs_session_reconciled',
          subscription_status: 'INITIALIZED',
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    };

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl,
    });

    const result = await adapter.createSubscriptionSession(
      makeSessionRequest({ idempotencyKey: 'idem-reconcile' }),
    );
    expect(postSubAttempts).toBe(1);
    expect(result.subscriptionSessionId).toBe('subs_session_reconciled');
    expect(result.cfSubscriptionId).toBe('cf_reconciled_1');
  });

  it('fetches, pauses, resumes, and cancels subscriptions and protects revoked mandates', async () => {
    let currentStatus = 'ACTIVE';
    const fetchImpl: typeof fetch = async (_input, init) => {
      if (init?.method === 'GET') {
        return jsonResponse({
          subscription_id: 'sub_cf_1',
          cf_subscription_id: 'cf_1',
          subscription_status: currentStatus,
          next_schedule_date: '2027-01-26T00:00:00+05:30',
          authorization_details: { authorization_status: 'ACTIVE' },
        });
      }
      const body = JSON.parse(String(init?.body)) as { action: string };
      if (body.action === 'PAUSE') {
        currentStatus = 'PAUSED';
      } else if (body.action === 'ACTIVATE') {
        currentStatus = 'ACTIVE';
      } else if (body.action === 'CANCEL') {
        currentStatus = 'CANCELLED';
      }
      return jsonResponse({
        subscription_id: 'sub_cf_1',
        subscription_status: currentStatus,
      });
    };

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl,
    });

    const fetched = await adapter.getSubscriptionStatus('sub_cf_1');
    expect(fetched.providerStatus).toBe('ACTIVE');
    expect(fetched.mandateState).toBe('ACTIVE');

    const paused = await adapter.pauseMandate({
      providerSubscriptionRef: 'sub_cf_1',
      idempotencyKey: 'pause-1',
    });
    expect(paused.mandateState).toBe('PAUSED');

    const resumed = await adapter.resumeMandate({
      providerSubscriptionRef: 'sub_cf_1',
      idempotencyKey: 'resume-1',
    });
    expect(resumed.mandateState).toBe('ACTIVE');

    const cancelled = await adapter.cancelSubscription({
      providerSubscriptionRef: 'sub_cf_1',
      cancelAtPeriodEnd: false,
      idempotencyKey: 'cancel-1',
    });
    expect(cancelled.providerStatus).toBe('CANCELLED_IMMEDIATELY');

    // Revoked mandate must never be reactivated
    await expect(
      adapter.resumeMandate({
        providerSubscriptionRef: 'sub_cf_1',
        idempotencyKey: 'resume-after-cancel',
      }),
    ).rejects.toThrow(PaymentProviderRejectedError);
  });

  it('rejects unknown provider statuses, malformed responses, and manual periodic debits', async () => {
    expect(() => mapCashfreeSubscriptionStatus('MYSTERY_STATE')).toThrow(
      PaymentProviderResponseInvalidError,
    );

    const adapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl: async () => jsonResponse({ subscription_id: 'sub_1' }, 200),
    });

    await expect(adapter.getSubscriptionStatus('sub_1')).rejects.toThrow(
      PaymentProviderResponseInvalidError,
    );

    await expect(
      adapter.initiateRecurringDebit({
        providerSubscriptionRef: 'sub_1',
        billingCycleNumber: 2,
        amountMinor: 170000,
        currency: 'INR',
        idempotencyKey: 'debit-1',
      }),
    ).rejects.toThrow(PaymentUnsupportedCapabilityError);
  });

  it('classifies HTTP errors, timeouts, caller aborts, and redacts secrets', async () => {
    const secret = 'cfsk_ma_test_secret_key_never_leak_99999';

    const authAdapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl: async () =>
        jsonResponse({ message: `Invalid key ${secret}`, code: 'authentication_error' }, 401),
    });

    try {
      await authAdapter.getSubscriptionStatus('sub_1');
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(PaymentProviderAuthError);
      expect((err as Error).message).not.toContain(secret);
    }

    const conflictAdapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig(),
      fetchImpl: async () => jsonResponse({ message: 'Duplicate' }, 409),
    });
    await expect(conflictAdapter.getSubscriptionStatus('sub_1')).rejects.toThrow(
      PaymentIdempotencyConflictError,
    );

    const timeoutAdapter = new CashfreeUpiAutoPaySandboxAdapter({
      config: makeSandboxConfig({ timeoutMs: 15 }),
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    });
    await expect(timeoutAdapter.getSubscriptionStatus('sub_1')).rejects.toThrow(
      PaymentProviderUnavailableError,
    );
  });
});

describe('Cashfree webhook signature verification and normalization', () => {
  const secret = 'cf_webhook_test_secret_12345';

  function signCashfree(timestamp: string, rawBody: string): string {
    return createHmac('sha256', secret).update(`${timestamp}${rawBody}`, 'utf8').digest('base64');
  }

  it('verifies official timestamp + rawBody HMAC-SHA256 Base64 signature and rejects tampering', () => {
    const timestamp = '1770000123';
    const rawBody =
      '{"type":"SUBSCRIPTION_PAYMENT_SUCCESS","event_time":"2026-12-26T07:00:00+05:30","data":{"subscription_details":{"subscription_id":"nimphy_sub_1","plan_currency":"INR"},"payment_details":{"cf_payment_id":"98765","payment_amount":1700.00,"payment_currency":"INR"}}}';
    const signature = signCashfree(timestamp, rawBody);

    expect(() =>
      verifyCashfreeWebhookSignature({
        rawBody,
        signature,
        timestamp,
        secretKey: secret,
        maxTimestampSkewSeconds: 300,
        nowMs: 1770000200 * 1000,
      }),
    ).not.toThrow();

    // Reparsed/reserialized JSON alters formatting -> must fail
    const reserialized = JSON.stringify(JSON.parse(rawBody));
    expect(() =>
      verifyCashfreeWebhookSignature({
        rawBody: reserialized,
        signature,
        timestamp,
        secretKey: secret,
      }),
    ).toThrow(PaymentWebhookSignatureError);
  });

  it('normalizes all supported Cashfree subscription webhook events', () => {
    const events: Array<{ body: Record<string, unknown>; expectedKind: string }> = [
      {
        body: {
          type: 'SUBSCRIPTION_AUTH_STATUS',
          event_time: '2026-12-26T07:00:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
            authorization_details: { authorization_status: 'ACTIVE' },
          },
        },
        expectedKind: 'mandate.authorized',
      },
      {
        body: {
          type: 'SUBSCRIPTION_STATUS_CHANGED',
          event_time: '2026-12-26T07:01:00Z',
          data: {
            subscription_details: {
              subscription_id: 'sub_1',
              subscription_status: 'CUSTOMER_CANCELLED',
            },
          },
        },
        expectedKind: 'mandate.revoked',
      },
      {
        body: {
          type: 'SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED',
          event_time: '2026-12-26T07:02:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
          },
        },
        expectedKind: 'pre_debit_notification.sent',
      },
      {
        body: {
          type: 'SUBSCRIPTION_PAYMENT_SUCCESS',
          event_time: '2026-12-26T07:03:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
            payment_details: {
              cf_payment_id: 'pay_1',
              payment_amount: 14999.99,
              payment_currency: 'INR',
            },
          },
        },
        expectedKind: 'payment.succeeded',
      },
      {
        body: {
          type: 'SUBSCRIPTION_PAYMENT_FAILED',
          event_time: '2026-12-26T07:04:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
            payment_details: {
              cf_payment_id: 'pay_2',
              payment_amount: 1700,
              payment_currency: 'INR',
              payment_failure_reason: 'INSUFFICIENT_FUNDS',
            },
          },
        },
        expectedKind: 'payment.failed',
      },
      {
        body: {
          type: 'SUBSCRIPTION_PAYMENT_CANCELLED',
          event_time: '2026-12-26T07:05:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
            payment_details: { cf_payment_id: 'pay_3' },
          },
        },
        expectedKind: 'payment.reversed',
      },
      {
        body: {
          type: 'SUBSCRIPTION_REFUND_STATUS',
          event_time: '2026-12-26T07:06:00Z',
          data: {
            subscription_details: { subscription_id: 'sub_1' },
            refund_details: { cf_refund_id: 'ref_1', refund_amount: 100, refund_currency: 'INR' },
          },
        },
        expectedKind: 'payment.refunded',
      },
    ];

    for (const entry of events) {
      const normalized = normalizeCashfreeWebhookEvent(JSON.stringify(entry.body));
      expect(normalized.providerKey).toBe(CASHFREE_PROVIDER_KEY);
      expect(normalized.eventKind).toBe(entry.expectedKind);
      expect(normalized.providerSubscriptionRef).toBe('sub_1');
    }

    expect(() =>
      normalizeCashfreeWebhookEvent(
        JSON.stringify({
          type: 'UNKNOWN_EVENT',
          event_time: '2026-12-26T07:00:00Z',
          data: { subscription_id: 'sub_1' },
        }),
      ),
    ).toThrow(PaymentProviderResponseInvalidError);
  });

  it('parses official Cashfree 2025-01-01 flat-data payloads, failure_details, and SUBSCRIPTION_REFUND_STATUS without subscription_id', () => {
    const authFailed = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_AUTH_STATUS',
        event_time: '2025-08-07T10:34:23+05:30',
        data: {
          payment_id: 'ab-SUBV2ODRFhdJuHlcQYyFw-1',
          cf_payment_id: '49988825',
          subscription_id: 'mozth7smWGCCqPRaSv7',
          payment_amount: 2.0,
          payment_currency: 'INR',
          authorization_details: {
            authorization_status: 'FAILED',
          },
          failure_details: {
            failure_reason: 'DEBIT HAS BEEN FAILED',
          },
        },
      }),
    );
    expect(authFailed.eventKind).toBe('mandate.revoked');
    expect(authFailed.providerSubscriptionRef).toBe('mozth7smWGCCqPRaSv7');
    expect(authFailed.providerPaymentRef).toBe('49988825');
    expect(authFailed.amountMinor).toBe(200);
    expect(authFailed.currency).toBe('INR');
    expect(authFailed.failureCode).toBe('DEBIT HAS BEEN FAILED');

    const pdn = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED',
        event_time: '2025-08-07T09:51:07+05:30',
        data: {
          payment_id: 'ab-SUBV2ODR683gV1CXF85ev-1',
          cf_payment_id: '49970855',
          subscription_id: 'moziva9hyjiLtCuGN74',
          payment_amount: 399.0,
          payment_currency: 'INR',
          failure_details: { failure_reason: null },
        },
      }),
    );
    expect(pdn.eventKind).toBe('pre_debit_notification.sent');
    expect(pdn.providerSubscriptionRef).toBe('moziva9hyjiLtCuGN74');
    expect(pdn.amountMinor).toBe(39900);
    expect(pdn.currency).toBe('INR');

    const paymentSuccessPayload = JSON.stringify({
      type: 'SUBSCRIPTION_PAYMENT_SUCCESS',
      event_time: '2025-08-07T05:53:21+05:30',
      data: {
        payment_id: 'ab-SUBV2ODRc5Dl2meCr7Iui-1',
        cf_payment_id: '49914526',
        subscription_id: 'moznV33AssPd6vXsSm2',
        payment_amount: 2.0,
        payment_currency: 'INR',
        failure_details: { failure_reason: null },
      },
    });
    const successFirst = normalizeCashfreeWebhookEvent(paymentSuccessPayload);
    const successRetry = normalizeCashfreeWebhookEvent(paymentSuccessPayload);
    expect(successFirst.eventKind).toBe('payment.succeeded');
    expect(successFirst.providerSubscriptionRef).toBe('moznV33AssPd6vXsSm2');
    expect(successFirst.providerPaymentRef).toBe('49914526');
    expect(successFirst.amountMinor).toBe(200);
    expect(successFirst.providerEventId).toBe(successRetry.providerEventId);

    const paymentFailed = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_PAYMENT_FAILED',
        event_time: '2025-08-07T10:24:45+05:30',
        data: {
          payment_id: 'ab-SUBV2ODRIeYlFEhMHfS0M-1',
          cf_payment_id: '49585655',
          subscription_id: 'mozh4iRHSsjre7GkDNz',
          payment_amount: 399.0,
          payment_currency: 'INR',
          failure_details: {
            failure_reason: 'DEBIT FAILED | Insufficient Funds In Customer (Remitter) Account',
          },
        },
      }),
    );
    expect(paymentFailed.eventKind).toBe('payment.failed');
    expect(paymentFailed.amountMinor).toBe(39900);
    expect(paymentFailed.failureCode).toBe(
      'DEBIT FAILED | Insufficient Funds In Customer (Remitter) Account',
    );

    const refundStatus = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_REFUND_STATUS',
        event_time: '2025-08-06T17:20:02+05:30',
        data: {
          payment_id: 'yCzJxeT2aXDqI',
          cf_payment_id: '49778199',
          refund_id: 'WHOqiwy05P1l0',
          cf_refund_id: 'SUB_21ebb4bf-e84f-4afa-bb09-07aac433abe4',
          refund_amount: 1000.0,
          refund_status: 'SUCCESS',
          failure_details: '',
        },
      }),
    );
    expect(refundStatus.eventKind).toBe('payment.refunded');
    expect(refundStatus.providerSubscriptionRef).toBeNull();
    expect(refundStatus.providerPaymentRef).toBe('49778199');
    expect(refundStatus.providerRefundRef).toBe('SUB_21ebb4bf-e84f-4afa-bb09-07aac433abe4');
    expect(refundStatus.amountMinor).toBe(100000);
    expect(refundStatus.currency).toBe('INR');
    expect(refundStatus.failureCode).toBeNull();

    // Refund identifiers must not be treated as payment identifiers, and distinct refunds
    // against the same payment at the same timestamp must not collide.
    const refundSecond = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_REFUND_STATUS',
        event_time: '2025-08-06T17:20:02+05:30',
        data: {
          payment_id: 'yCzJxeT2aXDqI',
          cf_payment_id: '49778199',
          refund_id: 'WHOqiwy05P1l1',
          cf_refund_id: 'SUB_99999999-e84f-4afa-bb09-07aac433abe4',
          refund_amount: 500.0,
          refund_status: 'SUCCESS',
          failure_details: '',
        },
      }),
    );
    expect(refundSecond.providerPaymentRef).toBe('49778199');
    expect(refundSecond.providerRefundRef).toBe('SUB_99999999-e84f-4afa-bb09-07aac433abe4');
    expect(refundSecond.providerEventId).not.toBe(refundStatus.providerEventId);

    const refundOnlyIds = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_REFUND_STATUS',
        event_time: '2025-08-06T17:20:02+05:30',
        data: {
          refund_id: 'WHOqiwy05P1l2',
          cf_refund_id: 'SUB_refund_only_1',
          refund_amount: 250.0,
          refund_status: 'SUCCESS',
        },
      }),
    );
    expect(refundOnlyIds.providerSubscriptionRef).toBeNull();
    expect(refundOnlyIds.providerPaymentRef).toBeNull();
    expect(refundOnlyIds.providerRefundRef).toBe('SUB_refund_only_1');

    const refundMerchantPaymentId = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_REFUND_STATUS',
        event_time: '2025-08-06T17:25:00+05:30',
        data: {
          payment_id: 'yCzJxeT2aXDqI',
          refund_id: 'WHOqiwy05P1l3',
          refund_amount: 250.0,
          refund_status: 'SUCCESS',
        },
      }),
    );
    expect(refundMerchantPaymentId.providerPaymentRef).toBe('yCzJxeT2aXDqI');
    expect(refundMerchantPaymentId.providerRefundRef).toBe('WHOqiwy05P1l3');

    // Remaining official 2025-01-01 fixtures: SUBSCRIPTION_STATUS_CHANGED (no plan_currency)
    // and SUBSCRIPTION_PAYMENT_CANCELLED (no payment_currency)
    const statusChanged = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_STATUS_CHANGED',
        event_time: '2025-08-07T10:30:46+05:30',
        data: {
          subscription_details: {
            subscription_id: 'mozth7smWGCCqPRaSv7',
            cf_subscription_id: '5325782',
            subscription_status: 'ACTIVE',
          },
          customer_details: {
            customer_name: 'Test User',
            customer_email: 'test@example.com',
            customer_phone: '9999999999',
          },
          plan_details: {
            plan_id: 'nimphy_creator_monthly_inr_170000',
            plan_name: 'Nimphy Creator Monthly',
          },
        },
      }),
    );
    expect(statusChanged.eventKind).toBe('subscription.activated');
    expect(statusChanged.providerSubscriptionRef).toBe('mozth7smWGCCqPRaSv7');
    expect(statusChanged.currency).toBeNull();
    expect(statusChanged.providerRefundRef).toBeNull();

    const paymentCancelled = normalizeCashfreeWebhookEvent(
      JSON.stringify({
        type: 'SUBSCRIPTION_PAYMENT_CANCELLED',
        event_time: '2025-08-07T10:40:00+05:30',
        data: {
          payment_id: 'ab-SUBV2ODRCANCEL-1',
          cf_payment_id: '49999901',
          subscription_id: 'mozth7smWGCCqPRaSv7',
          payment_amount: 1700.0,
          payment_status: 'CANCELLED',
          failure_details: {
            failure_reason: 'USER_CANCELLED',
          },
        },
      }),
    );
    expect(paymentCancelled.eventKind).toBe('payment.reversed');
    expect(paymentCancelled.providerSubscriptionRef).toBe('mozth7smWGCCqPRaSv7');
    expect(paymentCancelled.providerPaymentRef).toBe('49999901');
    expect(paymentCancelled.amountMinor).toBe(170000);
    expect(paymentCancelled.currency).toBe('INR');
    expect(paymentCancelled.failureCode).toBe('USER_CANCELLED');

    // Non-INR currency in 2025-01-01 flat data, refund_details, or plan_details must fail closed
    expect(() =>
      normalizeCashfreeWebhookEvent(
        JSON.stringify({
          type: 'SUBSCRIPTION_REFUND_STATUS',
          event_time: '2025-08-06T17:20:02+05:30',
          data: {
            cf_payment_id: '49778199',
            cf_refund_id: 'SUB_usd_ref',
            refund_amount: 10.0,
            refund_currency: 'USD',
          },
        }),
      ),
    ).toThrow(PaymentProviderResponseInvalidError);

    expect(() =>
      normalizeCashfreeWebhookEvent(
        JSON.stringify({
          type: 'SUBSCRIPTION_PAYMENT_SUCCESS',
          event_time: '2025-08-07T05:53:21+05:30',
          data: {
            subscription_id: 'sub_usd',
            cf_payment_id: 'pay_usd',
            payment_amount: 10.0,
            payment_currency: 'USD',
          },
        }),
      ),
    ).toThrow(PaymentProviderResponseInvalidError);

    expect(() =>
      normalizeCashfreeWebhookEvent(
        JSON.stringify({
          type: 'SUBSCRIPTION_STATUS_CHANGED',
          event_time: '2025-08-07T10:30:46+05:30',
          data: {
            subscription_details: {
              subscription_id: 'sub_usd',
              subscription_status: 'ACTIVE',
            },
            plan_details: {
              plan_currency: 'USD',
            },
          },
        }),
      ),
    ).toThrow(PaymentProviderResponseInvalidError);
  });
});
