import {
  parseCaseId,
  parseDossierId,
  parseMemoId,
  parseRevisionId,
  parseRunId,
  type DossierId,
  type RunId,
  type UserId,
} from '@nimphy/domain';
import { withTransaction } from '../db/transaction';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  CreateDossierSnapshotInput,
  CreateOrReuseDossierSnapshotInput,
  CreateOrReuseDossierSnapshotResult,
  DossierFormat,
  DossierRecord,
  DossierRepository,
  DossierWithRunContext,
} from './types';

interface DossierRow {
  id: string;
  run_id: string;
  memo_id: string | null;
  version: number;
  format: string;
  content_hash: string;
  storage_key: string | null;
  created_at: Date | string;
}

interface DossierJoinedRow extends DossierRow {
  case_id: string;
  revision_id: string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toDossierFormat(value: string): DossierFormat {
  if (value !== 'markdown' && value !== 'pdf') {
    throw new Error(`Invalid dossier format "${value}"`);
  }
  return value;
}

function mapDossierRow(row: DossierRow): DossierRecord {
  return {
    id: parseDossierId(row.id),
    runId: parseRunId(row.run_id),
    memoId: row.memo_id === null ? null : parseMemoId(row.memo_id),
    version: Number(row.version),
    format: toDossierFormat(row.format),
    contentHash: row.content_hash,
    storageKey: row.storage_key,
    createdAt: toDate(row.created_at),
  };
}

function buildDossierLockKey(runId: RunId, format: DossierFormat): string {
  return `dossier:${runId}:${format}`;
}

export class PgDossierRepository implements DossierRepository {
  private readonly client: SqlQueryClient;
  private readonly pool: DatabasePool | null;

  constructor(client: SqlQueryClient, pool: DatabasePool | null = null) {
    this.client = client;
    this.pool = pool;
  }

  private async runInTx<R>(fn: (txClient: SqlQueryClient) => Promise<R>): Promise<R> {
    if (this.pool !== null) {
      return withTransaction(this.pool, fn);
    }
    return fn(this.client);
  }

