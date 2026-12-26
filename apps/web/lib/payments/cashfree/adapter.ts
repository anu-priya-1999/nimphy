import type { PaymentCurrencyCode } from '@nimphy/domain';
import {
  PaymentConfigError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
  deriveProviderIdempotencyKey,
  evaluateUpiDebitAfaRequirement,
  validateCancelSubscriptionRequest,
  validateCreateSubscriptionSessionRequest,
  validateMandatePauseRequest,
  validateMandateResumeRequest,
  validateProviderSubscriptionRef,
  validateRecurringDebitRequest,
  type CancelSubscriptionRequest,
  type CancelSubscriptionResult,
  type MandatePauseRequest,
  type MandatePauseResult,
  type MandateResumeRequest,
  type MandateResumeResult,
  type MandateState,
  type ProviderCapabilities,
  type RecurringDebitRequest,
  type RecurringDebitResult,
  type SubscriptionProviderPort,
  type SubscriptionStatus,
} from '@nimphy/payments';
import { fetchJsonWithTimeout } from '../fetch-with-timeout';
import { paiseToInrMajorAmount } from './amount';
import {
  CASHFREE_PROVIDER_KEY,
  resolveCashfreeSandboxConfig,
  type CashfreeSandboxConfig,
} from './config';
import {
  assertValidCashfreeRecord,
  assertValidCustomerPhone,
  isCashfreePlanAlreadyExistsError,
  mapCashfreeHttpError,
} from './errors';
import type {
  CashfreeCreatePlanRequest,
  CashfreeCreateSubscriptionRequest,
  CashfreeCreateSubscriptionSessionRequest,
  CashfreeManageSubscriptionRequest,
  CashfreePlanIntervalType,
  CashfreeSubscriptionResponse,
  CashfreeSubscriptionSessionResult,
  CashfreeSubscriptionStatusResult,
  MappedCashfreeState,
} from './types';

export interface CashfreeAdapterOptions {
  readonly config?: CashfreeSandboxConfig;
  readonly env?: Record<string, string | undefined>;
  readonly fetchImpl?: typeof fetch;
}

const DEFAULT_MAX_CYCLES_MONTHLY = 120;
const DEFAULT_MAX_CYCLES_ANNUAL = 20;
const CASHFREE_PLAN_ID_MAX_LENGTH = 40;
const CASHFREE_PLAN_ID_REGEX = /^[A-Za-z0-9._-]{1,40}$/;
const NIMPHY_CASHFREE_SUBSCRIPTION_NAMESPACE = '9b7f4c2a-3e1d-4a5b-8c6d-1e2f3a4b5c6d';
const NIMPHY_CASHFREE_PLAN_NAMESPACE = '4a2e8c1d-7b5f-4e9a-9c3d-2f1e0a8b7c6d';
const NIMPHY_CASHFREE_IDEMPOTENCY_NAMESPACE = '7c3e9a1b-5d2f-4b8e-a1c4-9e6d3b2f0a5c';

export type CashfreeIdempotentOperation =
  | 'create_plan'
  | 'create_subscription'
  | 'cancel_subscription'
  | 'pause_mandate'
  | 'resume_mandate';

/**
 * Derives a deterministic UUIDv5 `x-idempotency-key` header for Cashfree
 * mutating requests from the logical operation, target resource reference,
 * and caller-supplied `idempotencyKey`.
 */
export function deriveCashfreeIdempotencyKey(
  operation: CashfreeIdempotentOperation,
  targetRef: string,
  idempotencyKey: string,
): string {
  return deriveProviderIdempotencyKey(NIMPHY_CASHFREE_IDEMPOTENCY_NAMESPACE, [
    operation,
    targetRef,
    idempotencyKey,
  ]);
}

function mapIntervalToCashfree(interval: 'monthly' | 'annual'): {
  readonly intervalType: CashfreePlanIntervalType;
  readonly intervals: 1;
  readonly maxCycles: number;
} {
  if (interval === 'monthly') {
    return {
      intervalType: 'MONTH',
      intervals: 1,
      maxCycles: DEFAULT_MAX_CYCLES_MONTHLY,
    };
  }
  return {
    intervalType: 'YEAR',
    intervals: 1,
    maxCycles: DEFAULT_MAX_CYCLES_ANNUAL,
  };
}

