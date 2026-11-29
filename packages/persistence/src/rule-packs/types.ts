import type { BookFormat, CurrencyCode, RulePackId } from '@nimphy/domain';

export type RulePackDbStatus = 'draft' | 'published' | 'retired';

export interface RulePackRecord {
  readonly id: RulePackId;
  readonly packKey: string;
  readonly version: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly status: RulePackDbStatus;
  readonly createdAt: Date;
}

export interface FindRulePacksCriteria {
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
  readonly asOf: string;
  readonly status?: RulePackDbStatus;
}

export interface PublishRulePackDbInput {
  readonly packKey: string;
  readonly version: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly status?: 'published';
  readonly correlationId?: string | null;
}

export interface RulePackRepository {
  findRulePacksByCriteria(criteria: FindRulePacksCriteria): Promise<readonly RulePackRecord[]>;
  getRulePackById(
    packId: RulePackId,
    options?: { readonly allowedStatuses?: readonly RulePackDbStatus[] },
  ): Promise<RulePackRecord | null>;
  publishRulePack(input: PublishRulePackDbInput): Promise<RulePackRecord>;
}
