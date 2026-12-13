import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildCanonicalDocumentObjectKey,
  buildPdfObjectKey,
  computeLogicalPdfArtifactHash,
  computeSha256Prefixed,
  type DossierStoragePort,
} from '../../packages/documents/src/index';
import {
  createDatabasePool,
  createPgCaseRepository,
  createPgDossierRepository,
  createPgUserRepository,
  purgePendingBusinessCase,
  purgePendingBusinessCaseWithArtifacts,
  runMigrations,
  runPendingCasePurgeSweep,
} from '../../packages/persistence/src/index';
import { parseRunId } from '../../packages/domain/src/index';
import { createIsolatedTestDb, MIGRATIONS_DIR } from './test-helper';

describe('STEP-023 — Dossier Artifacts Migration 006, Upload Recovery & Durable Purge DB Tests', () => {
  let testDbUrl: string;
  let dropTestDb: () => Promise<void>;
  let pool: Pool;

  beforeAll(async () => {
    const isolated = await createIsolatedTestDb('step023_artifacts');
    testDbUrl = isolated.testDbUrl;
    dropTestDb = isolated.dropTestDb;
    pool = createDatabasePool({ connectionString: testDbUrl });
    await runMigrations(pool, { migrationsDir: MIGRATIONS_DIR });
  });

  afterAll(async () => {
    if (pool) await pool.end();
    if (dropTestDb) await dropTestDb();
  });

  async function seedRunForOwner(suffix: string) {
    const userRepo = createPgUserRepository(pool);
    const caseRepo = createPgCaseRepository(pool);

    const owner = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `clerk|step023-owner-${suffix}`,
      email: `owner-${suffix}@example.com`,
    });
    const otherUser = await userRepo.findOrCreateByIdpSubject({
      idpSubject: `clerk|step023-other-${suffix}`,
      email: `other-${suffix}@example.com`,
    });

    const createdCase = await caseRepo.createCase({
      userId: owner.user.id,
      title: `STEP-023 Case ${suffix}`,
    });
    const savedRev = await caseRepo.saveRevision({
      caseId: createdCase.id,
      userId: owner.user.id,
      inputsSchemaVersion: 1,
      inputs: { listPrice: { value: { amountMinor: 1499, currency: 'USD' } } },
      inputsHash: `sha256:${'a'.repeat(64)}`,
    });

    const rpRes = await pool.query<{ id: string }>(
      `INSERT INTO public.rule_packs (
         pack_key, version, effective_from, content, content_hash,
         source_ref, source_retrieved_at, status, marketplace, format, currency
       ) VALUES (
         $1, '1.0.0', '2026-01-01', '{"royalty": 0.7}'::jsonb, $2,
         'https://example.com/rules', '2026-01-01', 'published', 'TEST_MARKET', 'ebook', 'USD'
       ) RETURNING id`,
      [`TEST_STEP023_PACK_${suffix}`, `sha256:${'b'.repeat(64)}`],
    );
    const rulePackId = rpRes.rows[0]!.id;

    const reqHashChar = suffix === 'versioning' ? 'd' : 'e';
    const runRes = await pool.query<{ id: string }>(
      `INSERT INTO public.calculation_runs (
         revision_id, rule_pack_id, engine_version, request_params_hash,
         scenario_params, results, results_hash, trace
       ) VALUES (
         $1, $2, '1.0.0', $3,
         '{"units": 1000}'::jsonb, '{"ok": true}'::jsonb, $4, '{}'::jsonb
       ) RETURNING id`,
      [savedRev!.id, rulePackId, `sha256:${reqHashChar.repeat(64)}`, `sha256:${'c'.repeat(64)}`],
    );

    return {
      ownerId: owner.user.id,
      otherUserId: otherUser.user.id,
      caseId: createdCase.id,
      runId: parseRunId(runRes.rows[0]!.id),
    };
  }

  it('persists immutable dual artifacts, reuses identical versions, and increments version on change', async () => {
    const fx = await seedRunForOwner('versioning');
    const dossierRepo = createPgDossierRepository(pool);

    const canonicalHash1 = `sha256:${'1'.repeat(64)}`;
    const pdfHash1 = `sha256:${'2'.repeat(64)}`;
    const logicalHash1 = `sha256:${'3'.repeat(64)}`;

    const res1 = await dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: fx.runId,
      userId: fx.ownerId,
      memoId: null,
      logicalPdfHash: logicalHash1,
      canonicalArtifact: {
        objectKey: `dossiers/canonical/v1/${'1'.repeat(64)}.json`,
        sha256Hash: canonicalHash1,
        byteLength: 1024,
        contentType: 'application/json; charset=utf-8',
        schemaVersion: '1.0.0',
      },
      pdfArtifact: {
        objectKey: `dossiers/pdf/v1/${'2'.repeat(64)}.pdf`,
        sha256Hash: pdfHash1,
        byteLength: 4096,
        contentType: 'application/pdf',
        rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
        fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
      },
    });

    expect(res1?.created).toBe(true);
    expect(res1?.dossier.version).toBe(1);
    expect(res1?.artifacts).toHaveLength(2);

    // Identical concurrent/repeated requests reuse version 1 without creating duplicates
    const [reuseA, reuseB] = await Promise.all([
      dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
        runId: fx.runId,
        userId: fx.ownerId,
        memoId: null,
        logicalPdfHash: logicalHash1,
        canonicalArtifact: {
          objectKey: `dossiers/canonical/v1/${'1'.repeat(64)}.json`,
          sha256Hash: canonicalHash1,
          byteLength: 1024,
          contentType: 'application/json; charset=utf-8',
          schemaVersion: '1.0.0',
        },
        pdfArtifact: {
          objectKey: `dossiers/pdf/v1/${'2'.repeat(64)}.pdf`,
          sha256Hash: pdfHash1,
          byteLength: 4096,
          contentType: 'application/pdf',
          rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
          fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
        },
      }),
      dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
        runId: fx.runId,
        userId: fx.ownerId,
        memoId: null,
        logicalPdfHash: logicalHash1,
        canonicalArtifact: {
          objectKey: `dossiers/canonical/v1/${'1'.repeat(64)}.json`,
          sha256Hash: canonicalHash1,
          byteLength: 1024,
          contentType: 'application/json; charset=utf-8',
          schemaVersion: '1.0.0',
        },
        pdfArtifact: {
          objectKey: `dossiers/pdf/v1/${'2'.repeat(64)}.pdf`,
          sha256Hash: pdfHash1,
          byteLength: 4096,
          contentType: 'application/pdf',
          rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
          fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
        },
      }),
    ]);

    expect(reuseA?.created).toBe(false);
    expect(reuseA?.dossier.id).toBe(res1?.dossier.id);
    expect(reuseB?.created).toBe(false);
    expect(reuseB?.dossier.id).toBe(res1?.dossier.id);

    // Non-owner cannot read artifacts
    const otherArtifacts = await dossierRepo.listArtifactsForDossierForUser({
      dossierId: res1!.dossier.id,
      userId: fx.otherUserId,
    });
    expect(otherArtifacts).toHaveLength(0);

    // Changed renderer/content creates version 2
    const res2 = await dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: fx.runId,
      userId: fx.ownerId,
      memoId: null,
      logicalPdfHash: `sha256:${'6'.repeat(64)}`,
      canonicalArtifact: {
        objectKey: `dossiers/canonical/v1/${'4'.repeat(64)}.json`,
        sha256Hash: `sha256:${'4'.repeat(64)}`,
        byteLength: 1028,
        contentType: 'application/json; charset=utf-8',
        schemaVersion: '1.0.0',
      },
      pdfArtifact: {
        objectKey: `dossiers/pdf/v1/${'5'.repeat(64)}.pdf`,
        sha256Hash: `sha256:${'5'.repeat(64)}`,
        byteLength: 4120,
        contentType: 'application/pdf',
        rendererVersion: 'pdfkit@0.21.0/adapter@1.0.1',
        fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
      },
    });
    expect(res2?.created).toBe(true);
    expect(res2?.dossier.version).toBe(2);

    // Immutability trigger blocks UPDATE and direct DELETE on dossier_artifacts
    await expect(
      pool.query(`UPDATE public.dossier_artifacts SET byte_length = 999 WHERE id = $1`, [
        res1!.artifacts[0]!.id,
      ]),
    ).rejects.toThrow(/immutable/i);

    await expect(
      pool.query(`DELETE FROM public.dossier_artifacts WHERE id = $1`, [res1!.artifacts[0]!.id]),
    ).rejects.toThrow(/authorized purge procedure/i);
  });

  it('enforces durable external-object purge before DB cascade and recovers from partial deletion failure', async () => {
    const fx = await seedRunForOwner('purge');
    const caseRepo = createPgCaseRepository(pool);
    const dossierRepo = createPgDossierRepository(pool);

    const canonKey = `dossiers/canonical/v1/${'7'.repeat(64)}.json`;
    const pdfKey = `dossiers/pdf/v1/${'8'.repeat(64)}.pdf`;

    await dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: fx.runId,
      userId: fx.ownerId,
      memoId: null,
      logicalPdfHash: `sha256:${'9'.repeat(64)}`,
      canonicalArtifact: {
        objectKey: canonKey,
        sha256Hash: `sha256:${'7'.repeat(64)}`,
        byteLength: 512,
        contentType: 'application/json; charset=utf-8',
        schemaVersion: '1.0.0',
      },
      pdfArtifact: {
        objectKey: pdfKey,
        sha256Hash: `sha256:${'8'.repeat(64)}`,
        byteLength: 2048,
        contentType: 'application/pdf',
        rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
        fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
      },
    });

    // Phase 1: mark pending_deletion (immediately hidden from user queries)
    await caseRepo.requestCaseDeletion({ caseId: fx.caseId, userId: fx.ownerId });
    expect(
      await caseRepo.getCaseWithLatestRevision({ caseId: fx.caseId, userId: fx.ownerId }),
    ).toBeNull();

    const purgeClient = await pool.connect();
    try {
      await purgeClient.query('SET ROLE nimphy_purge;');

      // Direct DB purge without deleting external objects first MUST fail
      await expect(purgePendingBusinessCase(purgeClient, fx.caseId)).rejects.toThrow(
        /external dossier object/i,
      );

      // Simulate partial deletion: canonical succeeds, pdf fails on first attempt
      const deletedKeys: string[] = [];
      let failPdfDelete = true;
      const flakyStorage: Pick<DossierStoragePort, 'deleteObjectIdempotent'> = {
        async deleteObjectIdempotent(key: string) {
          if (failPdfDelete && key === pdfKey) {
            throw new Error('Simulated S3 timeout during delete');
          }
          deletedKeys.push(key);
          return { objectKey: key, deleted: true };
        },
      };

      const attempt1 = await purgePendingBusinessCaseWithArtifacts(
        purgeClient,
        flakyStorage,
        fx.caseId,
      );
      expect(attempt1.purged).toBe(false);
      expect(attempt1.deletedObjects).toBe(1);
      expect(attempt1.failedObjects).toBe(1);
      expect(attempt1.lastError).toContain('Simulated S3 timeout');
      expect(deletedKeys).toEqual([canonKey]);

      await purgeClient.query('RESET ROLE;');
      const jobAfterFail = await pool.query<{ status: string; purge_attempts: number }>(
        `SELECT status, purge_attempts FROM public.case_purge_jobs WHERE case_id = $1`,
        [fx.caseId],
      );
      expect(jobAfterFail.rows[0]?.status).toBe('failed');
      expect(jobAfterFail.rows[0]?.purge_attempts).toBe(1);

      // Retry via sweeper after storage recovers: only remaining failed object (pdfKey) is retried, then DB cascades
      failPdfDelete = false;
      await purgeClient.query('SET ROLE nimphy_purge;');
      const sweepRes = await runPendingCasePurgeSweep(purgeClient, flakyStorage);
      expect(sweepRes.purgedCases).toBe(1);
      expect(sweepRes.failedCases).toBe(0);
      expect(deletedKeys).toEqual([canonKey, pdfKey]);

      await purgeClient.query('RESET ROLE;');
      const jobAfterSuccess = await pool.query<{ status: string }>(
        `SELECT status FROM public.case_purge_jobs WHERE case_id = $1`,
        [fx.caseId],
      );
      expect(jobAfterSuccess.rows[0]?.status).toBe('completed');

      const remainingDossiers = await pool.query(
        `SELECT 1 FROM public.dossiers WHERE run_id = $1`,
        [fx.runId],
      );
      expect(remainingDossiers.rowCount).toBe(0);
    } finally {
      await purgeClient.query('RESET ROLE;').catch(() => {});
      purgeClient.release();
    }
  });

  it('supports renderer/font upgrade with identical canonical document, crash-retry intent reuse, and safe orphan cleanup', async () => {
    const fx = await seedRunForOwner('renderer_upgrade');
    const dossierRepo = createPgDossierRepository(pool);

    const canonicalBytes = new TextEncoder().encode('{"schemaVersion":"1.0.0","run":"same"}');
    const canonicalHash = computeSha256Prefixed(canonicalBytes);
    const pdfBytesV1 = new TextEncoder().encode('%PDF-1.4\n%renderer-1.0.0\n%%EOF');
    const pdfHashV1 = computeSha256Prefixed(pdfBytesV1);
    const pdfBytesV2 = new TextEncoder().encode('%PDF-1.4\n%renderer-1.0.1\n%%EOF');
    const pdfHashV2 = computeSha256Prefixed(pdfBytesV2);

    const logicalV1 = computeLogicalPdfArtifactHash({
      dossierSchemaVersion: '1.0.0',
      canonicalDocumentHash: canonicalHash,
      rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
      fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
    });
    const logicalV2 = computeLogicalPdfArtifactHash({
      dossierSchemaVersion: '1.0.0',
      canonicalDocumentHash: canonicalHash,
      rendererVersion: 'pdfkit@0.21.0/adapter@1.0.1',
      fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
    });

    // Simulate crash/failure on first attempt for V1, then retry reusing same intent & keys
    const prepV1Initial = await dossierRepo.preparePdfUploadIntent({
      runId: fx.runId,
      userId: fx.ownerId,
      caseId: fx.caseId,
      memoId: null,
      canonicalSha256Hash: canonicalHash,
      pdfSha256Hash: pdfHashV1,
      logicalPdfHash: logicalV1,
      deriveObjectKeys: (targetDossierId) => ({
        canonicalObjectKey: buildCanonicalDocumentObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          canonicalDocumentHash: canonicalHash,
        }),
        pdfObjectKey: buildPdfObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          pdfBytesHash: pdfHashV1,
        }),
      }),
    });
    expect(prepV1Initial?.kind).toBe('upload_intent');
    if (!prepV1Initial || prepV1Initial.kind !== 'upload_intent') {
      throw new Error('Expected upload_intent');
    }
    expect(prepV1Initial.reusedIntent).toBe(false);

    await dossierRepo.markUploadIntentFailed({
      intentId: prepV1Initial.intent.id,
      error: 'Simulated crash before DB commit',
    });

    const prepV1Retry = await dossierRepo.preparePdfUploadIntent({
      runId: fx.runId,
      userId: fx.ownerId,
      caseId: fx.caseId,
      memoId: null,
      canonicalSha256Hash: canonicalHash,
      pdfSha256Hash: pdfHashV1,
      logicalPdfHash: logicalV1,
      deriveObjectKeys: (targetDossierId) => ({
        canonicalObjectKey: buildCanonicalDocumentObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          canonicalDocumentHash: canonicalHash,
        }),
        pdfObjectKey: buildPdfObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          pdfBytesHash: pdfHashV1,
        }),
      }),
    });
    expect(prepV1Retry?.kind).toBe('upload_intent');
    if (!prepV1Retry || prepV1Retry.kind !== 'upload_intent') {
      throw new Error('Expected reused upload_intent');
    }
    expect(prepV1Retry.reusedIntent).toBe(true);
    expect(prepV1Retry.intent.id).toBe(prepV1Initial.intent.id);
    expect(prepV1Retry.intent.targetDossierId).toBe(prepV1Initial.intent.targetDossierId);
    expect(prepV1Retry.intent.canonicalObjectKey).toBe(prepV1Initial.intent.canonicalObjectKey);
    expect(prepV1Retry.intent.pdfObjectKey).toBe(prepV1Initial.intent.pdfObjectKey);

    // Commit Version 1 (renderer 1.0.0)
    const v1 = await dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: fx.runId,
      userId: fx.ownerId,
      memoId: null,
      logicalPdfHash: logicalV1,
      uploadIntentId: prepV1Retry.intent.id,
      targetDossierId: prepV1Retry.intent.targetDossierId,
      canonicalArtifact: {
        objectKey: prepV1Retry.intent.canonicalObjectKey,
        sha256Hash: canonicalHash,
        byteLength: canonicalBytes.byteLength,
        contentType: 'application/json; charset=utf-8',
        schemaVersion: '1.0.0',
      },
      pdfArtifact: {
        objectKey: prepV1Retry.intent.pdfObjectKey,
        sha256Hash: pdfHashV1,
        byteLength: pdfBytesV1.byteLength,
        contentType: 'application/pdf',
        rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
        fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
      },
    });
    expect(v1?.created).toBe(true);
    expect(v1?.dossier.version).toBe(1);
    expect(v1?.dossier.id).toBe(prepV1Retry.intent.targetDossierId);

    // Upgrade renderer to 1.0.1 with the EXACT SAME canonical document (identical bytes & hash)
    const prepV2 = await dossierRepo.preparePdfUploadIntent({
      runId: fx.runId,
      userId: fx.ownerId,
      caseId: fx.caseId,
      memoId: null,
      canonicalSha256Hash: canonicalHash,
      pdfSha256Hash: pdfHashV2,
      logicalPdfHash: logicalV2,
      deriveObjectKeys: (targetDossierId) => ({
        canonicalObjectKey: buildCanonicalDocumentObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          canonicalDocumentHash: canonicalHash,
        }),
        pdfObjectKey: buildPdfObjectKey({
          userId: fx.ownerId,
          caseId: fx.caseId,
          dossierId: targetDossierId,
          pdfBytesHash: pdfHashV2,
        }),
      }),
    });
    expect(prepV2?.kind).toBe('upload_intent');
    if (!prepV2 || prepV2.kind !== 'upload_intent') {
      throw new Error('Expected upload_intent for v2');
    }
    expect(prepV2.intent.targetDossierId).not.toBe(v1!.dossier.id);
    expect(prepV2.intent.canonicalObjectKey).not.toBe(prepV1Retry.intent.canonicalObjectKey);
    expect(prepV2.intent.pdfObjectKey).not.toBe(prepV1Retry.intent.pdfObjectKey);

    const v2 = await dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: fx.runId,
      userId: fx.ownerId,
      memoId: null,
      logicalPdfHash: logicalV2,
      uploadIntentId: prepV2.intent.id,
      targetDossierId: prepV2.intent.targetDossierId,
      canonicalArtifact: {
        objectKey: prepV2.intent.canonicalObjectKey,
        sha256Hash: canonicalHash,
        byteLength: canonicalBytes.byteLength,
        contentType: 'application/json; charset=utf-8',
        schemaVersion: '1.0.0',
      },
      pdfArtifact: {
        objectKey: prepV2.intent.pdfObjectKey,
        sha256Hash: pdfHashV2,
        byteLength: pdfBytesV2.byteLength,
        contentType: 'application/pdf',
        rendererVersion: 'pdfkit@0.21.0/adapter@1.0.1',
        fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
      },
    });
    expect(v2?.created).toBe(true);
    expect(v2?.dossier.version).toBe(2);

    const v1Canon = v1!.artifacts.find((a) => a.artifactKind === 'canonical_document')!;
    const v2Canon = v2!.artifacts.find((a) => a.artifactKind === 'canonical_document')!;
    const v1Pdf = v1!.artifacts.find((a) => a.artifactKind === 'pdf')!;
    const v2Pdf = v2!.artifacts.find((a) => a.artifactKind === 'pdf')!;

    // Both versions have identical canonical hashes & byte lengths, but distinct version-scoped object keys
    expect(v1Canon.sha256Hash).toBe(canonicalHash);
    expect(v2Canon.sha256Hash).toBe(canonicalHash);
    expect(v1Canon.byteLength).toBe(v2Canon.byteLength);
    expect(v1Canon.objectKey).not.toBe(v2Canon.objectKey);
    expect(v1Pdf.objectKey).not.toBe(v2Pdf.objectKey);

    // Repeated generation with renderer 1.0.1 reuses version 2 and its existing artifacts
    const prepV2Repeat = await dossierRepo.preparePdfUploadIntent({
      runId: fx.runId,
      userId: fx.ownerId,
      caseId: fx.caseId,
      memoId: null,
      canonicalSha256Hash: canonicalHash,
      pdfSha256Hash: pdfHashV2,
      logicalPdfHash: logicalV2,
      deriveObjectKeys: () => {
        throw new Error('Should not allocate new keys when reusing existing dossier');
      },
    });
    expect(prepV2Repeat?.kind).toBe('existing_dossier');
    if (prepV2Repeat?.kind === 'existing_dossier') {
      expect(prepV2Repeat.dossier.id).toBe(v2!.dossier.id);
      expect(prepV2Repeat.dossier.version).toBe(2);
      expect(prepV2Repeat.artifacts.map((a) => a.objectKey).sort()).toEqual(
        [v2Canon.objectKey, v2Pdf.objectKey].sort(),
      );
    }

    // Orphan reference checks protect all objects referenced by V1 and V2
    for (const key of [v1Canon.objectKey, v1Pdf.objectKey, v2Canon.objectKey, v2Pdf.objectKey]) {
      expect(await dossierRepo.isObjectKeyReferenced(key)).toBe(true);
    }

    // Non-owner cannot prepare an upload intent for another user's run/case
    const unauthorizedPrep = await dossierRepo.preparePdfUploadIntent({
      runId: fx.runId,
      userId: fx.otherUserId,
      caseId: fx.caseId,
      memoId: null,
      canonicalSha256Hash: canonicalHash,
      pdfSha256Hash: pdfHashV2,
      logicalPdfHash: logicalV2,
      deriveObjectKeys: () => {
        throw new Error('Should not derive keys for unauthorized user');
      },
    });
    expect(unauthorizedPrep).toBeNull();
  });
});