/**
 * Builds a deterministic, provider-safe Cashfree plan ID that embeds the
 * exact plan tier, billing interval, currency, and minor-unit amount so a
 * plan ID is never reused with a different dynamic INR quote.
 *
 * Enforces Cashfree's 1–40 character `[A-Za-z0-9._-]` constraint by falling
 * back to a deterministic compact UUIDv5-derived ID when the readable form
 * exceeds 40 characters.
 */
export function buildCashfreePlanId(
  planTier: 'creator' | 'publisher',
  billingInterval: 'monthly' | 'annual',
  amountMinor: number,
): string {
  if (planTier !== 'creator' && planTier !== 'publisher') {
    throw new PaymentConfigError(`Invalid Cashfree planTier "${String(planTier)}"`, {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }
  if (billingInterval !== 'monthly' && billingInterval !== 'annual') {
    throw new PaymentConfigError(`Invalid Cashfree billingInterval "${String(billingInterval)}"`, {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new PaymentConfigError('Cashfree plan amountMinor must be a positive safe integer', {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }

  const readable = `nimphy_${planTier}_${billingInterval}_inr_${amountMinor}`;
  const planId =
    readable.length <= CASHFREE_PLAN_ID_MAX_LENGTH
      ? readable
      : (() => {
          const tierCode = planTier === 'creator' ? 'cr' : 'pb';
          const intervalCode = billingInterval === 'monthly' ? 'mo' : 'yr';
          const hash = deriveProviderIdempotencyKey(NIMPHY_CASHFREE_PLAN_NAMESPACE, [
            planTier,
            billingInterval,
            'INR',
            String(amountMinor),
          ]).replace(/-/g, '');
          return `nimphy_${tierCode}_${intervalCode}_${hash.slice(0, 24)}`;
        })();

  if (!CASHFREE_PLAN_ID_REGEX.test(planId)) {
    throw new PaymentConfigError(
      'Generated Cashfree plan_id violates provider format constraints',
      {
        providerKey: CASHFREE_PROVIDER_KEY,
      },
    );
  }

  return planId;
}

/**
 * Builds a deterministic Cashfree subscription ID from Nimphy's internal
 * subscription ID and idempotency key.
 */
export function buildCashfreeSubscriptionId(
  subscriptionId: string,
  idempotencyKey: string,
): string {
  const derived = deriveProviderIdempotencyKey(NIMPHY_CASHFREE_SUBSCRIPTION_NAMESPACE, [
    subscriptionId,
    idempotencyKey,
  ]).replace(/-/g, '');
  return `nimphy_sub_${derived.slice(0, 24)}`;
}

/**
 * Maps Cashfree's `subscription_status` to Nimphy's provider-neutral
 * `SubscriptionStatus` and `MandateState`. Fails closed on unknown statuses.
 */
export function mapCashfreeSubscriptionStatus(
  rawStatus: string,
  correlationId?: string,
): MappedCashfreeState {
  switch (rawStatus.trim().toUpperCase()) {
    case 'INITIALIZED':
    case 'BANK_APPROVAL_PENDING':
      return {
        subscriptionStatus: 'AUTHORIZATION_PENDING',
        mandateState: 'PENDING_AUTHORIZATION',
      };
    case 'ACTIVE':
      return {
        subscriptionStatus: 'ACTIVE',
        mandateState: 'ACTIVE',
      };
    case 'ON_HOLD':
      return {
        subscriptionStatus: 'PAST_DUE',
        mandateState: 'ACTIVE',
      };
    case 'PAUSED':
    case 'CUSTOMER_PAUSED':
      return {
        subscriptionStatus: 'ACTIVE',
        mandateState: 'PAUSED',
      };
    case 'CUSTOMER_CANCELLED':
      return {
        subscriptionStatus: 'CANCELLED_IMMEDIATELY',
        mandateState: 'REVOKED',
      };
    case 'CANCELLED':
      return {
        subscriptionStatus: 'CANCELLED_IMMEDIATELY',
        mandateState: 'REVOKED',
      };
    case 'COMPLETED':
    case 'EXPIRED':
    case 'LINK_EXPIRED':
      return {
        subscriptionStatus: 'EXPIRED',
        mandateState: 'EXPIRED',
      };
    case 'FAILED':
      return {
        subscriptionStatus: 'SUSPENDED_OR_REVOKED',
        mandateState: 'REVOKED',
      };
    default:
      throw new PaymentProviderResponseInvalidError(
        `Unknown Cashfree subscription_status "${rawStatus}"`,
        {
          providerKey: CASHFREE_PROVIDER_KEY,
          correlationId,
        },
      );
  }
}

function readOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function normalizeIsoTimestamp(value: unknown): string | null {
  const raw = readOptionalString(value);
  if (!raw) {
    return null;
  }
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) {
    return null;
  }
  return new Date(ms).toISOString();
}

/**
 * Cashfree Subscriptions SANDBOX adapter implementing `SubscriptionProviderPort`
 * for India UPI AutoPay (Hosted Checkout with desktop QR and mobile UPI Intent).
 *
 * Production mode is explicitly out of scope for STEP-030.
 */
export class CashfreeUpiAutoPaySandboxAdapter implements SubscriptionProviderPort {
  readonly providerKey = CASHFREE_PROVIDER_KEY;
  readonly supportedCurrencies: readonly PaymentCurrencyCode[] = ['INR'];
  readonly capabilities: ProviderCapabilities;

  private readonly config: CashfreeSandboxConfig;
  private readonly fetchImpl?: typeof fetch;

  constructor(options?: CashfreeAdapterOptions) {
    this.config = options?.config ?? resolveCashfreeSandboxConfig(options?.env);
    this.fetchImpl = options?.fetchImpl;

    this.capabilities = {
      supportedCurrencies: this.supportedCurrencies,
      supportedBillingIntervals: this.config.allowAnnualUpi ? ['monthly', 'annual'] : ['monthly'],
      supportsPreDebitNotification: true,
      supportsCustomerMandatePause: true,
      supportsCancelAtPeriodEnd: false,
      supportsImmediateCancel: true,
      supportsSettlementLookup: false,
    };
  }

  private buildHeaders(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-api-version': this.config.apiVersion,
      'x-client-id': this.config.appId,
      'x-client-secret': this.config.secretKey,
    };
  }

  private async requestCashfreeJson(
    path: string,
    init: RequestInit,
    _operation: string,
    correlationId?: string,
  ): Promise<{ readonly status: number; readonly data: unknown }> {
    const url = `${this.config.baseUrl}${path}`;
    const { response, data } = await fetchJsonWithTimeout<unknown>(
      url,
      {
        ...init,
        headers: {
          ...this.buildHeaders(),
          ...(init.headers ?? {}),
        },
      },
      this.config.timeoutMs,
      {
        providerKey: this.providerKey,
        correlationId,
        fetchImpl: this.fetchImpl,
      },
    );

    return { status: response.status, data };
  }

  private async ensurePeriodicPlan(
    request: CashfreeCreateSubscriptionSessionRequest,
    planId: string,
  ): Promise<void> {
    const schedule = mapIntervalToCashfree(request.billingInterval);
    const amountMajor = paiseToInrMajorAmount(request.amountMinor);

    const planPayload: CashfreeCreatePlanRequest = {
      plan_id: planId,
      plan_name: `Nimphy ${request.planTier} ${request.billingInterval} INR`,
      plan_type: 'PERIODIC',
      plan_currency: 'INR',
      plan_recurring_amount: amountMajor,
      plan_max_amount: amountMajor,
      plan_max_cycles: schedule.maxCycles,
      plan_intervals: schedule.intervals,
      plan_interval_type: schedule.intervalType,
      plan_note: `Nimphy ${request.planTier} (${request.billingInterval}) dynamic INR quote`,
    };

    const { status, data } = await this.requestCashfreeJson(
      '/plans',
      {
        method: 'POST',
        headers: {
          'x-idempotency-key': deriveCashfreeIdempotencyKey(
            'create_plan',
            planId,
            request.idempotencyKey,
          ),
        },
        body: JSON.stringify(planPayload),
      },
      'create_plan',
      request.correlationId,
    );

    if (status >= 200 && status < 300) {
      const record = assertValidCashfreeRecord(data, 'create_plan', request.correlationId);
      const returnedPlanId = readOptionalString(record.plan_id);
      if (returnedPlanId && returnedPlanId !== planId) {
        throw new PaymentProviderResponseInvalidError(
          'Cashfree create_plan returned mismatched plan_id',
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return;
    }

    if (isCashfreePlanAlreadyExistsError(status, data)) {
      return;
    }

    throw mapCashfreeHttpError({
      status,
      payload: data,
      operation: 'create_plan',
      correlationId: request.correlationId,
    });
  }

  private parseSubscriptionResponse(
    payload: unknown,
    operation: string,
    correlationId?: string,
  ): CashfreeSubscriptionResponse {
    const record = assertValidCashfreeRecord(payload, operation, correlationId);
    const subscriptionId = readOptionalString(record.subscription_id);
    const subscriptionStatus = readOptionalString(record.subscription_status);

    if (!subscriptionId || !subscriptionStatus) {
      throw new PaymentProviderResponseInvalidError(
        `Cashfree ${operation} response missing subscription_id or subscription_status`,
        { providerKey: this.providerKey, correlationId },
      );
    }

    return record as unknown as CashfreeSubscriptionResponse;
  }

  private async tryReconcileExistingSubscription(
    subscriptionId: string,
    correlationId?: string,
  ): Promise<CashfreeSubscriptionResponse | null> {
    try {
      const { status, data } = await this.requestCashfreeJson(
        `/subscriptions/${encodeURIComponent(subscriptionId)}`,
        { method: 'GET' },
        'reconcile_subscription',
        correlationId,
      );
      if (status >= 200 && status < 300) {
        return this.parseSubscriptionResponse(data, 'reconcile_subscription', correlationId);
      }
      return null;
    } catch {
      return null;
    }
  }

  async createSubscriptionSession(
    request: CashfreeCreateSubscriptionSessionRequest,
  ): Promise<CashfreeSubscriptionSessionResult> {
    validateCreateSubscriptionSessionRequest(request, this);

    const afaEvaluation = evaluateUpiDebitAfaRequirement(request.amountMinor, request.currency);
    if (afaEvaluation.requiresPerCycleAfa && !this.config.afaEnabled) {
      throw new PaymentUnsupportedCapabilityError(
        'Cashfree account AFA is not enabled for recurring INR debits exceeding ₹15,000',
        {
          providerKey: this.providerKey,
          correlationId: request.correlationId,
          details: {
            finalDebitAmountMinor: request.amountMinor,
            thresholdMinor: afaEvaluation.thresholdMinor,
          },
        },
      );
    }

    const customerPhone = assertValidCustomerPhone(request.customerPhone);
    const customerName = request.customerName?.trim();
    const customerEmail = request.customerEmail?.trim();
    if (!customerName || !customerEmail) {
      throw new PaymentConfigError(
        'Cashfree subscription creation requires customerName and customerEmail',
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const planId = buildCashfreePlanId(
      request.planTier,
      request.billingInterval,
      request.amountMinor,
    );
    await this.ensurePeriodicPlan(request, planId);

    const subscriptionId = buildCashfreeSubscriptionId(
      request.subscriptionId,
      request.idempotencyKey,
    );

    const subPayload: CashfreeCreateSubscriptionRequest = {
      subscription_id: subscriptionId,
      customer_details: {
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: customerPhone,
      },
      plan_details: {
        plan_id: planId,
      },
      authorization_details: {
        authorization_amount: paiseToInrMajorAmount(this.config.authorizationAmountMinor),
        authorization_amount_refund: this.config.authorizationAmountRefund,
        payment_methods: ['upi'],
      },
      subscription_meta: {
        return_url: request.returnUrl,
      },
      ...(request.correlationId
        ? {
            subscription_tags: {
              nimphy_subscription_id: request.subscriptionId,
              correlation_id: request.correlationId,
            },
          }
        : {
            subscription_tags: {
              nimphy_subscription_id: request.subscriptionId,
            },
          }),
    };

    let responseData: CashfreeSubscriptionResponse;
    try {
      const { status, data } = await this.requestCashfreeJson(
        '/subscriptions',
        {
          method: 'POST',
          headers: {
            'x-idempotency-key': deriveCashfreeIdempotencyKey(
              'create_subscription',
              request.subscriptionId,
              request.idempotencyKey,
            ),
          },
          body: JSON.stringify(subPayload),
        },
        'create_subscription',
        request.correlationId,
      );

      if (status >= 200 && status < 300) {
        responseData = this.parseSubscriptionResponse(
          data,
          'create_subscription',
          request.correlationId,
        );
      } else if (status === 409 || status >= 500 || status === 429) {
        const reconciled = await this.tryReconcileExistingSubscription(
          subscriptionId,
          request.correlationId,
        );
        if (reconciled) {
          responseData = reconciled;
        } else {
          throw mapCashfreeHttpError({
            status,
            payload: data,
            operation: 'create_subscription',
            correlationId: request.correlationId,
          });
        }
      } else {
        throw mapCashfreeHttpError({
          status,
          payload: data,
          operation: 'create_subscription',
          correlationId: request.correlationId,
        });
      }
    } catch (error) {
      if (error instanceof PaymentProviderUnavailableError && error.retryable) {
        const reconciled = await this.tryReconcileExistingSubscription(
          subscriptionId,
          request.correlationId,
        );
        if (reconciled) {
          responseData = reconciled;
        } else {
          throw error;
        }
      } else {
        throw error;
      }
    }

    const sessionId = readOptionalString(responseData.subscription_session_id);
    if (!sessionId) {
      throw new PaymentProviderResponseInvalidError(
        'Cashfree create_subscription response missing subscription_session_id',
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const mapped = mapCashfreeSubscriptionStatus(
      responseData.subscription_status,
      request.correlationId,
    );
    const authorizationUrl =
      readOptionalString(responseData.auth_link) ??
      `${this.config.baseUrl}/subscriptions/${encodeURIComponent(responseData.subscription_id)}?subscription_session_id=${encodeURIComponent(sessionId)}`;

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: responseData.subscription_id,
      authorizationUrl,
      providerStatus: mapped.subscriptionStatus,
      subscriptionSessionId: sessionId,
      cfSubscriptionId: readOptionalString(responseData.cf_subscription_id),
      planId,
      authorizationAmountMinor: this.config.authorizationAmountMinor,
      authorizationAmountRefund: this.config.authorizationAmountRefund,
      checkoutMode: 'cashfree_hosted_checkout',
      supportedFlows: ['desktop_qr', 'mobile_upi_intent'],
      afaEvaluation,
    };
  }

  async getSubscriptionStatus(
    providerSubscriptionRef: string,
  ): Promise<CashfreeSubscriptionStatusResult> {
    const ref = validateProviderSubscriptionRef(providerSubscriptionRef, this.providerKey);
    const { status, data } = await this.requestCashfreeJson(
      `/subscriptions/${encodeURIComponent(ref)}`,
      { method: 'GET' },
      'fetch_subscription',
    );

    if (status < 200 || status >= 300) {
      throw mapCashfreeHttpError({
        status,
        payload: data,
        operation: 'fetch_subscription',
      });
    }

    const parsed = this.parseSubscriptionResponse(data, 'fetch_subscription');
    const mapped = mapCashfreeSubscriptionStatus(parsed.subscription_status);

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: parsed.subscription_id,
      providerStatus: mapped.subscriptionStatus,
      currentPeriodStartIso: null,
      currentPeriodEndIso: normalizeIsoTimestamp(parsed.next_schedule_date),
      mandateState: mapped.mandateState,
      rawProviderStatus: parsed.subscription_status,
      authorizationStatus: readOptionalString(parsed.authorization_details?.authorization_status),
      cfSubscriptionId: readOptionalString(parsed.cf_subscription_id),
      planId: readOptionalString(parsed.plan_details?.plan_id),
      failureReason: readOptionalString(parsed.subscription_failure_reason),
    };
  }

  private async manageSubscription(
    providerSubscriptionRef: string,
    action: CashfreeManageSubscriptionRequest['action'],
    operation: Extract<
      CashfreeIdempotentOperation,
      'cancel_subscription' | 'pause_mandate' | 'resume_mandate'
    >,
    idempotencyKey: string,
    correlationId?: string,
  ): Promise<CashfreeSubscriptionResponse> {
    const payload: CashfreeManageSubscriptionRequest = {
      subscription_id: providerSubscriptionRef,
      action,
    };
    const { status, data } = await this.requestCashfreeJson(
      `/subscriptions/${encodeURIComponent(providerSubscriptionRef)}/manage`,
      {
        method: 'POST',
        headers: {
          'x-idempotency-key': deriveCashfreeIdempotencyKey(
            operation,
            providerSubscriptionRef,
            idempotencyKey,
          ),
        },
        body: JSON.stringify(payload),
      },
      operation,
      correlationId,
    );

    if (status < 200 || status >= 300) {
      throw mapCashfreeHttpError({
        status,
        payload: data,
        operation,
        correlationId,
      });
    }

    return this.parseSubscriptionResponse(data, operation, correlationId);
  }

  async cancelSubscription(request: CancelSubscriptionRequest): Promise<CancelSubscriptionResult> {
    validateCancelSubscriptionRequest(request, this);
    const ref = validateProviderSubscriptionRef(request.providerSubscriptionRef, this.providerKey);

    const response = await this.manageSubscription(
      ref,
      'CANCEL',
      'cancel_subscription',
      request.idempotencyKey,
      request.correlationId,
    );
    const mapped = mapCashfreeSubscriptionStatus(
      response.subscription_status,
      request.correlationId,
    );

    if (
      mapped.subscriptionStatus !== 'CANCELLED_IMMEDIATELY' &&
      mapped.subscriptionStatus !== 'EXPIRED' &&
      mapped.subscriptionStatus !== 'SUSPENDED_OR_REVOKED'
    ) {
      throw new PaymentProviderResponseInvalidError(
        `Cashfree cancel_subscription returned non-terminal status "${response.subscription_status}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: response.subscription_id,
      providerStatus: mapped.subscriptionStatus,
    };
  }

  async pauseMandate(request: MandatePauseRequest): Promise<MandatePauseResult> {
    validateMandatePauseRequest(request, this);
    const ref = validateProviderSubscriptionRef(request.providerSubscriptionRef, this.providerKey);

    const current = await this.getSubscriptionStatus(ref);
    if (current.mandateState === 'REVOKED' || current.mandateState === 'EXPIRED') {
      throw new PaymentProviderRejectedError(
        `Cannot pause Cashfree UPI mandate in terminal state "${current.mandateState}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const response = await this.manageSubscription(
      ref,
      'PAUSE',
      'pause_mandate',
      request.idempotencyKey,
      request.correlationId,
    );
    const mapped = mapCashfreeSubscriptionStatus(
      response.subscription_status,
      request.correlationId,
    );
    const mandateState: MandateState =
      mapped.mandateState === 'REVOKED' || mapped.mandateState === 'EXPIRED'
        ? mapped.mandateState
        : 'PAUSED';

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: response.subscription_id,
      mandateState,
      providerStatus: mapped.subscriptionStatus,
    };
  }

  async resumeMandate(request: MandateResumeRequest): Promise<MandateResumeResult> {
    validateMandateResumeRequest(request, this);
    const ref = validateProviderSubscriptionRef(request.providerSubscriptionRef, this.providerKey);

    const current = await this.getSubscriptionStatus(ref);
    if (current.mandateState === 'REVOKED' || current.mandateState === 'EXPIRED') {
      throw new PaymentProviderRejectedError(
        `Cannot reactivate revoked or expired Cashfree UPI mandate (${current.mandateState})`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const response = await this.manageSubscription(
      ref,
      'ACTIVATE',
      'resume_mandate',
      request.idempotencyKey,
      request.correlationId,
    );
    const mapped = mapCashfreeSubscriptionStatus(
      response.subscription_status,
      request.correlationId,
    );

    if (mapped.mandateState !== 'ACTIVE') {
      throw new PaymentProviderResponseInvalidError(
        `Cashfree resume_mandate returned unexpected status "${response.subscription_status}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: response.subscription_id,
      mandateState: mapped.mandateState,
      providerStatus: mapped.subscriptionStatus,
    };
  }

  async initiateRecurringDebit(request: RecurringDebitRequest): Promise<RecurringDebitResult> {
    validateRecurringDebitRequest(request, this);
    throw new PaymentUnsupportedCapabilityError(
      'Cashfree PERIODIC UPI AutoPay subscriptions are provider-managed; manual recurring debit calls are not supported',
      {
        providerKey: this.providerKey,
        correlationId: request.correlationId,
        details: {
          providerSubscriptionRef: request.providerSubscriptionRef,
          billingCycleNumber: request.billingCycleNumber,
        },
      },
    );
  }
}

export type { SubscriptionStatus };
