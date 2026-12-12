import type { CaseId, DossierId, MemoId, RevisionId, RunId, UserId } from '@nimphy/domain';

export type DossierFormat = 'markdown' | 'pdf';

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
}
