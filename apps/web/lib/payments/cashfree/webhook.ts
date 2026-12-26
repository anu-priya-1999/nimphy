import {
  PaymentProviderResponseInvalidError,
  type NormalizedProviderEventKind,
  type NormalizedSubscriptionWebhookEvent,
} from '@nimphy/payments';
import { verifyHmacSha256WebhookSignature } from '../upi-webhook-signature';
import { inrMajorToPaise } from './amount';
import { CASHFREE_PROVIDER_KEY } from './config';
import { CASHFREE_WEBHOOK_EVENT_TYPES, type CashfreeWebhookEventType } from './types';

export interface VerifyCashfreeWebhookSignatureInput {
  readonly rawBody: Uint8Array | string;
  readonly signature: string | null | undefined;
  readonly timestamp: string | null | undefined;
  readonly secretKey: string;
  readonly maxTimestampSkewSeconds?: number;
  readonly nowMs?: number;
  readonly correlationId?: string;
}

/**
 * Verifies Cashfree's subscription webhook signature using the documented
 * `x-webhook-timestamp` + exact unmodified `rawBody` HMAC-SHA256 Base64 scheme.
 */
export function verifyCashfreeWebhookSignature(input: VerifyCashfreeWebhookSignatureInput): void {
  verifyHmacSha256WebhookSignature({
    rawBody: input.rawBody,
    signature: input.signature,
    timestamp: input.timestamp,
    prefixTimestamp: true,
    encoding: 'base64',
    secret: input.secretKey,
    providerKey: CASHFREE_PROVIDER_KEY,
    maxTimestampSkewSeconds: input.maxTimestampSkewSeconds,
    nowMs: input.nowMs,
    correlationId: input.correlationId,
  });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(record: Record<string, unknown> | null, key: string): string | null {
  if (!record) {
    return null;
  }
  const value = record[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function isCashfreeWebhookEventType(value: string): value is CashfreeWebhookEventType {
  return (CASHFREE_WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}

function mapStatusChangedEventKind(
  subscriptionStatus: string | null,
  correlationId?: string,
): NormalizedProviderEventKind {
  switch (subscriptionStatus?.toUpperCase()) {
    case 'ACTIVE':
      return 'subscription.activated';
    case 'PAUSED':
    case 'CUSTOMER_PAUSED':
    case 'ON_HOLD':
      return 'mandate.paused';
    case 'CUSTOMER_CANCELLED':
      return 'mandate.revoked';
    case 'CANCELLED':
      return 'subscription.cancelled';
    case 'COMPLETED':
    case 'EXPIRED':
    case 'LINK_EXPIRED':
      return 'subscription.expired';
    default:
      throw new PaymentProviderResponseInvalidError(
        `Unsupported Cashfree SUBSCRIPTION_STATUS_CHANGED status "${String(subscriptionStatus)}"`,
        { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
      );
  }
}

function mapAuthStatusEventKind(
  authStatus: string | null,
  correlationId?: string,
): NormalizedProviderEventKind {
  switch (authStatus?.toUpperCase()) {
    case 'ACTIVE':
    case 'SUCCESS':
    case 'AUTHORIZED':
      return 'mandate.authorized';
    case 'FAILED':
    case 'REJECTED':
    case 'CANCELLED':
    case 'EXPIRED':
      return 'mandate.revoked';
    default:
      throw new PaymentProviderResponseInvalidError(
        `Unsupported Cashfree SUBSCRIPTION_AUTH_STATUS value "${String(authStatus)}"`,
        { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
      );
  }
}

/**
 * Normalizes a verified Cashfree subscription webhook payload into Nimphy's
 * provider-neutral `NormalizedSubscriptionWebhookEvent` envelope.
 *
 * Call `verifyCashfreeWebhookSignature` on the unmodified raw request body
 * before invoking this parser.
 */
export function normalizeCashfreeWebhookEvent(
  rawBody: Uint8Array | string,
  correlationId?: string,
): NormalizedSubscriptionWebhookEvent {
  const rawText = typeof rawBody === 'string' ? rawBody : Buffer.from(rawBody).toString('utf8');

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new PaymentProviderResponseInvalidError('Cashfree webhook body is not valid JSON', {
      providerKey: CASHFREE_PROVIDER_KEY,
      correlationId,
    });
  }

  const root = asRecord(parsed);
  if (!root) {
    throw new PaymentProviderResponseInvalidError(
      'Cashfree webhook payload must be a JSON object',
      { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
    );
  }

  const rawEventType = readString(root, 'type');
  if (!rawEventType || !isCashfreeWebhookEventType(rawEventType)) {
    throw new PaymentProviderResponseInvalidError(
      `Unsupported Cashfree webhook event type "${String(rawEventType)}"`,
      { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
    );
  }

  const occurredAtIso = readString(root, 'event_time');
  if (!occurredAtIso || !Number.isFinite(Date.parse(occurredAtIso))) {
    throw new PaymentProviderResponseInvalidError(
      'Cashfree webhook payload missing valid event_time',
      { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
    );
  }

  const data = asRecord(root.data);
  if (!data) {
    throw new PaymentProviderResponseInvalidError('Cashfree webhook payload missing data object', {
      providerKey: CASHFREE_PROVIDER_KEY,
      correlationId,
    });
  }

  const subscriptionDetails = asRecord(data.subscription_details);
  const planDetails = asRecord(data.plan_details);
  const paymentDetails = asRecord(data.payment_details);
  const authDetails = asRecord(data.authorization_details);
  const refundDetails = asRecord(data.refund_details);
  const failureDetails = asRecord(data.failure_details);

  const providerSubscriptionRef =
    readString(subscriptionDetails, 'subscription_id') ?? readString(data, 'subscription_id');

  const providerPaymentRef =
    readString(paymentDetails, 'cf_payment_id') ??
    readString(paymentDetails, 'payment_id') ??
    readString(refundDetails, 'cf_payment_id') ??
    readString(refundDetails, 'payment_id') ??
    readString(data, 'cf_payment_id') ??
    readString(data, 'payment_id');

  const providerRefundRef =
    readString(refundDetails, 'cf_refund_id') ??
    readString(refundDetails, 'refund_id') ??
    readString(data, 'cf_refund_id') ??
    readString(data, 'refund_id');

  if (
    !providerSubscriptionRef &&
    !(rawEventType === 'SUBSCRIPTION_REFUND_STATUS' && (providerPaymentRef || providerRefundRef))
  ) {
    throw new PaymentProviderResponseInvalidError(
      'Cashfree webhook payload missing subscription_id',
      { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
    );
  }

  const rawAmount =
    paymentDetails?.payment_amount ??
    refundDetails?.refund_amount ??
    data.payment_amount ??
    data.refund_amount ??
    null;
  const amountMinor =
    typeof rawAmount === 'number' || typeof rawAmount === 'string'
      ? inrMajorToPaise(rawAmount)
      : null;

  const rawCurrency =
    readString(paymentDetails, 'payment_currency') ??
    readString(refundDetails, 'refund_currency') ??
    readString(data, 'payment_currency') ??
    readString(data, 'refund_currency') ??
    readString(planDetails, 'plan_currency') ??
    readString(subscriptionDetails, 'plan_currency');
  if (rawCurrency !== null && rawCurrency !== 'INR') {
    throw new PaymentProviderResponseInvalidError(
      `Unsupported Cashfree webhook currency "${rawCurrency}"`,
      { providerKey: CASHFREE_PROVIDER_KEY, correlationId },
    );
  }
  const currency = rawCurrency === 'INR' || amountMinor !== null ? ('INR' as const) : null;

  const failureCode =
    readString(failureDetails, 'failure_reason') ??
    readString(paymentDetails, 'payment_failure_reason') ??
    readString(paymentDetails, 'failure_reason') ??
    readString(authDetails, 'authorization_failure_reason') ??
    readString(data, 'failure_reason');

  let eventKind: NormalizedProviderEventKind;
  switch (rawEventType) {
    case 'SUBSCRIPTION_AUTH_STATUS': {
      const authStatus =
        readString(authDetails, 'authorization_status') ??
        readString(data, 'authorization_status') ??
        readString(subscriptionDetails, 'subscription_status');
      eventKind = mapAuthStatusEventKind(authStatus, correlationId);
      break;
    }
    case 'SUBSCRIPTION_STATUS_CHANGED': {
      const subStatus =
        readString(subscriptionDetails, 'subscription_status') ??
        readString(data, 'subscription_status');
      eventKind = mapStatusChangedEventKind(subStatus, correlationId);
      break;
    }
    case 'SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED':
      eventKind = 'pre_debit_notification.sent';
      break;
    case 'SUBSCRIPTION_PAYMENT_SUCCESS':
      eventKind = 'payment.succeeded';
      break;
    case 'SUBSCRIPTION_PAYMENT_FAILED':
      eventKind = 'payment.failed';
      break;
    case 'SUBSCRIPTION_PAYMENT_CANCELLED':
      eventKind = 'payment.reversed';
      break;
    case 'SUBSCRIPTION_REFUND_STATUS':
      eventKind = 'payment.refunded';
      break;
  }

  const fallbackEventId = providerRefundRef
    ? `${rawEventType}:${providerSubscriptionRef ?? 'none'}:${providerPaymentRef ?? 'none'}:${providerRefundRef}:${occurredAtIso}`
    : `${rawEventType}:${providerSubscriptionRef ?? 'none'}:${providerPaymentRef ?? 'none'}:${occurredAtIso}`;

  const providerEventId =
    readString(root, 'event_id') ?? readString(data, 'event_id') ?? fallbackEventId;

  return {
    providerKey: CASHFREE_PROVIDER_KEY,
    providerEventId,
    eventKind,
    providerSubscriptionRef,
    providerPaymentRef,
    providerRefundRef,
    amountMinor,
    currency,
    occurredAtIso,
    failureCode,
    rawEventType,
  };
}
