import { parseCaseId, type CaseId } from '@nimphy/domain';
import type { SqlQueryClient } from '../db/types';

export interface PurgeCaseResult {
  readonly purged: boolean;
  readonly notFound: boolean;
}

export interface ExternalObjectDeleter {
  deleteObjectIdempotent(objectKey: string): Promise<{ readonly deleted: boolean }>;
}

export interface PurgeCaseWithArtifactsResult {
  readonly purged: boolean;
  readonly notFound: boolean;
  readonly deletedObjects: number;
  readonly failedObjects: number;
  readonly lastError?: string;
}

export interface PurgeSweepResult {
  readonly processedCases: number;
  readonly purgedCases: number;
  readonly failedCases: number;
}

interface PreparePurgeTaskRow {
  object_key: string;
  artifact_kind: string;
  status: string;
  attempts: number;
}

interface PendingDeletionCaseRow {
  case_id: string;
  deletion_requested_at: Date | string | null;
}

function sanitizePurgeError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  return msg.slice(0, 500);
}

/**
 * Phase 2 purge of a `pending_deletion` business case via `nimphy_purge_business_case`.
 * Must be executed by a connection/client running under the `nimphy_purge` role.
 * Cascades to `case_revisions`, `evidence_items`, `calculation_runs`, `memos`,
 * `dossiers`, and `dossier_artifacts` (after external objects are deleted).
 */
export async function purgePendingBusinessCase(
  purgeClient: SqlQueryClient,
  caseId: CaseId,
): Promise<PurgeCaseResult> {
  try {
    await purgeClient.query('SELECT nimphy_purge_business_case($1);', [caseId]);
    return { purged: true, notFound: false };
  } catch (error) {
    const pgCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
    if (pgCode === 'P0002') {
      return { purged: false, notFound: true };
    }
    throw error;
  }
}

/**
 * Durable, crash-recoverable Phase 2 purge for a `pending_deletion` business case
 * that may own external dossier/PDF objects in S3/RustFS.
 *
 * 1. Calls `nimphy_prepare_case_purge` to durably record deletion intent in
 *    `case_purge_jobs` + `case_purge_object_tasks` BEFORE deleting metadata.
 * 2. Deletes each pending/failed external object idempotently via `storage`.
 * 3. Records per-object success/failure in `case_purge_object_tasks`.
 * 4. Only calls `nimphy_purge_business_case` once all external object tasks are `deleted`.
 * 5. On external deletion failure, records `purge_attempts` + `purge_last_error` in
 *    `case_purge_jobs` (never mutating immutable `dossiers`/`dossier_artifacts`).
 */
export async function purgePendingBusinessCaseWithArtifacts(
  purgeClient: SqlQueryClient,
  storage: ExternalObjectDeleter,
  caseId: CaseId,
): Promise<PurgeCaseWithArtifactsResult> {
  let tasks: PreparePurgeTaskRow[];
  try {
    const prepRes = await purgeClient.query<PreparePurgeTaskRow>(
      'SELECT object_key, artifact_kind, status, attempts FROM nimphy_prepare_case_purge($1);',
      [caseId],
    );
    tasks = prepRes.rows;
  } catch (error) {
    const pgCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : undefined;
    if (pgCode === 'P0002') {
      return { purged: false, notFound: true, deletedObjects: 0, failedObjects: 0 };
    }
    throw error;
  }

  let deletedObjects = 0;
  let failedObjects = 0;
  let lastError: string | undefined;

  for (const task of tasks) {
    try {
      await storage.deleteObjectIdempotent(task.object_key);
      await purgeClient.query('SELECT nimphy_record_case_purge_task_result($1, $2, true, NULL);', [
        caseId,
        task.object_key,
      ]);
      deletedObjects++;
    } catch (error) {
      const errMsg = sanitizePurgeError(error);
      lastError = errMsg;
      failedObjects++;
      await purgeClient.query('SELECT nimphy_record_case_purge_task_result($1, $2, false, $3);', [
        caseId,
        task.object_key,
        errMsg,
      ]);
    }
  }

  if (failedObjects > 0) {
    const summaryError = lastError ?? `${failedObjects} external object deletion(s) failed`;
    await purgeClient.query('SELECT nimphy_record_case_purge_failure($1, $2);', [
      caseId,
      summaryError,
    ]);
    return {
      purged: false,
      notFound: false,
      deletedObjects,
      failedObjects,
      lastError: summaryError,
    };
  }

  const dbPurge = await purgePendingBusinessCase(purgeClient, caseId);
  return {
    purged: dbPurge.purged,
    notFound: dbPurge.notFound,
    deletedObjects,
    failedObjects: 0,
  };
}

/**
 * Sweeps `pending_deletion` business cases under the `nimphy_purge` role,
 * retrying any incomplete external-object deletions before cascading PostgreSQL rows.
 */
export async function runPendingCasePurgeSweep(
  purgeClient: SqlQueryClient,
  storage: ExternalObjectDeleter,
  limit = 50,
): Promise<PurgeSweepResult> {
  const listRes = await purgeClient.query<PendingDeletionCaseRow>(
    'SELECT case_id, deletion_requested_at FROM nimphy_list_pending_deletion_cases($1);',
    [limit],
  );

  let purgedCases = 0;
  let failedCases = 0;

  for (const row of listRes.rows) {
    const caseId = parseCaseId(row.case_id);
    const result = await purgePendingBusinessCaseWithArtifacts(purgeClient, storage, caseId);
    if (result.purged) {
      purgedCases++;
    } else if (!result.notFound) {
      failedCases++;
    }
  }

  return {
    processedCases: listRes.rows.length,
    purgedCases,
    failedCases,
  };
}
