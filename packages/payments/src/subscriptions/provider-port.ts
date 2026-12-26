import {
  isSupportedPaymentCurrency,
  isValidCorrelationId,
  type PaymentCurrencyCode,
  type PlanId,
  type SubscriptionId,
  type UserId,
} from '@nimphy/domain';
import { PaymentConfigError, PaymentUnsupportedCapabilityError } from '../errors/payment-error';
import type { PaidBillingInterval, PaidPlanTier, SubscriptionStatus } from './types';

/**
 * Capability flags advertised by a `SubscriptionProviderPort` implementation.
 *
 * `supportsCustomerMandatePause` governs `pauseMandate` / `resumeMandate` (`STEP-030`).
 * `supportsSettlementLookup` remains `false` until `STEP-037` adds settlement lookup.
 */
export interface ProviderCapabilities {
  readonly supportedCurrencies: readonly PaymentCurrencyCode[];
  readonly supportedBillingIntervals: readonly PaidBillingInterval[];
  readonly supportsPreDebitNotification: boolean;
  readonly supportsCustomerMandatePause: boolean;
  readonly supportsCancelAtPeriodEnd: boolean;
  readonly supportsImmediateCancel: boolean;
  readonly supportsSettlementLookup: boolean;
}

export interface CreateSubscriptionSessionRequest {
  readonly subscriptionId: SubscriptionId;
  readonly userId: UserId;
  readonly planId: PlanId;
  readonly planTier: PaidPlanTier;
  readonly billingInterval: PaidBillingInterval;
  readonly currency: PaymentCurrencyCode;
  readonly amountMinor: number;
  readonly returnUrl: string;
  readonly cancelUrl: string;
  readonly idempotencyKey: string;
  readonly correlationId?: string;
}

export interface CreateSubscriptionSessionResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly authorizationUrl: string;
  readonly providerStatus: SubscriptionStatus;
}

export interface ProviderSubscriptionStatusResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly providerStatus: SubscriptionStatus;
  readonly currentPeriodStartIso: string | null;
  readonly currentPeriodEndIso: string | null;
}

export interface CancelSubscriptionRequest {
  readonly providerSubscriptionRef: string;
  readonly cancelAtPeriodEnd: boolean;
  readonly idempotencyKey: string;
  readonly correlationId?: string;
}

export interface CancelSubscriptionResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly providerStatus: SubscriptionStatus;
}

export type MandateState = 'PENDING_AUTHORIZATION' | 'ACTIVE' | 'PAUSED' | 'REVOKED' | 'EXPIRED';

export interface MandatePauseRequest {
  readonly providerSubscriptionRef: string;
  readonly idempotencyKey: string;
  readonly reason?: string;
  readonly correlationId?: string;
}

export interface MandatePauseResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly mandateState: MandateState;
  readonly providerStatus: SubscriptionStatus;
}

export interface MandateResumeRequest {
  readonly providerSubscriptionRef: string;
  readonly idempotencyKey: string;
  readonly correlationId?: string;
}

export interface MandateResumeResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly mandateState: MandateState;
  readonly providerStatus: SubscriptionStatus;
}

export interface RecurringDebitRequest {
  readonly providerSubscriptionRef: string;
  readonly billingCycleNumber: number;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  readonly idempotencyKey: string;
  readonly preDebitNotifiedAtIso?: string;
  readonly afaVerified?: boolean;
  readonly correlationId?: string;
}

export interface RecurringDebitResult {
  readonly providerKey: string;
  readonly providerSubscriptionRef: string;
  readonly providerPaymentRef: string;
  readonly status: 'INITIATED' | 'PENDING' | 'SUCCESSFUL' | 'FAILED';
  readonly failureCode: string | null;
}

export const NORMALIZED_PROVIDER_EVENT_KINDS = [
  'mandate.authorized',
  'mandate.revoked',
  'mandate.paused',
  'mandate.resumed',
  'subscription.activated',
  'subscription.cancelled',
  'subscription.expired',
  'payment.succeeded',
  'payment.failed',
  'payment.refunded',
  'payment.reversed',
  'pre_debit_notification.sent',
  'settlement.updated',
] as const;

export type NormalizedProviderEventKind = (typeof NORMALIZED_PROVIDER_EVENT_KINDS)[number];

/**
 * Provider-neutral webhook event envelope produced by adapter-boundary translation.
 * Never exposes raw PSP SDK types or HTTP headers to domain/application layers.
 */
export interface NormalizedSubscriptionWebhookEvent {
  readonly providerKey: string;
  readonly providerEventId: string;
  readonly eventKind: NormalizedProviderEventKind;
  readonly providerSubscriptionRef: string | null;
  readonly providerPaymentRef: string | null;
  readonly providerRefundRef?: string | null;
  readonly amountMinor: number | null;
  readonly currency: PaymentCurrencyCode | null;
  readonly occurredAtIso: string;
  readonly failureCode: string | null;
  readonly rawEventType: string;
}

