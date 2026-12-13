// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  parseCaseId,
  parseDossierId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  parseUserId,
} from '@nimphy/domain';
import type {
  DossierStoragePort,
  StorageDeleteResult,
  StorageGetResult,
  StorageHeadResult,
  StoragePutRequest,
  StoragePutResult,
} from '@nimphy/documents';
import type {
  CalculationRepository,
  CalculationRunWithRulePack,
  CaseRepository,
  DossierArtifactRecord,
  DossierRecord,
  DossierRepository,
  DossierUploadIntentRecord,
} from '@nimphy/persistence';
import { ApiProblemError } from '../api/errors';
import {
  generateDossierPdfArtifactsUseCase,
  loadAndVerifyCanonicalDossierFromStorage,
  reconcileOrphanedDossierUploads,
} from './generate-pdf-use-case';
import { PdfKitAdapter } from './pdfkit-adapter';

class InMemoryStoragePort implements DossierStoragePort {
  readonly objects = new Map<
    string,
    {
      bytes: Uint8Array;
      sha256Hash: string;
      contentType: string;
      metadata?: Record<string, string>;
    }
  >();
  failOnPutKey: string | null = null;
  failHeadKey: string | null = null;

  async putImmutableObject(request: StoragePutRequest): Promise<StoragePutResult> {
    if (this.failOnPutKey === request.objectKey) {
      throw new Error(`Simulated upload failure for ${request.objectKey}`);
    }
    const existing = this.objects.get(request.objectKey);
    if (existing) {
      return {
        objectKey: request.objectKey,
        sha256Hash: existing.sha256Hash,
        byteLength: existing.bytes.byteLength,
        contentType: existing.contentType,
        alreadyExisted: true,
      };
    }
    this.objects.set(request.objectKey, {
      bytes: new Uint8Array(request.bytes),
      sha256Hash: request.sha256Hash,
      contentType: request.contentType,
      metadata: request.metadata ? { ...request.metadata } : undefined,
    });
    return {
      objectKey: request.objectKey,
      sha256Hash: request.sha256Hash,
      byteLength: request.bytes.byteLength,
      contentType: request.contentType,
      alreadyExisted: false,
    };
  }

  async getObject(objectKey: string): Promise<StorageGetResult | null> {
    const found = this.objects.get(objectKey);
    if (!found) {
      return null;
    }
    return {
      objectKey,
      bytes: new Uint8Array(found.bytes),
      sha256Hash: found.sha256Hash,
      byteLength: found.bytes.byteLength,
      contentType: found.contentType,
    };
  }

  async headObject(objectKey: string): Promise<StorageHeadResult> {
    if (this.failHeadKey === objectKey) {
      return { exists: false };
    }
    const found = this.objects.get(objectKey);
    if (!found) {
      return { exists: false };
    }
    return {
      exists: true,
      metadata: {
        objectKey,
        sha256Hash: found.sha256Hash,
        byteLength: found.bytes.byteLength,
        contentType: found.contentType,
      },
    };
  }

  async deleteObjectIdempotent(objectKey: string): Promise<StorageDeleteResult> {
    this.objects.delete(objectKey);
    return { objectKey, deleted: true };
  }
}

