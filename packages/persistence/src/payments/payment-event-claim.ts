import { parsePaymentEventId, type PaymentEventId } from '@nimphy/domain';
import type { SqlQueryClient } from '../db/types';
import type {
  ClaimPaymentEventInput,
  ClaimPaymentEventResult,
  PaymentEventProcessingStatus,
} from './types';

interface ClaimRow {
  id: string;
  attempt_count: number;
  processing_status: PaymentEventProcessingStatus;
}

/**
 * Atomically claims a due payment event by acquiring a time-bounded lease and
 * incrementing `attempt_count` before processing (doc 08 §5.4).
 *
 * Returns `claimed: false` when another worker holds an active lease or the
 * event is already in a final state.
 */
export async function claimPaymentEventForProcessing(
  client: SqlQueryClient,
  input: ClaimPaymentEventInput,
): Promise<ClaimPaymentEventResult> {
  const res = await client.query<ClaimRow>(
    `UPDATE payment_events
        SET attempt_count = attempt_count + 1,
            next_retry_at = now() + make_interval(secs => $2),
            processing_status = CASE
              WHEN attempt_count + 1 > $3 THEN 'FAILED_TERMINAL'
              ELSE processing_status
            END
      WHERE id = $1
        AND processing_status IN ('RECEIVED', 'FAILED_RETRYABLE')
        AND (next_retry_at IS NULL OR next_retry_at <= now())
      RETURNING id, attempt_count, processing_status`,
    [input.eventId, input.nextRetryDelaySeconds, input.maxAttempts],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      claimed: false,
      eventId: input.eventId,
      attemptCount: null,
      processingStatus: null,
    };
  }

  return {
    claimed: true,
    eventId: parsePaymentEventId(row.id),
    attemptCount: Number(row.attempt_count),
    processingStatus: row.processing_status,
  };
}

/**
 * Selects due payment event IDs using `FOR UPDATE SKIP LOCKED` for the
 * webhook retry sweeper (doc 08 §5.7, ADR-019).
 */
export async function fetchDuePaymentEventIds(
  client: SqlQueryClient,
  limit: number = 50,
): Promise<readonly PaymentEventId[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const res = await client.query<{ id: string }>(
    `SELECT id
       FROM payment_events
      WHERE processing_status IN ('RECEIVED', 'FAILED_RETRYABLE')
        AND (next_retry_at IS NULL OR next_retry_at <= now())
      ORDER BY next_retry_at ASC NULLS FIRST, received_at ASC
      LIMIT $1
      FOR UPDATE SKIP LOCKED`,
    [safeLimit],
  );

  return res.rows.map((row) => parsePaymentEventId(row.id));
}