/**
 * Provider-independent port for recurring subscription PSPs (e.g., India UPI AutoPay,
 * International PayPal Subscriptions). Live adapters are implemented in STEP-030/031.
 */
export interface SubscriptionProviderPort {
  readonly providerKey: string;
  readonly supportedCurrencies: readonly PaymentCurrencyCode[];
  readonly capabilities: ProviderCapabilities;

  createSubscriptionSession(
    request: CreateSubscriptionSessionRequest,
  ): Promise<CreateSubscriptionSessionResult>;

  getSubscriptionStatus(providerSubscriptionRef: string): Promise<ProviderSubscriptionStatusResult>;

  cancelSubscription(request: CancelSubscriptionRequest): Promise<CancelSubscriptionResult>;

  pauseMandate?(request: MandatePauseRequest): Promise<MandatePauseResult>;

  resumeMandate?(request: MandateResumeRequest): Promise<MandateResumeResult>;

  initiateRecurringDebit?(request: RecurringDebitRequest): Promise<RecurringDebitResult>;
}

const MAX_IDEMPOTENCY_KEY_LENGTH = 128;
const MAX_PROVIDER_REF_LENGTH = 256;

function assertNonEmptyBoundedString(
  value: unknown,
  fieldName: string,
  maxLength: number,
  providerKey?: string,
): string {
  if (typeof value !== 'string') {
    throw new PaymentConfigError(`Invalid ${fieldName}: expected string`, {
      providerKey,
    });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new PaymentConfigError(
      `Invalid ${fieldName}: length must be between 1 and ${maxLength}`,
      { providerKey },
    );
  }
  if (/[\r\n\0]/.test(trimmed)) {
    throw new PaymentConfigError(`Invalid ${fieldName}: control characters are not allowed`, {
      providerKey,
    });
  }
  return trimmed;
}

const LOCAL_DEV_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function isProductionRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    typeof process.env === 'object' &&
    process.env !== null &&
    process.env.NODE_ENV === 'production'
  );
}

function assertValidRedirectUrl(url: string, fieldName: string, providerKey?: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PaymentConfigError(`Invalid ${fieldName}: must be a valid URL`, { providerKey });
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'http:') {
    if (isProductionRuntime() || !LOCAL_DEV_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
      throw new PaymentConfigError(
        `Invalid ${fieldName}: HTTP redirect URLs are restricted to local development; production requires HTTPS`,
        { providerKey },
      );
    }
    return;
  }
  throw new PaymentConfigError(`Invalid ${fieldName}: unsupported URL protocol`, {
    providerKey,
  });
}

function assertValidOptionalCorrelationId(
  correlationId: string | undefined,
  providerKey?: string,
): void {
  if (correlationId !== undefined && !isValidCorrelationId(correlationId)) {
    throw new PaymentConfigError('Invalid correlationId format', { providerKey });
  }
}

export function validateProviderSubscriptionRef(
  providerSubscriptionRef: string,
  providerKey?: string,
): string {
  return assertNonEmptyBoundedString(
    providerSubscriptionRef,
    'providerSubscriptionRef',
    MAX_PROVIDER_REF_LENGTH,
    providerKey,
  );
}

export function validateCreateSubscriptionSessionRequest(
  request: CreateSubscriptionSessionRequest,
  port?: Pick<SubscriptionProviderPort, 'providerKey' | 'capabilities'>,
): void {
  const providerKey = port?.providerKey;

  if (!Number.isSafeInteger(request.amountMinor) || request.amountMinor <= 0) {
    throw new PaymentConfigError(
      'Invalid amountMinor: must be a positive safe integer in minor units',
      { providerKey, correlationId: request.correlationId },
    );
  }

  if (!isSupportedPaymentCurrency(request.currency)) {
    throw new PaymentUnsupportedCapabilityError(
      `Unsupported payment currency "${String(request.currency)}"`,
      { providerKey, correlationId: request.correlationId },
    );
  }

  assertNonEmptyBoundedString(
    request.idempotencyKey,
    'idempotencyKey',
    MAX_IDEMPOTENCY_KEY_LENGTH,
    providerKey,
  );
  assertValidRedirectUrl(request.returnUrl, 'returnUrl', providerKey);
  assertValidRedirectUrl(request.cancelUrl, 'cancelUrl', providerKey);
  assertValidOptionalCorrelationId(request.correlationId, providerKey);

  if (port) {
    if (!port.capabilities.supportedCurrencies.includes(request.currency)) {
      throw new PaymentUnsupportedCapabilityError(
        `Provider "${port.providerKey}" does not support currency "${request.currency}"`,
        { providerKey: port.providerKey, correlationId: request.correlationId },
      );
    }
    if (!port.capabilities.supportedBillingIntervals.includes(request.billingInterval)) {
      throw new PaymentUnsupportedCapabilityError(
        `Provider "${port.providerKey}" does not support billing interval "${request.billingInterval}"`,
        { providerKey: port.providerKey, correlationId: request.correlationId },
      );
    }
  }
}

