import type { UserId } from '@nimphy/domain';

export type IdempotencyClaimResult =
  | { readonly status: 'claimed'; readonly claimGeneration?: number }
  | {
      readonly status: 'replay';
      readonly responseStatus: number;
      readonly responseBody: unknown;
    }
  | { readonly status: 'conflict'; readonly reason: 'payload_mismatch' | 'in_progress' };

export interface IdempotencyClaimInput {
  readonly userId: UserId;
  readonly endpoint: string;
  readonly key: string;
  readonly requestHash: string;
  readonly leaseDurationMs?: number;
}

export interface IdempotencyCompleteInput {
  readonly userId: UserId;
  readonly endpoint: string;
  readonly key: string;
  readonly responseStatus: number;
  readonly responseBody: unknown;
  readonly claimGeneration?: number;
}

export interface IdempotencyReleaseInput {
  readonly userId: UserId;
  readonly endpoint: string;
  readonly key: string;
  readonly claimGeneration?: number;
}

export class IdempotencyClaimLostError extends Error {
  constructor(message = 'Idempotency claim expired or was superseded') {
    super(message);
    this.name = 'IdempotencyClaimLostError';
  }
}

export interface IdempotencyRepository {
  claim(input: IdempotencyClaimInput): Promise<IdempotencyClaimResult>;
  complete(input: IdempotencyCompleteInput): Promise<void>;
  release(input: IdempotencyReleaseInput): Promise<void>;
}
