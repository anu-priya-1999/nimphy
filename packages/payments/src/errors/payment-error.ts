import { DomainError, redactString, redactValue } from '@nimphy/domain';

export type PaymentErrorCode =
  | 'PAYMENT_CONFIG_ERROR'
  | 'PAYMENT_PROVIDER_AUTH_ERROR'
  | 'PAYMENT_PROVIDER_UNAVAILABLE'
  | 'PAYMENT_PROVIDER_REJECTED'
  | 'PAYMENT_PROVIDER_RESPONSE_INVALID'
  | 'PAYMENT_UNSUPPORTED_CAPABILITY'
  | 'PAYMENT_WEBHOOK_SIGNATURE_INVALID'
  | 'PAYMENT_IDEMPOTENCY_CONFLICT';

export interface PaymentErrorOptions {
  readonly retryable?: boolean;
  readonly providerKey?: string;
  readonly correlationId?: string;
  readonly details?: Record<string, unknown>;
}

const DEFAULT_RETRYABLE_CODES: ReadonlySet<PaymentErrorCode> = new Set([
  'PAYMENT_PROVIDER_UNAVAILABLE',
]);

function sanitizeErrorDetails(
  details: Record<string, unknown> | undefined,
  providerKey: string | undefined,
  correlationId: string | undefined,
): Record<string, unknown> | undefined {
  const merged: Record<string, unknown> = details ? { ...details } : {};
  if (providerKey !== undefined) {
    merged.providerKey = providerKey;
  }
  if (correlationId !== undefined) {
    merged.correlationId = correlationId;
  }
  if (Object.keys(merged).length === 0) {
    return undefined;
  }
  const redacted = redactValue(merged);
  return typeof redacted === 'object' && redacted !== null && !Array.isArray(redacted)
    ? (redacted as Record<string, unknown>)
    : undefined;
}

function isPaymentErrorOptions(
  value: Record<string, unknown> | PaymentErrorOptions | undefined,
): value is PaymentErrorOptions {
  return (
    value !== undefined &&
    ('retryable' in value ||
      'providerKey' in value ||
      'correlationId' in value ||
      'details' in value)
  );
}

/**
 * Base typed error for payment-provider and configuration failures (M-07).
 * All error messages and details are scrubbed through `@nimphy/domain` redaction
 * helpers to prevent secret or credential leakage.
 */
export class PaymentError extends DomainError {
  readonly retryable: boolean;
  readonly providerKey: string | undefined;
  readonly correlationId: string | undefined;

  constructor(
    message: string,
    code: PaymentErrorCode,
    detailsOrOptions?: Record<string, unknown> | PaymentErrorOptions,
  ) {
    const options: PaymentErrorOptions = isPaymentErrorOptions(detailsOrOptions)
      ? detailsOrOptions
      : { details: detailsOrOptions };

    const retryable = options.retryable ?? DEFAULT_RETRYABLE_CODES.has(code);
    const sanitizedDetails = sanitizeErrorDetails(
      options.details,
      options.providerKey,
      options.correlationId,
    );

    super(redactString(message), code, sanitizedDetails);
    this.name = 'PaymentError';
    this.retryable = retryable;
    this.providerKey = options.providerKey;
    this.correlationId = options.correlationId;
  }
}

export class PaymentConfigError extends PaymentError {
  constructor(message: string, detailsOrOptions?: Record<string, unknown> | PaymentErrorOptions) {
    const options: PaymentErrorOptions = isPaymentErrorOptions(detailsOrOptions)
      ? { ...detailsOrOptions, retryable: false }
      : { details: detailsOrOptions, retryable: false };
    super(message, 'PAYMENT_CONFIG_ERROR', options);
    this.name = 'PaymentConfigError';
  }
}

export class PaymentProviderAuthError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_PROVIDER_AUTH_ERROR', { ...options, retryable: false });
    this.name = 'PaymentProviderAuthError';
  }
}

export class PaymentProviderUnavailableError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_PROVIDER_UNAVAILABLE', {
      ...options,
      retryable: options?.retryable ?? true,
    });
    this.name = 'PaymentProviderUnavailableError';
  }
}

export class PaymentProviderRejectedError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_PROVIDER_REJECTED', { ...options, retryable: false });
    this.name = 'PaymentProviderRejectedError';
  }
}

export class PaymentProviderResponseInvalidError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_PROVIDER_RESPONSE_INVALID', { ...options, retryable: false });
    this.name = 'PaymentProviderResponseInvalidError';
  }
}

export class PaymentUnsupportedCapabilityError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_UNSUPPORTED_CAPABILITY', { ...options, retryable: false });
    this.name = 'PaymentUnsupportedCapabilityError';
  }
}

export class PaymentWebhookSignatureError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_WEBHOOK_SIGNATURE_INVALID', { ...options, retryable: false });
    this.name = 'PaymentWebhookSignatureError';
  }
}

export class PaymentIdempotencyConflictError extends PaymentError {
  constructor(message: string, options?: PaymentErrorOptions) {
    super(message, 'PAYMENT_IDEMPOTENCY_CONFLICT', { ...options, retryable: false });
    this.name = 'PaymentIdempotencyConflictError';
  }
}

export function isRetryablePaymentError(error: unknown): boolean {
  return error instanceof PaymentError && error.retryable;
}
