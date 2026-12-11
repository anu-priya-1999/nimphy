import type { CaseId, MemoId, RevisionId, RunId, UserId } from '@nimphy/domain';

export type MemoValidationStatus = 'passed' | 'failed';

export type AiInvocationOutcome = 'ok' | 'rejected' | 'error' | 'budget_blocked';

export interface MemoRecord {
  readonly id: MemoId;
  readonly runId: RunId;
  readonly content: Record<string, unknown>;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly validationStatus: MemoValidationStatus;
  readonly createdAt: Date;
}

export interface MemoWithRunContext {
  readonly memo: MemoRecord;
  readonly caseId: CaseId;
  readonly revisionId: RevisionId;
}

export interface InsertMemoInput {
  readonly runId: RunId;
  readonly content: Record<string, unknown>;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly validationStatus: MemoValidationStatus;
}

export interface AiInvocationRecord {
  readonly id: string;
  readonly memoId: MemoId | null;
  readonly userId: UserId | null;
  readonly modelId: string;
  readonly promptVersion: string;
  readonly inputTokens: number | null;
  readonly outputTokens: number | null;
  readonly costMicros: number | null;
  readonly latencyMs: number | null;
  readonly outcome: AiInvocationOutcome;
  readonly createdAt: Date;
}

export interface RecordAiInvocationInput {
  readonly memoId?: MemoId | null;
  readonly userId?: UserId | null;
  readonly modelId: string;
  readonly promptVersion: string;
  readonly inputTokens?: number | null;
  readonly outputTokens?: number | null;
  readonly costMicros?: number | null;
  readonly latencyMs?: number | null;
  readonly outcome: AiInvocationOutcome;
}

export interface MemoRepository {
  insertMemo(input: InsertMemoInput): Promise<MemoRecord>;
  getMemoByIdForUser(input: {
    readonly memoId: MemoId;
    readonly userId: UserId;
  }): Promise<MemoWithRunContext | null>;
  getLatestMemoForRunForUser(input: {
    readonly runId: RunId;
    readonly userId: UserId;
  }): Promise<MemoRecord | null>;
  recordAiInvocation(input: RecordAiInvocationInput): Promise<AiInvocationRecord>;
  countUserAiInvocationsSince(input: {
    readonly userId: UserId;
    readonly since: Date;
  }): Promise<number>;
  acquireUserAiBudgetLock?(userId: UserId): Promise<void>;
  countUserAiInvocationsAndInFlightSince?(input: {
    readonly userId: UserId;
    readonly since: Date;
    readonly endpoint: string;
    readonly excludeIdempotencyKey: string;
  }): Promise<number>;
}
