import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
} from '@nimphy/payments';
import { CASHFREE_PROVIDER_KEY } from './config';
import type { CashfreeErrorPayload } from './types';

export interface MapCashfreeHttpErrorInput {
  readonly status: number;
  readonly payload: unknown;
  readonly operation: string;
  readonly correlationId?: string;
}

const UNSUPPORTED_CAPABILITY_CODES = new Set([
  'feature_not_enabled',
  'payment_method_not_enabled',
  'subscription_not_enabled',
  'afa_not_enabled',
  'upi_autopay_not_enabled',
]);

function extractCashfreeErrorPayload(payload: unknown): CashfreeErrorPayload {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return {};
  }
  const record = payload as Record<string, unknown>;
  return {
    message: typeof record.message === 'string' ? record.message : undefined,
    code: typeof record.code === 'string' ? record.code : undefined,
    type: typeof record.type === 'string' ? record.type : undefined,
  };
}

function scrubCashfreeSecrets(text: string): string {
  return text.replace(/cfsk_[A-Za-z0-9_-]+/g, '[REDACTED]');
}

/**
 * Classifies Cashfree HTTP error responses into Nimphy's sanitized
 * `PaymentError` hierarchy without exposing secrets or sensitive raw payloads.
 */
export function mapCashfreeHttpError(input: MapCashfreeHttpErrorInput): Error {
  const parsed = extractCashfreeErrorPayload(input.payload);
  const providerCode = parsed.code?.trim().toLowerCase();
  const providerMessage = scrubCashfreeSecrets(parsed.message?.trim() || `HTTP ${input.status}`);
  const details: Record<string, unknown> = {
    httpStatus: input.status,
    operation: input.operation,
    ...(parsed.code ? { providerCode: parsed.code } : {}),
    ...(parsed.type ? { providerType: parsed.type } : {}),
  };

  if (input.status === 401 || input.status === 403) {
    return new PaymentProviderAuthError(
      `Cashfree authentication failed during ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        details,
      },
    );
  }

  if (input.status === 409) {
    return new PaymentIdempotencyConflictError(
      `Cashfree idempotency/resource conflict during ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        details,
      },
    );
  }

  if (input.status === 400 || input.status === 422) {
    if (providerCode && UNSUPPORTED_CAPABILITY_CODES.has(providerCode)) {
      return new PaymentUnsupportedCapabilityError(
        `Cashfree account capability not enabled for ${input.operation}: ${providerMessage}`,
        {
          providerKey: CASHFREE_PROVIDER_KEY,
          correlationId: input.correlationId,
          details,
        },
      );
    }

    if (providerCode === 'invalid_request' || providerCode === 'request_invalid') {
      return new PaymentProviderRejectedError(
        `Cashfree validation rejected ${input.operation}: ${providerMessage}`,
        {
          providerKey: CASHFREE_PROVIDER_KEY,
          correlationId: input.correlationId,
          details,
        },
      );
    }

    return new PaymentProviderRejectedError(
      `Cashfree rejected ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        details,
      },
    );
  }

  if (input.status === 404) {
    return new PaymentProviderRejectedError(
      `Cashfree resource not found during ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        details,
      },
    );
  }

  if (
    input.status === 429 ||
    input.status === 500 ||
    input.status === 502 ||
    input.status === 503 ||
    input.status === 504 ||
    input.status >= 500
  ) {
    return new PaymentProviderUnavailableError(
      `Cashfree temporarily unavailable during ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        retryable: true,
        details,
      },
    );
  }

  if (input.status < 200 || input.status >= 300) {
    return new PaymentProviderRejectedError(
      `Cashfree request failed during ${input.operation}: ${providerMessage}`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId: input.correlationId,
        details,
      },
    );
  }

  return new PaymentProviderResponseInvalidError(
    `Unexpected Cashfree response state during ${input.operation}`,
    {
      providerKey: CASHFREE_PROVIDER_KEY,
      correlationId: input.correlationId,
      details,
    },
  );
}

export function isCashfreePlanAlreadyExistsError(status: number, payload: unknown): boolean {
  if (status === 409) {
    return true;
  }
  const parsed = extractCashfreeErrorPayload(payload);
  const code = parsed.code?.trim().toLowerCase();
  return code === 'plan_already_exists' || code === 'duplicate_plan_id';
}

export function assertValidCashfreeRecord(
  payload: unknown,
  operation: string,
  correlationId?: string,
): Record<string, unknown> {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new PaymentProviderResponseInvalidError(
      `Cashfree ${operation} returned a non-object JSON payload`,
      {
        providerKey: CASHFREE_PROVIDER_KEY,
        correlationId,
      },
    );
  }
  return payload as Record<string, unknown>;
}

export function assertValidCustomerPhone(phone: string | undefined): string {
  const value = phone?.trim();
  if (!value || !/^\+?\d{10,15}$/.test(value)) {
    throw new PaymentConfigError(
      'Cashfree subscription creation requires a valid customer phone number (10-15 digits)',
      { providerKey: CASHFREE_PROVIDER_KEY },
    );
  }
  return value;
}
