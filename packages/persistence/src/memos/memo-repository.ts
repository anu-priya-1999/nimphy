import {
  parseCaseId,
  parseMemoId,
  parseRevisionId,
  parseRunId,
  parseUserId,
  type MemoId,
  type RunId,
  type UserId,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  AiInvocationOutcome,
  AiInvocationRecord,
  InsertMemoInput,
  MemoRecord,
  MemoRepository,
  MemoValidationStatus,
  MemoWithRunContext,
  RecordAiInvocationInput,
} from './types';

interface MemoRow {
  id: string;
  run_id: string;
  content: Record<string, unknown>;
  prompt_version: string;
  model_id: string;
  validation_status: string;
  created_at: Date | string;
}

interface MemoJoinedRow extends MemoRow {
  case_id: string;
  revision_id: string;
}

interface AiInvocationRow {
  id: string;
  memo_id: string | null;
  user_id: string | null;
  model_id: string;
  prompt_version: string;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_micros: string | number | null;
  latency_ms: number | null;
  outcome: string;
  created_at: Date | string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toValidationStatus(value: string): MemoValidationStatus {
  if (value !== 'passed' && value !== 'failed') {
    throw new Error(`Invalid memo validation_status "${value}"`);
  }
  return value;
}

function toOutcome(value: string): AiInvocationOutcome {
  if (value !== 'ok' && value !== 'rejected' && value !== 'error' && value !== 'budget_blocked') {
    throw new Error(`Invalid ai_invocations outcome "${value}"`);
  }
  return value;
}

function mapMemoRow(row: MemoRow): MemoRecord {
  return {
    id: parseMemoId(row.id),
    runId: parseRunId(row.run_id),
    content: row.content,
    promptVersion: row.prompt_version,
    modelId: row.model_id,
    validationStatus: toValidationStatus(row.validation_status),
    createdAt: toDate(row.created_at),
  };
}

function mapAiInvocationRow(row: AiInvocationRow): AiInvocationRecord {
  const costMicros =
    row.cost_micros === null
      ? null
      : typeof row.cost_micros === 'number'
        ? row.cost_micros
        : Number(row.cost_micros);

  return {
    id: row.id,
    memoId: row.memo_id === null ? null : parseMemoId(row.memo_id),
    userId: row.user_id === null ? null : parseUserId(row.user_id),
    modelId: row.model_id,
    promptVersion: row.prompt_version,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    costMicros,
    latencyMs: row.latency_ms,
    outcome: toOutcome(row.outcome),
    createdAt: toDate(row.created_at),
  };
}

export class PgMemoRepository implements MemoRepository {
  private readonly client: SqlQueryClient;

  constructor(client: SqlQueryClient) {
    this.client = client;
  }

  async insertMemo(input: InsertMemoInput): Promise<MemoRecord> {
    const result = await this.client.query<MemoRow>(
      `INSERT INTO public.memos (
         run_id,
         content,
         prompt_version,
         model_id,
         validation_status
       )
       VALUES ($1, $2::jsonb, $3, $4, $5)
       RETURNING id, run_id, content, prompt_version, model_id, validation_status, created_at`,
      [
        input.runId,
        JSON.stringify(input.content),
        input.promptVersion,
        input.modelId,
        input.validationStatus,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert memo row');
    }
    return mapMemoRow(row);
  }

  async getMemoByIdForUser(input: {
    readonly memoId: MemoId;
    readonly userId: UserId;
  }): Promise<MemoWithRunContext | null> {
    const result = await this.client.query<MemoJoinedRow>(
      `SELECT
         m.id,
         m.run_id,
         m.content,
         m.prompt_version,
         m.model_id,
         m.validation_status,
         m.created_at,
         cr.revision_id,
         rev.case_id
       FROM public.memos m
       INNER JOIN public.calculation_runs cr ON cr.id = m.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE m.id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'`,
      [input.memoId, input.userId],
    );
    const row = result.rows[0];
    if (!row) {
      return null;
    }
    return {
      memo: mapMemoRow(row),
      caseId: parseCaseId(row.case_id),
      revisionId: parseRevisionId(row.revision_id),
    };
  }

  async getLatestMemoForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
  }): Promise<MemoRecord | null> {
    const result = await this.client.query<MemoRow>(
      `SELECT
         m.id,
         m.run_id,
         m.content,
         m.prompt_version,
         m.model_id,
         m.validation_status,
         m.created_at
       FROM public.memos m
       INNER JOIN public.calculation_runs cr ON cr.id = m.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE m.run_id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
       ORDER BY m.created_at DESC, m.id DESC
       LIMIT 1`,
      [input.runId, input.userId],
    );
    const row = result.rows[0];
    return row ? mapMemoRow(row) : null;
  }

  async recordAiInvocation(input: RecordAiInvocationInput): Promise<AiInvocationRecord> {
    const result = await this.client.query<AiInvocationRow>(
      `INSERT INTO public.ai_invocations (
         memo_id,
         user_id,
         model_id,
         prompt_version,
         input_tokens,
         output_tokens,
         cost_micros,
         latency_ms,
         outcome
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING
         id,
         memo_id,
         user_id,
         model_id,
         prompt_version,
         input_tokens,
         output_tokens,
         cost_micros,
         latency_ms,
         outcome,
         created_at`,
      [
        input.memoId ?? null,
        input.userId ?? null,
        input.modelId,
        input.promptVersion,
        input.inputTokens ?? null,
        input.outputTokens ?? null,
        input.costMicros ?? null,
        input.latencyMs ?? null,
        input.outcome,
      ],
    );
    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to insert ai_invocations row');
    }
    return mapAiInvocationRow(row);
  }

  async countUserAiInvocationsSince(input: {
    readonly userId: UserId;
    readonly since: Date;
  }): Promise<number> {
    const result = await this.client.query<{ readonly total: string }>(
      `SELECT count(*)::text AS total
       FROM public.ai_invocations
       WHERE user_id = $1
         AND created_at >= $2`,
      [input.userId, input.since.toISOString()],
    );
    return Number(result.rows[0]?.total ?? '0');
  }

  async acquireUserAiBudgetLock(userId: UserId): Promise<void> {
    await this.client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
      `ai_budget:${userId}`,
    ]);
  }

  async countUserAiInvocationsAndInFlightSince(input: {
    readonly userId: UserId;
    readonly since: Date;
    readonly endpoint: string;
    readonly excludeIdempotencyKey: string;
  }): Promise<number> {
    const result = await this.client.query<{ readonly total: string }>(
      `SELECT (
         (
           SELECT count(*)
           FROM public.ai_invocations
           WHERE user_id = $1
             AND created_at >= $2
         ) + (
           SELECT count(*)
           FROM public.idempotency_keys
           WHERE user_id = $1
             AND endpoint = $3
             AND response_status IS NULL
             AND key <> $4
             AND claimed_at >= $2::timestamptz
             AND (
               (lease_expires_at IS NOT NULL AND lease_expires_at > now())
               OR (
                 lease_expires_at IS NULL
                 AND created_at >= now() - interval '15 minutes'
               )
             )
         )
       )::text AS total`,
      [input.userId, input.since.toISOString(), input.endpoint, input.excludeIdempotencyKey],
    );
    return Number(result.rows[0]?.total ?? '0');
  }
}

export function createPgMemoRepository(pool: DatabasePool): PgMemoRepository {
  return new PgMemoRepository(pool);
}

export function createPgMemoRepositoryForTransaction(client: SqlQueryClient): PgMemoRepository {
  return new PgMemoRepository(client);
}
