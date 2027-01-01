import type {
  BookFormatV2,
  BusinessModel,
  CalculationBasis,
  ContractualEligibility,
  CoverageDimensions,
  CoverageStatus,
  FeeBasis,
  PlatformId,
  PublishingCurrencyCode,
  RouteId,
  RulePackId,
  SourceId,
  TerritoryCode,
} from '@nimphy/domain';
import type { RoundingPolicy, RulePackStatus } from './types';

/**
 * Structural and complexity bounds for Rule Pack v2 (ADR-030 §E).
 */
export const RULE_PACK_V2_LIMITS = Object.freeze({
  MAX_FORMULA_DEPTH: 4,
  MAX_AST_NODES: 64,
  MAX_ROUTE_HOPS: 4,
  MAX_BRACKETS_OR_TIERS: 16,
  MAX_DECIMAL_LENGTH: 50,
} as const);

export type ConsumptionUnitLabel = 'kenp_page' | 'audio_minute' | 'listen_credit';
export type LibraryLendingModel = 'ocou' | 'cpc';
export type VatHandlingMode = 'none' | 'exclusive' | 'inclusive_deducted_before_royalty';

/**
 * Discriminated union of supported Rule Pack v2 royalty formula families (ADR-030).
 */
export type RoyaltyFormulaSpec =
  | {
      readonly kind: 'direct_retail_rate';
      readonly rateDecimal: string;
      readonly calculationBasis: 'of_tax_excluded_list';
      readonly deliveryDeductionFactorDecimal: string;
    }
  | {
      readonly kind: 'direct_print_royalty';
      readonly rateDecimal: string;
      readonly calculationBasis: 'of_tax_excluded_list';
    }
  | {
      readonly kind: 'wholesale_publisher_compensation';
      readonly wholesaleDiscountRateDecimal: string;
      readonly marketAccessFeeRateDecimal: string;
      readonly calculationBasis: 'of_tax_excluded_list';
    }
  | {
      readonly kind: 'net_profit_split';
      readonly channelFeeRateDecimal: string;
      readonly creatorShareRateDecimal: string;
      readonly calculationBasis: 'of_gross_profit';
    }
  | {
      readonly kind: 'aggregator_pass_through';
      readonly feeBasis: FeeBasis;
      readonly authorShareRateDecimal: string;
      readonly fixedMonthlyOverheadMinor?: number;
    }
  | {
      readonly kind: 'pool_consumption_share';
      readonly estimatedRatePerUnitDecimal: string;
      readonly unitLabel: ConsumptionUnitLabel;
      readonly calculationBasis: 'per_consumption_unit';
    }
  | {
      readonly kind: 'library_lending';
      readonly model: LibraryLendingModel;
      readonly rateDecimal: string;
      readonly cpcDivisor?: number;
      readonly calculationBasis: 'of_retail_list';
    };

export interface RoyaltyTierV2 {
  readonly tierId: string;
  readonly name: string;
  readonly minPriceMinor: number;
  readonly maxPriceMinor: number | null;
  readonly requiresAuthorChoice?: boolean;
  readonly formula: RoyaltyFormulaSpec;
}

export interface PrintCostLeafFormula {
  readonly kind: 'flat' | 'linear';
  readonly fixedCostDecimal: string;
  readonly perPageCostDecimal?: string;
  readonly pageThreshold?: number;
}

export interface PrintCostBracket {
  readonly minPages: number;
  readonly maxPages: number | null;
  readonly formula: PrintCostLeafFormula;
}

/**
 * Discriminated union for physical print manufacturing cost formulas.
 */
export type PrintCostFormulaSpec =
  | { readonly kind: 'flat'; readonly fixedCostDecimal: string }
  | {
      readonly kind: 'linear';
      readonly fixedCostDecimal: string;
      readonly perPageCostDecimal: string;
      readonly pageThreshold?: number;
    }
  | {
      readonly kind: 'piecewise_brackets';
      readonly brackets: readonly PrintCostBracket[];
    }
  | { readonly kind: 'quote_required'; readonly reason: string };

/**
 * Discriminated union for digital delivery cost formulas.
 */
export type DeliveryCostFormulaSpec =
  | { readonly kind: 'none' }
  | { readonly kind: 'per_mb'; readonly costPerMbDecimal: string };

/**
 * Evidence-gated tax and deduction policy (tax math remains isolated under OQ-009).
 */
export interface TaxAndDeductionPolicy {
  readonly vatHandling: VatHandlingMode;
  readonly defaultVatRateDecimal?: string;
  readonly returnsReserveRateDecimal?: string;
  readonly withholdingTaxRateDecimal?: string;
}

export interface EligibilityPredicate {
  readonly contractualEligibility: ContractualEligibility;
  readonly requiresExclusivity: boolean;
  readonly minListPriceMinor: number;
  readonly maxListPriceMinor: number;
  readonly minPages: number | null;
  readonly maxPages: number | null;
}

export interface DistributionRouteSpec {
  readonly routeId: RouteId;
  readonly hopChain: readonly PlatformId[];
  readonly feeBasis: FeeBasis;
}

export interface RulePackContentV2 {
  readonly schemaVersion: 2;
  readonly coverage: CoverageDimensions;
  readonly route: DistributionRouteSpec;
  readonly rounding: RoundingPolicy;
  readonly royaltyFormula: RoyaltyFormulaSpec;
  readonly royaltyTiers?: readonly RoyaltyTierV2[];
  readonly printCostFormula?: PrintCostFormulaSpec;
  readonly deliveryCostFormula?: DeliveryCostFormulaSpec;
  readonly taxAndDeductionPolicy: TaxAndDeductionPolicy;
  readonly eligibility: EligibilityPredicate;
  readonly calculationBasis?: CalculationBasis;
}

export interface RulePackV2 {
  readonly id: RulePackId;
  readonly schemaVersion: 2;
  readonly packKey: string;
  readonly version: string;
  readonly platformId: PlatformId;
  readonly routeId: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly variantKey: string;
  readonly businessModel: BusinessModel;
  readonly coverageStatus: CoverageStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly status: RulePackStatus;
  readonly sourceId: SourceId | null;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly supersedesPackId: RulePackId | null;
  readonly contentHash: string;
  readonly content: RulePackContentV2;
}