  async createDossierSnapshot(input: CreateDossierSnapshotInput): Promise<DossierRecord> {
    return this.runInTx(async (txClient) => {
      await txClient.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        buildDossierLockKey(input.runId, input.format),
      ]);

      const nextVersionRes = await txClient.query<{ next_version: number }>(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
         FROM public.dossiers
         WHERE run_id = $1
           AND format = $2`,
        [input.runId, input.format],
      );
      const nextVersion = Number(nextVersionRes.rows[0]?.next_version ?? 1);

      const inserted = await txClient.query<DossierRow>(
        `INSERT INTO public.dossiers (
           run_id,
           memo_id,
           version,
           format,
           content_hash,
           storage_key
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, run_id, memo_id, version, format, content_hash, storage_key, created_at`,
        [
          input.runId,
          input.memoId ?? null,
          nextVersion,
          input.format,
          input.contentHash,
          input.storageKey ?? null,
        ],
      );

      const row = inserted.rows[0];
      if (!row) {
        throw new Error('Failed to insert dossier snapshot row');
      }
      return mapDossierRow(row);
    });
  }

  async createOrReuseDossierSnapshotForUser(
    input: CreateOrReuseDossierSnapshotInput,
  ): Promise<CreateOrReuseDossierSnapshotResult | null> {
    return this.runInTx(async (txClient) => {
      await txClient.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        buildDossierLockKey(input.runId, input.format),
      ]);

      const ownershipRes = await txClient.query<{ id: string }>(
        `SELECT cr.id
         FROM public.calculation_runs cr
         INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
         INNER JOIN public.business_cases bc ON bc.id = rev.case_id
         WHERE cr.id = $1
           AND bc.user_id = $2
           AND bc.status <> 'pending_deletion'
         LIMIT 1`,
        [input.runId, input.userId],
      );

      if (!ownershipRes.rows[0]) {
        return null;
      }

      const latestRes = await txClient.query<DossierRow>(
        `SELECT
           d.id,
           d.run_id,
           d.memo_id,
           d.version,
           d.format,
           d.content_hash,
           d.storage_key,
           d.created_at
         FROM public.dossiers d
         WHERE d.run_id = $1
           AND d.format = $2
         ORDER BY d.version DESC
         LIMIT 1`,
        [input.runId, input.format],
      );

      const latestRow = latestRes.rows[0];
      const requestedMemoId = input.memoId ?? null;
      const requestedStorageKey = input.storageKey ?? null;

      if (
        latestRow &&
        latestRow.content_hash === input.contentHash &&
        latestRow.memo_id === requestedMemoId &&
        latestRow.storage_key === requestedStorageKey
      ) {
        return {
          dossier: mapDossierRow(latestRow),
          created: false,
        };
      }

      const nextVersion = latestRow ? Number(latestRow.version) + 1 : 1;

      const inserted = await txClient.query<DossierRow>(
        `INSERT INTO public.dossiers (
           run_id,
           memo_id,
           version,
           format,
           content_hash,
           storage_key
         )
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, run_id, memo_id, version, format, content_hash, storage_key, created_at`,
        [
          input.runId,
          requestedMemoId,
          nextVersion,
          input.format,
          input.contentHash,
          requestedStorageKey,
        ],
      );

      const insertedRow = inserted.rows[0];
      if (!insertedRow) {
        throw new Error('Failed to insert dossier snapshot row');
      }

      return {
        dossier: mapDossierRow(insertedRow),
        created: true,
      };
    });
  }

  async getDossierByIdForUser(input: {
    readonly dossierId: DossierId;
    readonly userId: UserId;
  }): Promise<DossierWithRunContext | null> {
    const result = await this.client.query<DossierJoinedRow>(
      `SELECT
         d.id,
         d.run_id,
         d.memo_id,
         d.version,
         d.format,
         d.content_hash,
         d.storage_key,
         d.created_at,
         cr.revision_id,
         rev.case_id
       FROM public.dossiers d
       INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE d.id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
       LIMIT 1`,
      [input.dossierId, input.userId],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      dossier: mapDossierRow(row),
      caseId: parseCaseId(row.case_id),
      revisionId: parseRevisionId(row.revision_id),
    };
  }

  async listDossiersForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
    readonly format?: DossierFormat;
  }): Promise<readonly DossierRecord[]> {
    const params: unknown[] = [input.runId, input.userId];
    const formatClause = input.format !== undefined ? 'AND d.format = $3' : '';
    if (input.format !== undefined) {
      params.push(input.format);
    }

    const result = await this.client.query<DossierRow>(
      `SELECT
         d.id,
         d.run_id,
         d.memo_id,
         d.version,
         d.format,
         d.content_hash,
         d.storage_key,
         d.created_at
       FROM public.dossiers d
       INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE d.run_id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
         ${formatClause}
       ORDER BY d.version DESC, d.created_at DESC, d.id DESC`,
      params,
    );

    return result.rows.map(mapDossierRow);
  }

  async getLatestDossierForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
    readonly format?: DossierFormat;
  }): Promise<DossierRecord | null> {
    const params: unknown[] = [input.runId, input.userId];
    const formatClause = input.format !== undefined ? 'AND d.format = $3' : '';
    if (input.format !== undefined) {
      params.push(input.format);
    }

    const result = await this.client.query<DossierRow>(
      `SELECT
         d.id,
         d.run_id,
         d.memo_id,
         d.version,
         d.format,
         d.content_hash,
         d.storage_key,
         d.created_at
       FROM public.dossiers d
       INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE d.run_id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
         ${formatClause}
       ORDER BY d.version DESC, d.created_at DESC, d.id DESC
       LIMIT 1`,
      params,
    );

    const row = result.rows[0];
    return row ? mapDossierRow(row) : null;
  }
}

export function createPgDossierRepository(pool: DatabasePool): PgDossierRepository {
  return new PgDossierRepository(pool, pool);
}

export function createPgDossierRepositoryForTransaction(
  client: SqlQueryClient,
): PgDossierRepository {
  return new PgDossierRepository(client, null);
}
