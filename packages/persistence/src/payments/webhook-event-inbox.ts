import {
  parseRecurringPaymentId,
  parseSubscriptionId,
  parseWebhookEventId,
  type WebhookEventId,
} from '@nimphy/domain';
import type { SqlQueryClient } from '../db/types';
import type {
  ClaimWebhookEventInput,
  ClaimWebhookEventResult,
  PaymentEventProcessingStatus,
  PersistWebhookEventInput,
  PersistWebhookEventResult,
  WebhookEventRecord,
} from './types';

interface WebhookEventRow {
  id: string;
  provider_key: string;
  provider_event_id: string;
  event_type: string;
  subscription_id: string | null;
  recurring_payment_id: string | null;
  summary: Record<string, unknown>;
  raw_body: Record<string, unknown> | null;
  raw_body_redacted_at: Date | string | null;
  processing_status: PaymentEventProcessingStatus;
  outcome_reason: string | null;
  attempt_count: number;
  next_retry_at: Date | string | null;
  last_error_code: string | null;
  last_error_at: Date | string | null;
  received_at: Date | string;
  processed_at: Date | string | null;
}

interface ClaimRow {
  id: string;
  attempt_count: number;
  processing_status: PaymentEventProcessingStatus;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : toDate(value);
}

function mapWebhookEventRow(row: WebhookEventRow): WebhookEventRecord {
  return {
    id: parseWebhookEventId(row.id),
    providerKey: row.provider_key,
    providerEventId: row.provider_event_id,
    eventType: row.event_type,
    subscriptionId: row.subscription_id === null ? null : parseSubscriptionId(row.subscription_id),
    recurringPaymentId:
      row.recurring_payment_id === null ? null : parseRecurringPaymentId(row.recurring_payment_id),
    summary: row.summary,
    rawBody: row.raw_body,
    rawBodyRedactedAt: toNullableDate(row.raw_body_redacted_at),
    processingStatus: row.processing_status,
    outcomeReason: row.outcome_reason,
    attemptCount: Number(row.attempt_count),
    nextRetryAt: toNullableDate(row.next_retry_at),
    lastErrorCode: row.last_error_code,
    lastErrorAt: toNullableDate(row.last_error_at),
    receivedAt: toDate(row.received_at),
    processedAt: toNullableDate(row.processed_at),
  };
}

const WEBHOOK_EVENT_COLUMNS = `
  id, provider_key, provider_event_id, event_type,
  subscription_id, recurring_payment_id, summary, raw_body, raw_body_redacted_at,
  processing_status, outcome_reason, attempt_count, next_retry_at,
  last_error_code, last_error_at, received_at, processed_at
`;

/**
 * Persists a verified provider webhook event into the generalized provider-scoped
 * inbox with duplicate-delivery protection on `(provider_key, provider_event_id)`.
 */
export async function persistWebhookEvent(
  client: SqlQueryClient,
  input: PersistWebhookEventInput,
): Promise<PersistWebhookEventResult> {
  const leaseSeconds = Math.max(1, Math.trunc(input.initialLeaseSeconds ?? 60));

  const inserted = await client.query<WebhookEventRow>(
    `INSERT INTO webhook_events (
       provider_key, provider_event_id, event_type,
       subscription_id, recurring_payment_id,
       summary, raw_body, processing_status, attempt_count, next_retry_at
     )
     VALUES (
       $1, $2, $3, $4, $5,
       $6::jsonb, $7::jsonb, 'RECEIVED', 1, now() + make_interval(secs => $8)
     )
     ON CONFLICT (provider_key, provider_event_id) DO NOTHING
     RETURNING ${WEBHOOK_EVENT_COLUMNS}`,
    [
      input.providerKey,
      input.providerEventId,
      input.eventType,
      input.subscriptionId ?? null,
      input.recurringPaymentId ?? null,
      JSON.stringify(input.summary),
      input.rawBody ? JSON.stringify(input.rawBody) : null,
      leaseSeconds,
    ],
  );

  const row = inserted.rows[0];
  if (row) {
    return {
      inserted: true,
      event: mapWebhookEventRow(row),
    };
  }

  const existing = await client.query<WebhookEventRow>(
    `SELECT ${WEBHOOK_EVENT_COLUMNS}
     FROM webhook_events
     WHERE provider_key = $1 AND provider_event_id = $2
     LIMIT 1`,
    [input.providerKey, input.providerEventId],
  );

  if (!existing.rows[0]) {
    throw new Error(
      `Webhook event conflict without readable row for (${input.providerKey}, ${input.providerEventId})`,
    );
  }

  return {
    inserted: false,
    existing: mapWebhookEventRow(existing.rows[0]),
  };
}

/**
 * Atomically claims a due generalized webhook event by acquiring a time-bounded
 * lease and incrementing `attempt_count` before processing.
 */
export async function claimWebhookEventForProcessing(
  client: SqlQueryClient,
  input: ClaimWebhookEventInput,
): Promise<ClaimWebhookEventResult> {
  const res = await client.query<ClaimRow>(
    `UPDATE webhook_events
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
    eventId: parseWebhookEventId(row.id),
    attemptCount: Number(row.attempt_count),
    processingStatus: row.processing_status,
  };
}

/**
 * Selects due generalized webhook event IDs using `FOR UPDATE SKIP LOCKED`.
 */
export async function fetchDueWebhookEventIds(
  client: SqlQueryClient,
  limit: number = 50,
): Promise<readonly WebhookEventId[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));
  const res = await client.query<{ id: string }>(
    `SELECT id
       FROM webhook_events
      WHERE processing_status IN ('RECEIVED', 'FAILED_RETRYABLE')
        AND (next_retry_at IS NULL OR next_retry_at <= now())
      ORDER BY next_retry_at ASC NULLS FIRST, received_at ASC
      LIMIT $1
      FOR UPDATE SKIP LOCKED`,
    [safeLimit],
  );

  return res.rows.map((row) => parseWebhookEventId(row.id));
}

/**
 * One-way redaction of `webhook_events.raw_body` preserving `summary` and lifecycle metadata.
 */
export async function redactWebhookEventRawBody(
  client: SqlQueryClient,
  eventId: WebhookEventId,
): Promise<boolean> {
  const res = await client.query(
    `UPDATE webhook_events
        SET raw_body = NULL,
            raw_body_redacted_at = now()
      WHERE id = $1
        AND raw_body IS NOT NULL
        AND raw_body_redacted_at IS NULL`,
    [eventId],
  );

  return (res.rowCount ?? 0) > 0;
}
