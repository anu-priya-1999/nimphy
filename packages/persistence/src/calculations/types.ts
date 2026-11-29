import type {
  BookFormat,
  CurrencyCode,
  RevisionId,
  RulePackId,
  RunId,
  UserId,
} from '@nimphy/domain';

export interface CalculationRunRuleRef {
  readonly id: RulePackId;
  readonly packKey: string;
  readonly version: string;
  readonly contentHash: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface CalculationRunRecord {
  readonly id: RunId;
  readonly revisionId: RevisionId;
  readonly rulePackId: RulePackId;
  readonly engineVersion: string;
  readonly requestParamsHash: string;
  readonly scenarioParams: Record<string, unknown>;
  readonly results: Record<string, unknown>;
  readonly trace: Record<string, unknown>;
  readonly resultsHash: string;
  readonly createdAt: Date;
}

export interface CalculationRunWithRulePack {
  readonly run: CalculationRunRecord;
  readonly ruleRef: CalculationRunRuleRef;
}

export interface FindRunByRequestIdentityInput {
  readonly revisionId: RevisionId;
  readonly engineVersion: string;
  readonly requestParamsHash: string;
}

export interface PinRulePackSelectionInput {
  readonly revisionId: RevisionId;
  readonly rulePackId: RulePackId;
  readonly selectedAsOf: string;
}

export interface InsertCalculationRunInput {
  readonly revisionId: RevisionId;
  readonly rulePackId: RulePackId;
  readonly engineVersion: string;
  readonly requestParamsHash: string;
  readonly scenarioParams: Record<string, unknown>;
  readonly results: Record<string, unknown>;
  readonly trace: Record<string, unknown>;
  readonly resultsHash: string;
  readonly actorUserId: UserId;
  readonly correlationId: string;
}

export type InsertCalculationRunResult =
  | { readonly inserted: true; readonly run: CalculationRunRecord }
  | { readonly inserted: false };

export interface GetRunByIdForUserInput {
  readonly userId: UserId;
  readonly runId: RunId;
}

export interface CalculationRepository {
  findRunByRequestIdentity(
    input: FindRunByRequestIdentityInput,
  ): Promise<CalculationRunWithRulePack | null>;
  getPinnedRulePackId(revisionId: RevisionId): Promise<RulePackId | null>;
  pinRulePackSelection(input: PinRulePackSelectionInput): Promise<RulePackId>;
  insertCalculationRunIfAbsent(
    input: InsertCalculationRunInput,
  ): Promise<InsertCalculationRunResult>;
  getRunByIdForUser(input: GetRunByIdForUserInput): Promise<CalculationRunWithRulePack | null>;
}