function createFixtures() {
  const ownerId = parseUserId('10000000-0000-4000-8000-000000000001');
  const otherUserId = parseUserId('10000000-0000-4000-8000-000000000002');
  const caseId = parseCaseId('20000000-0000-4000-8000-000000000001');
  const revisionId = parseRevisionId('30000000-0000-4000-8000-000000000001');
  const runId = parseRunId('40000000-0000-4000-8000-000000000001');
  const rulePackId = parseRulePackId('50000000-0000-4000-8000-000000000001');

  const runWithPack: CalculationRunWithRulePack = {
    run: {
      id: runId,
      revisionId,
      rulePackId,
      engineVersion: '1.0.0',
      requestParamsHash: 'sha256:' + '1'.repeat(64),
      scenarioParams: { asOf: '2026-12-12' },
      results: {
        scenarios: {
          low: {
            units: 500,
            listPrice: { amountMinor: 999, currency: 'USD' },
            revenue: { amountMinor: 499500, currency: 'USD' },
            grossRoyalty: { amountMinor: 349650, currency: 'USD' },
            applicableCost: { amountMinor: 200000, currency: 'USD' },
            netContribution: { amountMinor: 149650, currency: 'USD' },
          },
          base: {
            units: 1000,
            listPrice: { amountMinor: 999, currency: 'USD' },
            revenue: { amountMinor: 999000, currency: 'USD' },
            grossRoyalty: { amountMinor: 699300, currency: 'USD' },
            applicableCost: { amountMinor: 200000, currency: 'USD' },
            netContribution: { amountMinor: 499300, currency: 'USD' },
          },
          high: {
            units: 2000,
            listPrice: { amountMinor: 999, currency: 'USD' },
            revenue: { amountMinor: 1998000, currency: 'USD' },
            grossRoyalty: { amountMinor: 1398600, currency: 'USD' },
            applicableCost: { amountMinor: 200000, currency: 'USD' },
            netContribution: { amountMinor: 1198600, currency: 'USD' },
          },
          ordering: {
            areInputsMonotonicallyOrdered: true,
            areTotalsMonotonicallyOrdered: true,
            netContributionOrderingSatisfied: true,
            revenueOrderingSatisfied: true,
          },
        },
        breakEven: {
          reachable: true,
          units: 286,
          revenue: { amountMinor: 285714, currency: 'USD' },
          fixedCost: { amountMinor: 200000, currency: 'USD' },
          unitContributionMinor: 699,
        },
        sensitivity: {
          rankingMetric: 'total_net_contribution',
          rankedDrivers: [],
        },
      },
      resultsHash: 'sha256:' + '2'.repeat(64),
      trace: { step: 'ok' },
      createdAt: new Date('2026-12-12T10:00:00.000Z'),
    },
    ruleRef: {
      id: rulePackId,
      packKey: 'TEST_EBOOK_STANDARD',
      version: '1.0.0',
      contentHash: 'sha256:' + '3'.repeat(64),
      marketplace: 'US_DIRECT',
      format: 'ebook',
      currency: 'USD',
    },
  };

  const calcRepo: CalculationRepository = {
    findRunByRequestIdentity: vi.fn(),
    pinRulePackSelection: vi.fn(),
    getPinnedRulePackId: vi.fn(),
    insertCalculationRunIfAbsent: vi.fn(),
    getRunByIdForUser: vi.fn(async ({ userId }) => (userId === ownerId ? runWithPack : null)),
  };

  const caseRepo = {
    getRevisionByIdForUser: vi.fn(async ({ userId }) =>
      userId === ownerId
        ? {
            revision: {
              id: revisionId,
              caseId,
              revisionNo: 1,
              inputs: {
                listPrice: {
                  value: { amountMinor: 999, currency: 'USD' },
                  provenance: 'user_input',
                },
                fixedCosts: [],
              },
              inputsSchemaVersion: 1,
              inputsHash: 'sha256:' + '4'.repeat(64),
              createdAt: new Date('2026-12-12T09:00:00.000Z'),
            },
            evidenceItems: [],
          }
        : null,
    ),
    getCaseWithLatestRevision: vi.fn(async ({ userId }) =>
      userId === ownerId
        ? {
            businessCase: {
              id: caseId,
              userId: ownerId,
              title: 'PDF Use-Case Test',
              status: 'active' as const,
              deletionRequestedAt: null,
              createdAt: new Date('2026-12-12T09:00:00.000Z'),
              updatedAt: new Date('2026-12-12T09:00:00.000Z'),
            },
            latestRevision: null,
          }
        : null,
    ),
  } as unknown as CaseRepository;

  const intents: DossierUploadIntentRecord[] = [];
  const dossiers: DossierRecord[] = [];
  const artifacts: DossierArtifactRecord[] = [];
  let failDbPersist = false;

  const dossierRepo: DossierRepository = {
    createDossierSnapshot: vi.fn(),
    createOrReuseDossierSnapshotForUser: vi.fn(),
    getDossierByIdForUser: vi.fn(),
    listDossiersForRunForUser: vi.fn(),
    getLatestDossierForRunForUser: vi.fn(),
    preparePdfUploadIntent: vi.fn(async (input) => {
      const latest = dossiers[dossiers.length - 1];
      if (
        latest &&
        latest.contentHash === input.logicalPdfHash &&
        latest.memoId === (input.memoId ?? null)
      ) {
        const latestArtifacts = artifacts.filter((a) => a.dossierId === latest.id);
        if (latestArtifacts.length === 2) {
          return {
            kind: 'existing_dossier' as const,
            dossier: latest,
            artifacts: latestArtifacts,
          };
        }
      }

      const existingIdx = intents.findIndex(
        (i) =>
          i.runId === input.runId &&
          i.userId === input.userId &&
          i.caseId === input.caseId &&
          i.logicalPdfHash === input.logicalPdfHash &&
          i.canonicalSha256Hash === input.canonicalSha256Hash &&
          i.pdfSha256Hash === input.pdfSha256Hash &&
          (i.status === 'uploading' || i.status === 'failed'),
      );

      if (existingIdx >= 0) {
        const refreshed: DossierUploadIntentRecord = {
          ...intents[existingIdx]!,
          status: 'uploading',
          lastError: null,
          leaseExpiresAt: new Date(Date.now() + 300_000),
          updatedAt: new Date(),
        };
        intents[existingIdx] = refreshed;
        return {
          kind: 'upload_intent' as const,
          intent: refreshed,
          reusedIntent: true,
        };
      }

      const targetDossierId = parseDossierId(
        `60000000-0000-4000-8000-${String(intents.length + 1).padStart(12, '0')}`,
      );
      const keys = input.deriveObjectKeys(targetDossierId);
      const record: DossierUploadIntentRecord = {
        id: `intent-${intents.length + 1}`,
        runId: input.runId,
        userId: input.userId,
        caseId: input.caseId,
        targetDossierId,
        canonicalObjectKey: keys.canonicalObjectKey,
        canonicalSha256Hash: input.canonicalSha256Hash,
        pdfObjectKey: keys.pdfObjectKey,
        pdfSha256Hash: input.pdfSha256Hash,
        logicalPdfHash: input.logicalPdfHash,
        status: 'uploading',
        dossierId: null,
        lastError: null,
        leaseExpiresAt: new Date(Date.now() + 300_000),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      intents.push(record);
      return {
        kind: 'upload_intent' as const,
        intent: record,
        reusedIntent: false,
      };
    }),
    markUploadIntentFailed: vi.fn(async ({ intentId, error }) => {
      const idx = intents.findIndex((i) => i.id === intentId);
      if (idx >= 0) {
        intents[idx] = { ...intents[idx]!, status: 'failed', lastError: error };
      }
    }),
    listRecoverableUploadIntents: vi.fn(async () =>
      intents.filter((i) => i.status === 'failed' || i.status === 'uploading'),
    ),
    isObjectKeyReferenced: vi.fn(async (key) => artifacts.some((a) => a.objectKey === key)),
    markUploadIntentOrphanCleaned: vi.fn(async (intentId) => {
      const idx = intents.findIndex((i) => i.id === intentId);
      if (idx >= 0) {
        intents[idx] = { ...intents[idx]!, status: 'orphaned_cleaned' };
      }
    }),
    createOrReusePdfDossierWithArtifactsForUser: vi.fn(async (input) => {
      if (failDbPersist) {
        throw new Error('Simulated DB transaction failure');
      }
      const dossierId =
        input.targetDossierId ?? parseDossierId('60000000-0000-4000-8000-000000000001');
      const dossier: DossierRecord = {
        id: dossierId,
        runId: input.runId,
        memoId: null,
        version: dossiers.length + 1,
        format: 'pdf',
        contentHash: input.logicalPdfHash,
        storageKey: null,
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
      };
      dossiers.push(dossier);
      const canonArt: DossierArtifactRecord = {
        id: `art-${artifacts.length + 1}`,
        dossierId,
        artifactKind: 'canonical_document',
        objectKey: input.canonicalArtifact.objectKey,
        sha256Hash: input.canonicalArtifact.sha256Hash,
        byteLength: input.canonicalArtifact.byteLength,
        contentType: input.canonicalArtifact.contentType,
        schemaVersion: input.canonicalArtifact.schemaVersion,
        rendererVersion: null,
        fontBundleVersion: null,
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
      };
      const pdfArt: DossierArtifactRecord = {
        id: `art-${artifacts.length + 2}`,
        dossierId,
        artifactKind: 'pdf',
        objectKey: input.pdfArtifact.objectKey,
        sha256Hash: input.pdfArtifact.sha256Hash,
        byteLength: input.pdfArtifact.byteLength,
        contentType: input.pdfArtifact.contentType,
        schemaVersion: null,
        rendererVersion: input.pdfArtifact.rendererVersion,
        fontBundleVersion: input.pdfArtifact.fontBundleVersion,
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
      };
      artifacts.push(canonArt, pdfArt);
      if (input.uploadIntentId) {
        const idx = intents.findIndex((i) => i.id === input.uploadIntentId);
        if (idx >= 0) {
          intents[idx] = { ...intents[idx]!, status: 'completed', dossierId };
        }
      }
      return { dossier, artifacts: [canonArt, pdfArt], created: true };
    }),
  };

  return {
    ownerId,
    otherUserId,
    caseId,
    runId,
    calcRepo,
    caseRepo,
    dossierRepo,
    intents,
    artifacts,
    setFailDbPersist: (v: boolean) => {
      failDbPersist = v;
    },
  };
}

describe('generateDossierPdfArtifactsUseCase & orphan recovery', () => {
  it('enforces ownership isolation and rejects unauthorized callers with ERR-RES-001', async () => {
    const fx = createFixtures();
    const storagePort = new InMemoryStoragePort();
    const pdfPort = new PdfKitAdapter();

    await expect(
      generateDossierPdfArtifactsUseCase(
        {
          calcRepo: fx.calcRepo,
          caseRepo: fx.caseRepo,
          dossierRepo: fx.dossierRepo,
          pdfPort,
          storagePort,
        },
        { userId: fx.otherUserId, runId: fx.runId },
      ),
    ).rejects.toThrow(ApiProblemError);
    expect(storagePort.objects.size).toBe(0);
  });

  it('uploads canonical + PDF artifacts, verifies metadata, and loads canonical snapshot by hash', async () => {
    const fx = createFixtures();
    const storagePort = new InMemoryStoragePort();
    const pdfPort = new PdfKitAdapter();

    const res = await generateDossierPdfArtifactsUseCase(
      {
        calcRepo: fx.calcRepo,
        caseRepo: fx.caseRepo,
        dossierRepo: fx.dossierRepo,
        pdfPort,
        storagePort,
      },
      { userId: fx.ownerId, runId: fx.runId, expectedCaseId: fx.caseId },
    );

    expect(res.created).toBe(true);
    expect(res.snapshot.format).toBe('pdf');
    expect(res.snapshot.memoId).toBeNull();
    expect(res.snapshot.storageKey).toBeNull();
    expect(res.canonicalArtifact.artifactKind).toBe('canonical_document');
    expect(res.pdfArtifact.artifactKind).toBe('pdf');
    expect(storagePort.objects.size).toBe(2);

    const loadedDoc = await loadAndVerifyCanonicalDossierFromStorage(
      storagePort,
      res.canonicalArtifact,
    );
    expect(loadedDoc.identity.runId).toBe(fx.runId);
    expect(loadedDoc.memo).toBeNull();
  });

  it('records failed intent on DB failure after upload and reconciles unreferenced orphans', async () => {
    const fx = createFixtures();
    fx.setFailDbPersist(true);
    const storagePort = new InMemoryStoragePort();
    const pdfPort = new PdfKitAdapter();

    await expect(
      generateDossierPdfArtifactsUseCase(
        {
          calcRepo: fx.calcRepo,
          caseRepo: fx.caseRepo,
          dossierRepo: fx.dossierRepo,
          pdfPort,
          storagePort,
        },
        { userId: fx.ownerId, runId: fx.runId },
      ),
    ).rejects.toThrow('Simulated DB transaction failure');

    expect(storagePort.objects.size).toBe(2);
    expect(fx.intents[0]?.status).toBe('failed');

    const recon = await reconcileOrphanedDossierUploads({
      dossierRepo: fx.dossierRepo,
      storagePort,
    });
    expect(recon.inspectedIntents).toBe(1);
    expect(recon.deletedObjects).toBe(2);
    expect(recon.cleanedIntents).toBe(1);
    expect(storagePort.objects.size).toBe(0);
  });

  it('reuses the same upload intent, dossier identity, and object keys when retrying after failure', async () => {
    const fx = createFixtures();
    fx.setFailDbPersist(true);
    const storagePort = new InMemoryStoragePort();
    const pdfPort = new PdfKitAdapter();

    await expect(
      generateDossierPdfArtifactsUseCase(
        {
          calcRepo: fx.calcRepo,
          caseRepo: fx.caseRepo,
          dossierRepo: fx.dossierRepo,
          pdfPort,
          storagePort,
        },
        { userId: fx.ownerId, runId: fx.runId },
      ),
    ).rejects.toThrow('Simulated DB transaction failure');

    expect(fx.intents).toHaveLength(1);
    const failedIntent = fx.intents[0]!;
    expect(failedIntent.status).toBe('failed');

    fx.setFailDbPersist(false);
    const retried = await generateDossierPdfArtifactsUseCase(
      {
        calcRepo: fx.calcRepo,
        caseRepo: fx.caseRepo,
        dossierRepo: fx.dossierRepo,
        pdfPort,
        storagePort,
      },
      { userId: fx.ownerId, runId: fx.runId },
    );

    expect(fx.intents).toHaveLength(1);
    expect(retried.created).toBe(true);
    expect(retried.snapshot.id).toBe(failedIntent.targetDossierId);
    expect(retried.canonicalArtifact.objectKey).toBe(failedIntent.canonicalObjectKey);
    expect(retried.pdfArtifact.objectKey).toBe(failedIntent.pdfObjectKey);
    expect(storagePort.objects.size).toBe(2);
  });
});
