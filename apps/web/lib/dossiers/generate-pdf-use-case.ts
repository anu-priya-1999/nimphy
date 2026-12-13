import type { CaseId, RunId, UserId } from '@nimphy/domain';
import {
  assembleDossier,
  buildCanonicalDocumentObjectKey,
  buildPdfObjectKey,
  parseAndValidateCanonicalDossierDocument,
  serializeCanonicalDossierDocument,
  type DossierDocument,
  type DossierStoragePort,
  type PdfPort,
} from '@nimphy/documents';
import type {
  CalculationRepository,
  CaseRepository,
  DossierArtifactRecord,
  DossierRecord,
  DossierRepository,
} from '@nimphy/persistence';
import { ApiProblemError } from '../api/errors';
import { buildDossierAssemblyInputFromRun } from './use-cases';

export interface GenerateDossierPdfDeps {
  readonly calcRepo: CalculationRepository;
  readonly caseRepo: CaseRepository;
  readonly dossierRepo: DossierRepository;
  readonly pdfPort: PdfPort;
  readonly storagePort: DossierStoragePort;
}

export interface GenerateDossierPdfResult {
  readonly snapshot: DossierRecord;
  readonly canonicalArtifact: DossierArtifactRecord;
  readonly pdfArtifact: DossierArtifactRecord;
  readonly created: boolean;
}

export interface OrphanReconciliationResult {
  readonly inspectedIntents: number;
  readonly cleanedIntents: number;
  readonly deletedObjects: number;
  readonly skippedReferencedObjects: number;
}

async function verifyUploadedObject(
  storagePort: DossierStoragePort,
  objectKey: string,
  expectedSha256Hash: string,
  expectedByteLength: number,
): Promise<void> {
  const head = await storagePort.headObject(objectKey);
  if (!head.exists || !head.metadata) {
    throw new Error(`Uploaded object "${objectKey}" missing on HEAD verification`);
  }
  if (head.metadata.byteLength !== expectedByteLength) {
    throw new Error(
      `Uploaded object "${objectKey}" byte length mismatch: expected ${expectedByteLength}, got ${head.metadata.byteLength}`,
    );
  }
  if (head.metadata.sha256Hash && head.metadata.sha256Hash !== expectedSha256Hash) {
    throw new Error(
      `Uploaded object "${objectKey}" SHA-256 mismatch: expected ${expectedSha256Hash}, got ${head.metadata.sha256Hash}`,
    );
  }
}

/**
 * Internal server-side PDF dossier generation use-case (STEP-023).
 *
 * - Enforces ownership and excludes `pending_deletion` cases.
 * - Never invokes AI or bypasses paid memo/entitlement boundaries (`memo: null`).
 * - Persists a durable upload intent before writing to S3/RustFS.
 * - Uploads both `canonical_document` and `pdf` immutable artifacts, verifies metadata,
 *   and atomically persists/reuses `dossiers` + `dossier_artifacts` in PostgreSQL.
 */
