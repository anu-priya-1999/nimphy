import type { CaseId, DossierId, MemoId, RevisionId, RunId, UserId } from '@nimphy/domain';

export type DossierFormat = 'markdown' | 'pdf';

export type DossierArtifactKind = 'canonical_document' | 'pdf';

export interface DossierArtifactRecord {
  readonly id: string;
  readonly dossierId: DossierId;
  readonly artifactKind: DossierArtifactKind;
  readonly objectKey: string;
  readonly sha256Hash: string;
  readonly byteLength: number;
  readonly contentType: string;
  readonly schemaVersion: string | null;
  readonly rendererVersion: string | null;
  readonly fontBundleVersion: string | null;
  readonly createdAt: Date;
}

export type DossierUploadIntentStatus = 'uploading' | 'completed' | 'failed' | 'orphaned_cleaned';

export interface DossierUploadIntentRecord {
  readonly id: string;
  readonly runId: RunId;
  readonly userId: UserId;
  readonly caseId: CaseId;
  readonly targetDossierId: DossierId;
  readonly canonicalObjectKey: string;
  readonly canonicalSha256Hash: string;
  readonly pdfObjectKey: string;
  readonly pdfSha256Hash: string;
  readonly logicalPdfHash: string;
  readonly status: DossierUploadIntentStatus;
  readonly dossierId: DossierId | null;
  readonly lastError: string | null;
  readonly leaseExpiresAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PreparePdfUploadIntentInput {
  readonly runId: RunId;
  readonly userId: UserId;
  readonly caseId: CaseId;
  readonly memoId?: MemoId | null;
  readonly canonicalSha256Hash: string;
  readonly pdfSha256Hash: string;
  readonly logicalPdfHash: string;
  readonly leaseSeconds?: number;
  readonly deriveObjectKeys: (targetDossierId: DossierId) => {
    readonly canonicalObjectKey: string;
    readonly pdfObjectKey: string;
  };
}

export type PreparePdfUploadIntentResult =
  | {
      readonly kind: 'existing_dossier';
      readonly dossier: DossierRecord;
      readonly artifacts: readonly DossierArtifactRecord[];
    }
  | {
      readonly kind: 'upload_intent';
      readonly intent: DossierUploadIntentRecord;
      readonly reusedIntent: boolean;
    };

export interface CreateOrReusePdfDossierWithArtifactsInput {
  readonly runId: RunId;
  readonly userId: UserId;
  readonly memoId?: MemoId | null;
  readonly logicalPdfHash: string;
  readonly uploadIntentId?: string;
  readonly targetDossierId?: DossierId;
  readonly canonicalArtifact: {
    readonly objectKey: string;
    readonly sha256Hash: string;
    readonly byteLength: number;
    readonly contentType: string;
    readonly schemaVersion: string;
  };
  readonly pdfArtifact: {
    readonly objectKey: string;
    readonly sha256Hash: string;
    readonly byteLength: number;
    readonly contentType: string;
    readonly rendererVersion: string;
    readonly fontBundleVersion: string;
  };
}

export interface CreateOrReusePdfDossierWithArtifactsResult {
  readonly dossier: DossierRecord;
  readonly artifacts: readonly DossierArtifactRecord[];
  readonly created: boolean;
}

export interface DossierRecord {
  readonly id: DossierId;
  readonly runId: RunId;
  readonly memoId: MemoId | null;
  readonly version: number;
  readonly format: DossierFormat;
  readonly contentHash: string;
  readonly storageKey: string | null;
  readonly createdAt: Date;
}

export interface DossierWithRunContext {
  readonly dossier: DossierRecord;
  readonly caseId: CaseId;
  readonly revisionId: RevisionId;
}

export interface CreateDossierSnapshotInput {
  readonly runId: RunId;
  readonly memoId?: MemoId | null;
  readonly format: DossierFormat;
  readonly contentHash: string;
  readonly storageKey?: string | null;
}

export interface CreateOrReuseDossierSnapshotInput {
  readonly runId: RunId;
  readonly userId: UserId;
  readonly memoId?: MemoId | null;
  readonly format: DossierFormat;
  readonly contentHash: string;
  readonly storageKey?: string | null;
}

export interface CreateOrReuseDossierSnapshotResult {
  readonly dossier: DossierRecord;
  readonly created: boolean;
}

export interface DossierRepository {
  createDossierSnapshot(input: CreateDossierSnapshotInput): Promise<DossierRecord>;
  createOrReuseDossierSnapshotForUser(
    input: CreateOrReuseDossierSnapshotInput,
  ): Promise<CreateOrReuseDossierSnapshotResult | null>;
  getDossierByIdForUser(input: {
    readonly dossierId: DossierId;
    readonly userId: UserId;
  }): Promise<DossierWithRunContext | null>;
  listDossiersForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
    readonly format?: DossierFormat;
  }): Promise<readonly DossierRecord[]>;
  getLatestDossierForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
    readonly format?: DossierFormat;
  }): Promise<DossierRecord | null>;
  preparePdfUploadIntent?(
    input: PreparePdfUploadIntentInput,
  ): Promise<PreparePdfUploadIntentResult | null>;
  markUploadIntentFailed?(input: {
    readonly intentId: string;
    readonly error: string;
  }): Promise<void>;
  listRecoverableUploadIntents?(limit?: number): Promise<readonly DossierUploadIntentRecord[]>;
  isObjectKeyReferenced?(objectKey: string): Promise<boolean>;
  markUploadIntentOrphanCleaned?(intentId: string): Promise<void>;
  createOrReusePdfDossierWithArtifactsForUser?(
    input: CreateOrReusePdfDossierWithArtifactsInput,
  ): Promise<CreateOrReusePdfDossierWithArtifactsResult | null>;
  listArtifactsForDossierForUser?(input: {
    readonly dossierId: DossierId;
    readonly userId: UserId;
  }): Promise<readonly DossierArtifactRecord[]>;
}
