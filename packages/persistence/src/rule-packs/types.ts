import type {
  BookFormat,
  BookFormatV2,
  BusinessModel,
  ContractualEligibility,
  CoverageStatus,
  CurrencyCode,
  PlatformId,
  PublishingCurrencyCode,
  RouteId,
  RulePackId,
  SourceId,
  TerritoryCode,
} from '@nimphy/domain';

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

export interface RulePackV2Record {
  readonly id: RulePackId;
  readonly schemaVersion: 2;
  readonly packKey: string;
  readonly version: string;
  readonly marketplace: string;
  readonly platformId: PlatformId;
  readonly routeId: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly businessModel: BusinessModel;
  readonly variantKey: string;
  readonly eligibilityMode: ContractualEligibility;
  readonly dimensions: Record<string, unknown>;
  readonly coverageStatus: CoverageStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly sourceId: SourceId;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly supersedesPackId: RulePackId | null;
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

export interface FindRulePacksV2Criteria {
  readonly platformId: PlatformId;
  readonly routeId?: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly businessModel?: BusinessModel;
  readonly variantKey?: string;
  readonly asOf: string;
  readonly coverageStatus?: CoverageStatus;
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

export interface PublishRulePackV2DbInput {
  readonly packKey: string;
  readonly version: string;
  readonly marketplace: string;
  readonly platformId: PlatformId;
  readonly routeId: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly businessModel: BusinessModel;
  readonly variantKey: string;
  readonly eligibilityMode: ContractualEligibility;
  readonly dimensions?: Record<string, unknown>;
  readonly coverageStatus?: CoverageStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly sourceId: SourceId;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly supersedesPackId?: RulePackId | null;
  readonly status?: 'published';
  readonly correlationId?: string | null;
}

export interface RulePackRepository {
  findRulePacksByCriteria(criteria: FindRulePacksCriteria): Promise<readonly RulePackRecord[]>;
  findRulePacksV2ByCriteria(
    criteria: FindRulePacksV2Criteria,
  ): Promise<readonly RulePackV2Record[]>;
  getRulePackById(
    packId: RulePackId,
    options?: { readonly allowedStatuses?: readonly RulePackDbStatus[] },
  ): Promise<RulePackRecord | null>;
  publishRulePack(input: PublishRulePackDbInput): Promise<RulePackRecord>;
  publishRulePackV2(input: PublishRulePackV2DbInput): Promise<RulePackV2Record>;
}