export function validateCancelSubscriptionRequest(
  request: CancelSubscriptionRequest,
  port?: Pick<SubscriptionProviderPort, 'providerKey' | 'capabilities'>,
): void {
  const providerKey = port?.providerKey;

  validateProviderSubscriptionRef(request.providerSubscriptionRef, providerKey);
  assertNonEmptyBoundedString(
    request.idempotencyKey,
    'idempotencyKey',
    MAX_IDEMPOTENCY_KEY_LENGTH,
    providerKey,
  );
  assertValidOptionalCorrelationId(request.correlationId, providerKey);

  if (port) {
    if (request.cancelAtPeriodEnd && !port.capabilities.supportsCancelAtPeriodEnd) {
      throw new PaymentUnsupportedCapabilityError(
        `Provider "${port.providerKey}" does not support cancelAtPeriodEnd`,
        { providerKey: port.providerKey, correlationId: request.correlationId },
      );
    }
    if (!request.cancelAtPeriodEnd && !port.capabilities.supportsImmediateCancel) {
      throw new PaymentUnsupportedCapabilityError(
        `Provider "${port.providerKey}" does not support immediate cancellation`,
        { providerKey: port.providerKey, correlationId: request.correlationId },
      );
    }
  }
}

export function validateMandatePauseRequest(
  request: MandatePauseRequest,
  port?: Pick<SubscriptionProviderPort, 'providerKey' | 'capabilities'>,
): void {
  const providerKey = port?.providerKey;

  validateProviderSubscriptionRef(request.providerSubscriptionRef, providerKey);
  assertNonEmptyBoundedString(
    request.idempotencyKey,
    'idempotencyKey',
    MAX_IDEMPOTENCY_KEY_LENGTH,
    providerKey,
  );
  if (request.reason !== undefined) {
    assertNonEmptyBoundedString(request.reason, 'reason', MAX_PROVIDER_REF_LENGTH, providerKey);
  }
  assertValidOptionalCorrelationId(request.correlationId, providerKey);

  if (port && !port.capabilities.supportsCustomerMandatePause) {
    throw new PaymentUnsupportedCapabilityError(
      `Provider "${port.providerKey}" does not support mandate pause`,
      { providerKey: port.providerKey, correlationId: request.correlationId },
    );
  }
}

export function validateMandateResumeRequest(
  request: MandateResumeRequest,
  port?: Pick<SubscriptionProviderPort, 'providerKey' | 'capabilities'>,
): void {
  const providerKey = port?.providerKey;

  validateProviderSubscriptionRef(request.providerSubscriptionRef, providerKey);
  assertNonEmptyBoundedString(
    request.idempotencyKey,
    'idempotencyKey',
    MAX_IDEMPOTENCY_KEY_LENGTH,
    providerKey,
  );
  assertValidOptionalCorrelationId(request.correlationId, providerKey);

  if (port && !port.capabilities.supportsCustomerMandatePause) {
    throw new PaymentUnsupportedCapabilityError(
      `Provider "${port.providerKey}" does not support mandate resume`,
      { providerKey: port.providerKey, correlationId: request.correlationId },
    );
  }
}

export function validateRecurringDebitRequest(
  request: RecurringDebitRequest,
  port?: Pick<SubscriptionProviderPort, 'providerKey' | 'capabilities'>,
): void {
  const providerKey = port?.providerKey;

  validateProviderSubscriptionRef(request.providerSubscriptionRef, providerKey);
  if (!Number.isSafeInteger(request.billingCycleNumber) || request.billingCycleNumber < 1) {
    throw new PaymentConfigError(
      'Invalid billingCycleNumber: must be a positive safe integer >= 1',
      { providerKey, correlationId: request.correlationId },
    );
  }
  if (!Number.isSafeInteger(request.amountMinor) || request.amountMinor <= 0) {
    throw new PaymentConfigError(
      'Invalid amountMinor: must be a positive safe integer in minor units',
      { providerKey, correlationId: request.correlationId },
    );
  }
  if (!isSupportedPaymentCurrency(request.currency)) {
    throw new PaymentUnsupportedCapabilityError(
      `Unsupported payment currency "${String(request.currency)}"`,
      { providerKey, correlationId: request.correlationId },
    );
  }
  assertNonEmptyBoundedString(
    request.idempotencyKey,
    'idempotencyKey',
    MAX_IDEMPOTENCY_KEY_LENGTH,
    providerKey,
  );
  assertValidOptionalCorrelationId(request.correlationId, providerKey);

  if (port && !port.capabilities.supportedCurrencies.includes(request.currency)) {
    throw new PaymentUnsupportedCapabilityError(
      `Provider "${port.providerKey}" does not support currency "${request.currency}"`,
      { providerKey: port.providerKey, correlationId: request.correlationId },
    );
  }
}
