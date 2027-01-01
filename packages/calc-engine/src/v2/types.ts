import type {
  BookFormatV2,
  BusinessModel,
  CalculationBasis,
  CalculationExecutionManifest,
  ContractualAgreement,
  ContractualAmendment,
  ContractualEligibility,
  CoverageDimensions,
  CoverageStatus,
  FeeBasis,
  FxConversionStep,
  FxRateSnapshot,
  Money,
  PlatformId,
  Provenance,
  PublishingCurrencyCode,
  RouteId,
  RulePackId,
  TerritoryCode,
  ValueKind,
} from '@nimphy/domain';
import type { RoundingMode, RoundingPoint } from '../math/rational';

export const CALC_ENGINE_V2_VERSION = '0.3.0';

export interface CalcRoundingPolicyV2 {
  readonly mode: RoundingMode;
  readonly point: RoundingPoint;
}

export type CalcRoyaltyFormulaSpec =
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
      readonly unitLabel: 'kenp_page' | 'audio_minute' | 'listen_credit';
      readonly calculationBasis: 'per_consumption_unit';
    }
  | {
      readonly kind: 'library_lending';
      readonly model: 'ocou' | 'cpc';
      readonly rateDecimal: string;
      readonly cpcDivisor?: number;
      readonly calculationBasis: 'of_retail_list';
    };

export interface CalcRoyaltyTierV2 {
  readonly tierId: string;
  readonly name: string;
  readonly minPriceMinor: number;
  readonly maxPriceMinor: number | null;
  readonly requiresAuthorChoice?: boolean;
  readonly formula: CalcRoyaltyFormulaSpec;
}

export type CalcPrintCostFormulaSpec =
  | { readonly kind: 'flat'; readonly fixedCostDecimal: string }
  | {
      readonly kind: 'linear';
      readonly fixedCostDecimal: string;
      readonly perPageCostDecimal: string;
      readonly pageThreshold?: number;
    }
  | {
      readonly kind: 'piecewise_brackets';
      readonly brackets: readonly {
        readonly minPages: number;
        readonly maxPages: number | null;
        readonly formula: {
          readonly kind: 'flat' | 'linear';
          readonly fixedCostDecimal: string;
          readonly perPageCostDecimal?: string;
          readonly pageThreshold?: number;
        };
      }[];
    }
  | { readonly kind: 'quote_required'; readonly reason: string };

export type CalcDeliveryCostFormulaSpec =
  | { readonly kind: 'none' }
  | { readonly kind: 'per_mb'; readonly costPerMbDecimal: string };

export interface CalcTaxAndDeductionPolicyV2 {
  readonly vatHandling: 'none' | 'exclusive' | 'inclusive_deducted_before_royalty';
  readonly defaultVatRateDecimal?: string;
  readonly returnsReserveRateDecimal?: string;
  readonly withholdingTaxRateDecimal?: string;
}

export interface CalcEligibilityPredicateV2 {
  readonly contractualEligibility: ContractualEligibility;
  readonly requiresExclusivity: boolean;
  readonly minListPriceMinor: number;
  readonly maxListPriceMinor: number;
  readonly minPages: number | null;
  readonly maxPages: number | null;
}

export interface CalcDistributionRouteSpecV2 {
  readonly routeId: RouteId;
  readonly hopChain: readonly PlatformId[];
  readonly feeBasis: FeeBasis;
}

export interface CalcRulePackContentV2 {
  readonly schemaVersion: 2;
  readonly coverage: CoverageDimensions;
  readonly route: CalcDistributionRouteSpecV2;
  readonly rounding: CalcRoundingPolicyV2;
  readonly royaltyFormula: CalcRoyaltyFormulaSpec;
  readonly royaltyTiers?: readonly CalcRoyaltyTierV2[];
  readonly printCostFormula?: CalcPrintCostFormulaSpec;
  readonly deliveryCostFormula?: CalcDeliveryCostFormulaSpec;
  readonly taxAndDeductionPolicy: CalcTaxAndDeductionPolicyV2;
  readonly eligibility: CalcEligibilityPredicateV2;
  readonly calculationBasis?: CalculationBasis;
}

export interface CalcRulePackV2 {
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
  readonly contentHash: string;
  readonly content: CalcRulePackContentV2;
}

export interface V2PerUnitInput {
  readonly listPriceMinor: number;
  readonly publishingCurrency: PublishingCurrencyCode;
  readonly calculationCurrency: PublishingCurrencyCode;
  readonly format: BookFormatV2;
  readonly territory: TerritoryCode;
  readonly asOfDate: string;
  readonly pages?: number;
  readonly fileSizeMb?: string;
  readonly consumptionUnits?: string;
  readonly selectedTierId?: string;
  readonly userPrintQuoteMinor?: number;
  readonly userScenarioOverrides?: {
    readonly royaltyRateDecimal?: string;
    readonly wholesaleDiscountRateDecimal?: string;
  };
  readonly fxSnapshot?: FxRateSnapshot | null;
  readonly agreements?: readonly ContractualAgreement[];
  readonly amendments?: readonly ContractualAmendment[];
  readonly allowNonProductionCoverage?: boolean;
}

export interface WaterfallStageRecord {
  readonly stageNumber: number;
  readonly stageName: string;
  readonly currency: PublishingCurrencyCode;
  readonly inputExactDecimal: string;
  readonly deductionsExactDecimal: string;
  readonly fxAdjustmentExactDecimal: string;
  readonly roundingResidualExactDecimal: string;
  readonly outputExactDecimal: string;
  readonly outputRoundedMinor?: number;
  readonly conservationHolds: boolean;
  readonly valueKind: ValueKind;
  readonly provenance: Provenance;
  readonly note: string;
}

export interface V2PerUnitResult {
  readonly engineVersion: string;
  readonly grossRetailListPrice: Money<PublishingCurrencyCode>;
  readonly taxExcludedListPrice: Money<PublishingCurrencyCode>;
  readonly retailerReceipts: Money<PublishingCurrencyCode>;
  readonly wholesaleReceipts: Money<PublishingCurrencyCode>;
  readonly productionOrDeliveryCosts: Money<PublishingCurrencyCode>;
  readonly netPublisherProceeds: Money<PublishingCurrencyCode>;
  readonly valueKind: ValueKind;
  readonly provenance: Provenance;
  readonly stages: readonly WaterfallStageRecord[];
  readonly fxConversion: FxConversionStep | null;
  readonly roundingResidualDecimal: string;
  readonly opsUsed: number;
  readonly manifest: CalculationExecutionManifest;
}

export interface V2BatchScenarioRequest {
  readonly scenarioId: string;
  readonly input: V2PerUnitInput;
  readonly rulePack: CalcRulePackV2;
}

export interface V2BatchResult {
  readonly results: readonly {
    readonly scenarioId: string;
    readonly result: V2PerUnitResult;
  }[];
  readonly totalOpsUsed: number;
}
