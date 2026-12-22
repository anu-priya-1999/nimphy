import { DomainError, redactString } from '@nimphy/domain';

export type PaymentErrorCode = 'PAYMENT_CONFIG_ERROR';

/**
 * Base typed error for payment-provider and configuration failures (M-07).
 * All error messages are scrubbed through `redactString` to prevent secret leakage.
 */
export class PaymentError extends DomainError {
  constructor(message: string, code: PaymentErrorCode, details?: Record<string, unknown>) {
    super(redactString(message), code, details);
    this.name = 'PaymentError';
  }
}

export class PaymentConfigError extends PaymentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'PAYMENT_CONFIG_ERROR', details);
    this.name = 'PaymentConfigError';
  }
}
