import { randomUUID } from 'node:crypto';
import {
  parseCaseId,
  parseDossierId,
  parseMemoId,
  parseRevisionId,
  parseRunId,
  parseUserId,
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
  CreateOrReusePdfDossierWithArtifactsInput,
  CreateOrReusePdfDossierWithArtifactsResult,
  DossierArtifactKind,
  DossierArtifactRecord,
  DossierFormat,
  DossierRecord,
  DossierRepository,
  DossierUploadIntentRecord,
  DossierUploadIntentStatus,
  DossierWithRunContext,
  PreparePdfUploadIntentInput,
  PreparePdfUploadIntentResult,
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

interface DossierArtifactRow {
  id: string;
  dossier_id: string;
  artifact_kind: string;
  object_key: string;
  sha256_hash: string;
  byte_length: string | number;
  content_type: string;
  schema_version: string | null;
  renderer_version: string | null;
  font_bundle_version: string | null;
  created_at: Date | string;
}

interface DossierUploadIntentRow {
  id: string;
  run_id: string;
  user_id: string;
  case_id: string;
  target_dossier_id: string;
  canonical_object_key: string;
  canonical_sha256_hash: string;
  pdf_object_key: string;
  pdf_sha256_hash: string;
  logical_pdf_hash: string;
  status: string;
  dossier_id: string | null;
  last_error: string | null;
  lease_expires_at: Date | string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapArtifactRow(row: DossierArtifactRow): DossierArtifactRecord {
  if (row.artifact_kind !== 'canonical_document' && row.artifact_kind !== 'pdf') {
    throw new Error(`Invalid dossier artifact kind "${row.artifact_kind}"`);
  }
  return {
    id: row.id,
    dossierId: parseDossierId(row.dossier_id),
    artifactKind: row.artifact_kind as DossierArtifactKind,
    objectKey: row.object_key,
    sha256Hash: row.sha256_hash,
    byteLength: Number(row.byte_length),
    contentType: row.content_type,
    schemaVersion: row.schema_version,
    rendererVersion: row.renderer_version,
    fontBundleVersion: row.font_bundle_version,
    createdAt: toDate(row.created_at),
  };
}

function mapUploadIntentRow(row: DossierUploadIntentRow): DossierUploadIntentRecord {
  return {
    id: row.id,
    runId: parseRunId(row.run_id),
    userId: parseUserId(row.user_id),
    caseId: parseCaseId(row.case_id),
    targetDossierId: parseDossierId(row.target_dossier_id),
    canonicalObjectKey: row.canonical_object_key,
    canonicalSha256Hash: row.canonical_sha256_hash,
    pdfObjectKey: row.pdf_object_key,
    pdfSha256Hash: row.pdf_sha256_hash,
    logicalPdfHash: row.logical_pdf_hash,
    status: row.status as DossierUploadIntentStatus,
    dossierId: row.dossier_id === null ? null : parseDossierId(row.dossier_id),
    lastError: row.last_error,
    leaseExpiresAt: toDate(row.lease_expires_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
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

  async preparePdfUploadIntent(
    input: PreparePdfUploadIntentInput,
  ): Promise<PreparePdfUploadIntentResult | null> {
    const leaseSeconds = Math.max(30, input.leaseSeconds ?? 300);
    const requestedMemoId = input.memoId ?? null;

    return this.runInTx(async (txClient) => {
      await txClient.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        buildDossierLockKey(input.runId, 'pdf'),
      ]);

      const ownershipRes = await txClient.query<{ case_id: string }>(
        `SELECT rev.case_id
         FROM public.calculation_runs cr
         INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
         INNER JOIN public.business_cases bc ON bc.id = rev.case_id
         WHERE cr.id = $1
           AND bc.user_id = $2
           AND rev.case_id = $3
           AND bc.status <> 'pending_deletion'
         LIMIT 1`,
        [input.runId, input.userId, input.caseId],
      );

      if (!ownershipRes.rows[0]) {
        return null;
      }

      const latestRes = await txClient.query<DossierRow>(
        `SELECT id, run_id, memo_id, version, format, content_hash, storage_key, created_at
         FROM public.dossiers
         WHERE run_id = $1
           AND format = 'pdf'
         ORDER BY version DESC
         LIMIT 1`,
        [input.runId],
      );

      const latestRow = latestRes.rows[0];
      if (
        latestRow &&
        latestRow.content_hash === input.logicalPdfHash &&
        latestRow.memo_id === requestedMemoId
      ) {
        const existingArtifactsRes = await txClient.query<DossierArtifactRow>(
          `SELECT id, dossier_id, artifact_kind, object_key, sha256_hash, byte_length,
                  content_type, schema_version, renderer_version, font_bundle_version, created_at
           FROM public.dossier_artifacts
           WHERE dossier_id = $1
           ORDER BY artifact_kind ASC`,
          [latestRow.id],
        );

        if (existingArtifactsRes.rows.length === 2) {
          return {
            kind: 'existing_dossier',
            dossier: mapDossierRow(latestRow),
            artifacts: existingArtifactsRes.rows.map(mapArtifactRow),
          };
        }
      }

      const existingIntentRes = await txClient.query<DossierUploadIntentRow>(
        `SELECT id, run_id, user_id, case_id, target_dossier_id,
                canonical_object_key, canonical_sha256_hash,
                pdf_object_key, pdf_sha256_hash, logical_pdf_hash, status,
                dossier_id, last_error, lease_expires_at, created_at, updated_at
         FROM public.dossier_upload_intents
         WHERE run_id = $1
           AND user_id = $2
           AND case_id = $3
           AND logical_pdf_hash = $4
           AND canonical_sha256_hash = $5
           AND pdf_sha256_hash = $6
           AND status IN ('uploading', 'failed')
         ORDER BY created_at DESC
         LIMIT 1
         FOR UPDATE`,
        [
          input.runId,
          input.userId,
          input.caseId,
          input.logicalPdfHash,
          input.canonicalSha256Hash,
          input.pdfSha256Hash,
        ],
      );

      const existingIntent = existingIntentRes.rows[0];
      if (existingIntent) {
        const refreshedRes = await txClient.query<DossierUploadIntentRow>(
          `UPDATE public.dossier_upload_intents
           SET status = 'uploading',
               last_error = NULL,
               lease_expires_at = now() + make_interval(secs => $2),
               updated_at = now()
           WHERE id = $1
           RETURNING id, run_id, user_id, case_id, target_dossier_id,
                     canonical_object_key, canonical_sha256_hash,
                     pdf_object_key, pdf_sha256_hash, logical_pdf_hash, status,
                     dossier_id, last_error, lease_expires_at, created_at, updated_at`,
          [existingIntent.id, leaseSeconds],
        );
        const refreshedRow = refreshedRes.rows[0];
        if (!refreshedRow) {
          throw new Error('Failed to refresh existing dossier upload intent');
        }
        return {
          kind: 'upload_intent',
          intent: mapUploadIntentRow(refreshedRow),
          reusedIntent: true,
        };
      }

      const targetDossierId = parseDossierId(randomUUID());
      const derivedKeys = input.deriveObjectKeys(targetDossierId);

      const res = await txClient.query<DossierUploadIntentRow>(
        `INSERT INTO public.dossier_upload_intents (
           run_id,
           user_id,
           case_id,
           target_dossier_id,
           canonical_object_key,
           canonical_sha256_hash,
           pdf_object_key,
           pdf_sha256_hash,
           logical_pdf_hash,
           status,
           lease_expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'uploading', now() + make_interval(secs => $10))
         RETURNING id, run_id, user_id, case_id, target_dossier_id,
                   canonical_object_key, canonical_sha256_hash,
                   pdf_object_key, pdf_sha256_hash, logical_pdf_hash, status,
                   dossier_id, last_error, lease_expires_at, created_at, updated_at`,
        [
          input.runId,
          input.userId,
          input.caseId,
          targetDossierId,
          derivedKeys.canonicalObjectKey,
          input.canonicalSha256Hash,
          derivedKeys.pdfObjectKey,
          input.pdfSha256Hash,
          input.logicalPdfHash,
          leaseSeconds,
        ],
      );
      const row = res.rows[0];
      if (!row) {
        throw new Error('Failed to insert dossier upload intent');
      }
      return {
        kind: 'upload_intent',
        intent: mapUploadIntentRow(row),
        reusedIntent: false,
      };
    });
  }

  async markUploadIntentFailed(input: {
    readonly intentId: string;
    readonly error: string;
  }): Promise<void> {
    await this.client.query(
      `UPDATE public.dossier_upload_intents
       SET status = 'failed',
           last_error = left($2, 500),
           updated_at = now()
       WHERE id = $1
         AND status = 'uploading'`,
      [input.intentId, input.error],
    );
  }

  async listRecoverableUploadIntents(limit = 50): Promise<readonly DossierUploadIntentRecord[]> {
    const res = await this.client.query<DossierUploadIntentRow>(
      `SELECT id, run_id, user_id, case_id, target_dossier_id,
              canonical_object_key, canonical_sha256_hash,
              pdf_object_key, pdf_sha256_hash, logical_pdf_hash, status,
              dossier_id, last_error, lease_expires_at, created_at, updated_at
       FROM public.dossier_upload_intents
       WHERE status = 'failed'
          OR (status = 'uploading' AND lease_expires_at <= now())
       ORDER BY created_at ASC
       LIMIT $1`,
      [Math.max(1, Math.min(limit, 200))],
    );
    return res.rows.map(mapUploadIntentRow);
  }

  async isObjectKeyReferenced(objectKey: string): Promise<boolean> {
    const res = await this.client.query<{ is_referenced: boolean }>(
      `SELECT (
         EXISTS (
           SELECT 1 FROM public.dossier_artifacts WHERE object_key = $1
         )
         OR EXISTS (
           SELECT 1 FROM public.dossiers WHERE storage_key = $1
         )
         OR EXISTS (
           SELECT 1 FROM public.dossier_upload_intents
           WHERE (canonical_object_key = $1 OR pdf_object_key = $1)
             AND status IN ('uploading', 'completed')
             AND (status = 'completed' OR lease_expires_at > now())
         )
       ) AS is_referenced`,
      [objectKey],
    );
    return Boolean(res.rows[0]?.is_referenced);
  }

  async markUploadIntentOrphanCleaned(intentId: string): Promise<void> {
    await this.client.query(
      `UPDATE public.dossier_upload_intents
       SET status = 'orphaned_cleaned',
           updated_at = now()
       WHERE id = $1
         AND status IN ('failed', 'uploading')`,
      [intentId],
    );
  }

  async createOrReusePdfDossierWithArtifactsForUser(
    input: CreateOrReusePdfDossierWithArtifactsInput,
  ): Promise<CreateOrReusePdfDossierWithArtifactsResult | null> {
    return this.runInTx(async (txClient) => {
      await txClient.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        buildDossierLockKey(input.runId, 'pdf'),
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

      const requestedMemoId = input.memoId ?? null;
      const latestRes = await txClient.query<DossierRow>(
        `SELECT id, run_id, memo_id, version, format, content_hash, storage_key, created_at
         FROM public.dossiers
         WHERE run_id = $1
           AND format = 'pdf'
         ORDER BY version DESC
         LIMIT 1`,
        [input.runId],
      );

      const latestRow = latestRes.rows[0];
      if (
        latestRow &&
        latestRow.content_hash === input.logicalPdfHash &&
        latestRow.memo_id === requestedMemoId
      ) {
        const existingArtifactsRes = await txClient.query<DossierArtifactRow>(
          `SELECT id, dossier_id, artifact_kind, object_key, sha256_hash, byte_length,
                  content_type, schema_version, renderer_version, font_bundle_version, created_at
           FROM public.dossier_artifacts
           WHERE dossier_id = $1
           ORDER BY artifact_kind ASC`,
          [latestRow.id],
        );

        if (input.uploadIntentId) {
          await txClient.query(
            `UPDATE public.dossier_upload_intents
             SET status = CASE WHEN target_dossier_id = $2 THEN 'completed' ELSE 'failed' END,
                 dossier_id = $2,
                 last_error = CASE WHEN target_dossier_id = $2 THEN NULL ELSE 'Superseded by concurrent dossier version' END,
                 updated_at = now()
             WHERE id = $1`,
            [input.uploadIntentId, latestRow.id],
          );
        }

        return {
          dossier: mapDossierRow(latestRow),
          artifacts: existingArtifactsRes.rows.map(mapArtifactRow),
          created: false,
        };
      }

      let dossierIdToInsert = input.targetDossierId;
      if (!dossierIdToInsert && input.uploadIntentId) {
        const intentRes = await txClient.query<{ target_dossier_id: string }>(
          `SELECT target_dossier_id FROM public.dossier_upload_intents WHERE id = $1 LIMIT 1`,
          [input.uploadIntentId],
        );
        if (intentRes.rows[0]?.target_dossier_id) {
          dossierIdToInsert = parseDossierId(intentRes.rows[0].target_dossier_id);
        }
      }
      const resolvedDossierId = dossierIdToInsert ?? parseDossierId(randomUUID());

      const nextVersion = latestRow ? Number(latestRow.version) + 1 : 1;
      const insertedDossier = await txClient.query<DossierRow>(
        `INSERT INTO public.dossiers (
           id,
           run_id,
           memo_id,
           version,
           format,
           content_hash,
           storage_key
         )
         VALUES ($1, $2, $3, $4, 'pdf', $5, NULL)
         RETURNING id, run_id, memo_id, version, format, content_hash, storage_key, created_at`,
        [resolvedDossierId, input.runId, requestedMemoId, nextVersion, input.logicalPdfHash],
      );

      const dossierRow = insertedDossier.rows[0];
      if (!dossierRow) {
        throw new Error('Failed to insert PDF dossier snapshot row');
      }

      const insertedCanonical = await txClient.query<DossierArtifactRow>(
        `INSERT INTO public.dossier_artifacts (
           dossier_id,
           artifact_kind,
           object_key,
           sha256_hash,
           byte_length,
           content_type,
           schema_version,
           renderer_version,
           font_bundle_version
         )
         VALUES ($1, 'canonical_document', $2, $3, $4, $5, $6, NULL, NULL)
         RETURNING id, dossier_id, artifact_kind, object_key, sha256_hash, byte_length,
                   content_type, schema_version, renderer_version, font_bundle_version, created_at`,
        [
          dossierRow.id,
          input.canonicalArtifact.objectKey,
          input.canonicalArtifact.sha256Hash,
          input.canonicalArtifact.byteLength,
          input.canonicalArtifact.contentType,
          input.canonicalArtifact.schemaVersion,
        ],
      );

      const insertedPdf = await txClient.query<DossierArtifactRow>(
        `INSERT INTO public.dossier_artifacts (
           dossier_id,
           artifact_kind,
           object_key,
           sha256_hash,
           byte_length,
           content_type,
           schema_version,
           renderer_version,
           font_bundle_version
         )
         VALUES ($1, 'pdf', $2, $3, $4, $5, NULL, $6, $7)
         RETURNING id, dossier_id, artifact_kind, object_key, sha256_hash, byte_length,
                   content_type, schema_version, renderer_version, font_bundle_version, created_at`,
        [
          dossierRow.id,
          input.pdfArtifact.objectKey,
          input.pdfArtifact.sha256Hash,
          input.pdfArtifact.byteLength,
          input.pdfArtifact.contentType,
          input.pdfArtifact.rendererVersion,
          input.pdfArtifact.fontBundleVersion,
        ],
      );

      if (input.uploadIntentId) {
        await txClient.query(
          `UPDATE public.dossier_upload_intents
           SET status = 'completed',
               dossier_id = $2,
               last_error = NULL,
               updated_at = now()
           WHERE id = $1`,
          [input.uploadIntentId, dossierRow.id],
        );
      }

      const artifacts = [insertedCanonical.rows[0]!, insertedPdf.rows[0]!].map(mapArtifactRow);
      return {
        dossier: mapDossierRow(dossierRow),
        artifacts,
        created: true,
      };
    });
  }

  async listArtifactsForDossierForUser(input: {
    readonly dossierId: DossierId;
    readonly userId: UserId;
  }): Promise<readonly DossierArtifactRecord[]> {
    const res = await this.client.query<DossierArtifactRow>(
      `SELECT da.id, da.dossier_id, da.artifact_kind, da.object_key, da.sha256_hash,
              da.byte_length, da.content_type, da.schema_version, da.renderer_version,
              da.font_bundle_version, da.created_at
       FROM public.dossier_artifacts da
       INNER JOIN public.dossiers d ON d.id = da.dossier_id
       INNER JOIN public.calculation_runs cr ON cr.id = d.run_id
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       WHERE da.dossier_id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
       ORDER BY da.artifact_kind ASC`,
      [input.dossierId, input.userId],
    );
    return res.rows.map(mapArtifactRow);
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
