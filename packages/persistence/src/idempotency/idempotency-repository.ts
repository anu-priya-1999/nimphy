import type { SqlQueryClient } from '../db/types';
import {
  IdempotencyClaimLostError,
  type IdempotencyClaimInput,
  type IdempotencyClaimResult,
  type IdempotencyCompleteInput,
  type IdempotencyReleaseInput,
  type IdempotencyRepository,
} from './types';

interface IdempotencyRow {
  request_hash: string;
  response_status: number | null;
  response_body: unknown;
}

interface ClaimGenerationRow {
  claim_generation: string | number;
}

function validateLeaseDurationMs(leaseDurationMs: number | undefined): number | null {
  if (leaseDurationMs === undefined) {
    return null;
  }
  if (!Number.isSafeInteger(leaseDurationMs) || leaseDurationMs <= 0) {
    throw new Error('leaseDurationMs must be a positive safe integer');
  }
  return leaseDurationMs;
}

function validateClaimGeneration(claimGeneration: number): number {
  if (!Number.isSafeInteger(claimGeneration) || claimGeneration < 1) {
    throw new Error('claimGeneration must be a positive safe integer');
  }
  return claimGeneration;
}

export class PgIdempotencyRepository implements IdempotencyRepository {
  constructor(private readonly client: SqlQueryClient) {}

  async claim(input: IdempotencyClaimInput): Promise<IdempotencyClaimResult> {
    const leaseMs = validateLeaseDurationMs(input.leaseDurationMs);

    const inserted = await this.client.query<ClaimGenerationRow>(
      `INSERT INTO idempotency_keys (
         key,
         user_id,
         endpoint,
         request_hash,
         claim_generation,
         claimed_at,
         lease_expires_at
       )
       VALUES (
         $1,
         $2,
         $3,
         $4,
         1,
         now(),
         CASE
           WHEN $5::bigint IS NULL THEN NULL
           ELSE now() + ($5::bigint * interval '1 millisecond')
         END
       )
       ON CONFLICT (user_id, endpoint, key) DO NOTHING
       RETURNING claim_generation`,
      [input.key, input.userId, input.endpoint, input.requestHash, leaseMs],
    );

    if (inserted.rows[0]) {
      return leaseMs !== null
        ? { status: 'claimed', claimGeneration: Number(inserted.rows[0].claim_generation) }
        : { status: 'claimed' };
    }

    if (leaseMs !== null) {
      const reclaimed = await this.client.query<ClaimGenerationRow>(
        `UPDATE idempotency_keys
         SET claim_generation = claim_generation + 1,
             claimed_at = now(),
             lease_expires_at = now() + ($5::bigint * interval '1 millisecond')
         WHERE user_id = $1
           AND endpoint = $2
           AND key = $3
           AND request_hash = $4
           AND response_status IS NULL
           AND lease_expires_at IS NOT NULL
           AND lease_expires_at <= now()
         RETURNING claim_generation`,
        [input.userId, input.endpoint, input.key, input.requestHash, leaseMs],
      );

      if (reclaimed.rows[0]) {
        return {
          status: 'claimed',
          claimGeneration: Number(reclaimed.rows[0].claim_generation),
        };
      }
    }

    const existing = await this.client.query<IdempotencyRow>(
      `SELECT request_hash, response_status, response_body
       FROM idempotency_keys
       WHERE user_id = $1 AND endpoint = $2 AND key = $3
       LIMIT 1`,
      [input.userId, input.endpoint, input.key],
    );

    const row = existing.rows[0];
    if (!row) {
      // Concurrent release between conflict and select; retry claim once
      const retried = await this.client.query<ClaimGenerationRow>(
        `INSERT INTO idempotency_keys (
           key,
           user_id,
           endpoint,
           request_hash,
           claim_generation,
           claimed_at,
           lease_expires_at
         )
         VALUES (
           $1,
           $2,
           $3,
           $4,
           1,
           now(),
           CASE
             WHEN $5::bigint IS NULL THEN NULL
             ELSE now() + ($5::bigint * interval '1 millisecond')
           END
         )
         ON CONFLICT (user_id, endpoint, key) DO NOTHING
         RETURNING claim_generation`,
        [input.key, input.userId, input.endpoint, input.requestHash, leaseMs],
      );
      if (retried.rows[0]) {
        return leaseMs !== null
          ? { status: 'claimed', claimGeneration: Number(retried.rows[0].claim_generation) }
          : { status: 'claimed' };
      }
      return { status: 'conflict', reason: 'in_progress' };
    }

    if (row.request_hash !== input.requestHash) {
      return { status: 'conflict', reason: 'payload_mismatch' };
    }

    if (row.response_status !== null) {
      return {
        status: 'replay',
        responseStatus: Number(row.response_status),
        responseBody: row.response_body,
      };
    }

    return { status: 'conflict', reason: 'in_progress' };
  }

  async complete(input: IdempotencyCompleteInput): Promise<void> {
    if (input.claimGeneration !== undefined) {
      const claimGeneration = validateClaimGeneration(input.claimGeneration);
      const updated = await this.client.query<{ key: string }>(
        `UPDATE idempotency_keys
         SET response_status = $1, response_body = $2::jsonb
         WHERE user_id = $3
           AND endpoint = $4
           AND key = $5
           AND response_status IS NULL
           AND claim_generation = $6
           AND (lease_expires_at IS NULL OR lease_expires_at > now())
         RETURNING key`,
        [
          input.responseStatus,
          JSON.stringify(input.responseBody),
          input.userId,
          input.endpoint,
          input.key,
          claimGeneration,
        ],
      );
      if (!updated.rows[0]) {
        throw new IdempotencyClaimLostError();
      }
      return;
    }

    await this.client.query(
      `UPDATE idempotency_keys
       SET response_status = $1, response_body = $2::jsonb
       WHERE user_id = $3 AND endpoint = $4 AND key = $5`,
      [
        input.responseStatus,
        JSON.stringify(input.responseBody),
        input.userId,
        input.endpoint,
        input.key,
      ],
    );
  }

  async release(input: IdempotencyReleaseInput): Promise<void> {
    if (input.claimGeneration !== undefined) {
      const claimGeneration = validateClaimGeneration(input.claimGeneration);
      await this.client.query(
        `DELETE FROM idempotency_keys
         WHERE user_id = $1
           AND endpoint = $2
           AND key = $3
           AND response_status IS NULL
           AND claim_generation = $4`,
        [input.userId, input.endpoint, input.key, claimGeneration],
      );
      return;
    }

    await this.client.query(
      `DELETE FROM idempotency_keys
       WHERE user_id = $1 AND endpoint = $2 AND key = $3 AND response_status IS NULL`,
      [input.userId, input.endpoint, input.key],
    );
  }
}

export function createPgIdempotencyRepository(client: SqlQueryClient): IdempotencyRepository {
  return new PgIdempotencyRepository(client);
}
