import type { PaymentEventId } from '@nimphy/domain';

export type PaymentEventProcessingStatus =
  | 'RECEIVED'
  | 'FAILED_RETRYABLE'
  | 'PROCESSED'
  | 'IGNORED'
  | 'REJECTED'
  | 'FAILED_TERMINAL';

export interface ClaimPaymentEventInput {
  readonly eventId: PaymentEventId;
  readonly nextRetryDelaySeconds: number;
  readonly maxAttempts: number;
}

export interface ClaimPaymentEventResult {
  readonly claimed: boolean;
  readonly eventId: PaymentEventId;
  readonly attemptCount: number | null;
  readonly processingStatus: PaymentEventProcessingStatus | null;
}