export async function generateDossierPdfArtifactsUseCase(
  deps: GenerateDossierPdfDeps,
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly expectedCaseId?: CaseId;
  },
): Promise<GenerateDossierPdfResult> {
  const runWithPack = await deps.calcRepo.getRunByIdForUser({
    runId: input.runId,
    userId: input.userId,
  });
  if (!runWithPack) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const revRow = await deps.caseRepo.getRevisionByIdForUser?.({
    revisionId: runWithPack.run.revisionId,
    userId: input.userId,
  });
  if (!revRow) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  if (input.expectedCaseId !== undefined && revRow.revision.caseId !== input.expectedCaseId) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const caseResult = await deps.caseRepo.getCaseWithLatestRevision({
    caseId: revRow.revision.caseId,
    userId: input.userId,
  });
  if (!caseResult) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const assemblyInput = buildDossierAssemblyInputFromRun({
    runWithPack,
    caseId: caseResult.businessCase.id,
    caseTitle: caseResult.businessCase.title,
    revisionNo: revRow.revision.revisionNo,
    inputsHash: revRow.revision.inputsHash,
    revisionInputs: revRow.revision.inputs,
    evidenceItems: revRow.evidenceItems,
  });

  const dossier = assembleDossier(assemblyInput);
  const canonical = serializeCanonicalDossierDocument(dossier);
  const pdfResult = await deps.pdfPort.renderDossierPdf({
    dossier,
    canonicalDocumentHash: canonical.sha256Hash,
    createdAtIso: runWithPack.run.createdAt.toISOString(),
  });

  if (
    !deps.dossierRepo.preparePdfUploadIntent ||
    !deps.dossierRepo.markUploadIntentFailed ||
    !deps.dossierRepo.createOrReusePdfDossierWithArtifactsForUser
  ) {
    throw new Error('DossierRepository does not implement STEP-023 artifact persistence methods');
  }

  const prepared = await deps.dossierRepo.preparePdfUploadIntent({
    runId: input.runId,
    userId: input.userId,
    caseId: caseResult.businessCase.id,
    memoId: null,
    canonicalSha256Hash: canonical.sha256Hash,
    pdfSha256Hash: pdfResult.metadata.pdfBytesHash,
    logicalPdfHash: pdfResult.metadata.logicalArtifactHash,
    deriveObjectKeys: (targetDossierId) => ({
      canonicalObjectKey: buildCanonicalDocumentObjectKey({
        userId: input.userId,
        caseId: caseResult.businessCase.id,
        dossierId: targetDossierId,
        canonicalDocumentHash: canonical.sha256Hash,
      }),
      pdfObjectKey: buildPdfObjectKey({
        userId: input.userId,
        caseId: caseResult.businessCase.id,
        dossierId: targetDossierId,
        pdfBytesHash: pdfResult.metadata.pdfBytesHash,
      }),
    }),
  });

  if (!prepared) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  if (prepared.kind === 'existing_dossier') {
    const canonicalArtifact = prepared.artifacts.find(
      (a) => a.artifactKind === 'canonical_document',
    );
    const pdfArtifact = prepared.artifacts.find((a) => a.artifactKind === 'pdf');
    if (!canonicalArtifact || !pdfArtifact) {
      throw new Error('Expected both canonical_document and pdf artifacts to be persisted');
    }
    return {
      snapshot: prepared.dossier,
      canonicalArtifact,
      pdfArtifact,
      created: false,
    };
  }

  const { intent } = prepared;
  const { canonicalObjectKey, pdfObjectKey } = intent;

  try {
    await deps.storagePort.putImmutableObject({
      objectKey: canonicalObjectKey,
      bytes: canonical.bytes,
      sha256Hash: canonical.sha256Hash,
      contentType: canonical.contentType,
      metadata: {
        'nimphy-artifact-kind': 'canonical_document',
        'nimphy-schema-version': canonical.schemaVersion,
      },
    });
    await verifyUploadedObject(
      deps.storagePort,
      canonicalObjectKey,
      canonical.sha256Hash,
      canonical.byteLength,
    );

    await deps.storagePort.putImmutableObject({
      objectKey: pdfObjectKey,
      bytes: pdfResult.bytes,
      sha256Hash: pdfResult.metadata.pdfBytesHash,
      contentType: pdfResult.metadata.contentType,
      metadata: {
        'nimphy-artifact-kind': 'pdf',
        'nimphy-renderer-version': pdfResult.metadata.rendererVersion,
        'nimphy-font-bundle-version': pdfResult.metadata.fontBundleVersion,
      },
    });
    await verifyUploadedObject(
      deps.storagePort,
      pdfObjectKey,
      pdfResult.metadata.pdfBytesHash,
      pdfResult.metadata.byteLength,
    );

    const persisted = await deps.dossierRepo.createOrReusePdfDossierWithArtifactsForUser({
      runId: input.runId,
      userId: input.userId,
      memoId: null,
      logicalPdfHash: pdfResult.metadata.logicalArtifactHash,
      uploadIntentId: intent.id,
      targetDossierId: intent.targetDossierId,
      canonicalArtifact: {
        objectKey: canonicalObjectKey,
        sha256Hash: canonical.sha256Hash,
        byteLength: canonical.byteLength,
        contentType: canonical.contentType,
        schemaVersion: canonical.schemaVersion,
      },
      pdfArtifact: {
        objectKey: pdfObjectKey,
        sha256Hash: pdfResult.metadata.pdfBytesHash,
        byteLength: pdfResult.metadata.byteLength,
        contentType: pdfResult.metadata.contentType,
        rendererVersion: pdfResult.metadata.rendererVersion,
        fontBundleVersion: pdfResult.metadata.fontBundleVersion,
      },
    });

    if (!persisted) {
      throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
    }

    const canonicalArtifact = persisted.artifacts.find(
      (a) => a.artifactKind === 'canonical_document',
    );
    const pdfArtifact = persisted.artifacts.find((a) => a.artifactKind === 'pdf');
    if (!canonicalArtifact || !pdfArtifact) {
      throw new Error('Expected both canonical_document and pdf artifacts to be persisted');
    }

    return {
      snapshot: persisted.dossier,
      canonicalArtifact,
      pdfArtifact,
      created: persisted.created,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    await deps.dossierRepo
      .markUploadIntentFailed({
        intentId: intent.id,
        error: errMsg,
      })
      .catch(() => {
        // Best-effort failure mark; lease expiration still enables orphan reconciliation
      });
    throw error;
  }
}

/**
 * Reconciles failed or lease-expired `dossier_upload_intents` by deleting any
 * external objects that are not referenced by `dossier_artifacts`, `dossiers.storage_key`,
 * or any active/completed `dossier_upload_intents`.
 */
export async function reconcileOrphanedDossierUploads(
  deps: {
    readonly dossierRepo: DossierRepository;
    readonly storagePort: DossierStoragePort;
  },
  limit = 50,
): Promise<OrphanReconciliationResult> {
  if (
    !deps.dossierRepo.listRecoverableUploadIntents ||
    !deps.dossierRepo.isObjectKeyReferenced ||
    !deps.dossierRepo.markUploadIntentOrphanCleaned
  ) {
    throw new Error('DossierRepository does not implement orphan reconciliation methods');
  }

  const intents = await deps.dossierRepo.listRecoverableUploadIntents(limit);
  let cleanedIntents = 0;
  let deletedObjects = 0;
  let skippedReferencedObjects = 0;

  for (const intent of intents) {
    const candidateKeys = Array.from(new Set([intent.canonicalObjectKey, intent.pdfObjectKey]));

    for (const key of candidateKeys) {
      const referenced = await deps.dossierRepo.isObjectKeyReferenced(key);
      if (referenced) {
        skippedReferencedObjects++;
      } else {
        await deps.storagePort.deleteObjectIdempotent(key);
        deletedObjects++;
      }
    }

    await deps.dossierRepo.markUploadIntentOrphanCleaned(intent.id);
    cleanedIntents++;
  }

  return {
    inspectedIntents: intents.length,
    cleanedIntents,
    deletedObjects,
    skippedReferencedObjects,
  };
}

/**
 * Loads a historical canonical dossier artifact from object storage, verifies its
 * byte length and SHA-256 hash against the authoritative PostgreSQL record, and
 * validates the canonical `DossierDocument` before use.
 */
export async function loadAndVerifyCanonicalDossierFromStorage(
  storagePort: DossierStoragePort,
  artifact: DossierArtifactRecord,
): Promise<DossierDocument> {
  if (artifact.artifactKind !== 'canonical_document') {
    throw new Error(`Expected canonical_document artifact, got "${artifact.artifactKind}"`);
  }
  const obj = await storagePort.getObject(artifact.objectKey);
  if (!obj) {
    throw new Error(`Canonical dossier artifact "${artifact.objectKey}" not found in storage`);
  }
  if (obj.byteLength !== artifact.byteLength) {
    throw new Error(
      `Canonical dossier artifact "${artifact.objectKey}" length mismatch: expected ${artifact.byteLength}, got ${obj.byteLength}`,
    );
  }
  return parseAndValidateCanonicalDossierDocument(obj.bytes, artifact.sha256Hash);
}
