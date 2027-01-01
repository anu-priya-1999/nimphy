import {
  type CalculationExecutionManifest,
  type FxConversionStep,
  Money,
  type Provenance,
  type PublishingCurrencyCode,
  type ValueKind,
  hashCanonicalJson,
} from '@nimphy/domain';
import {
  CalcBudgetExceededError,
  CalcFormatMismatchError,
  CalcInputValidationError,
  CalcUnsupportedCoverageError,
  NoMatchingRoyaltyTierError,
  RulePackIncompatibleError,
} from '../errors/calc-error';
import { Rational } from '../math/rational';
import { resolveCommercialAuthority } from './contract-resolver';
import { convertCurrencyWithSnapshot } from './fx-converter';
import { BudgetedRationalContext, EVALUATOR_BUDGET_LIMITS } from './rational-budget';
import type {
  CalcPrintCostFormulaSpec,
  CalcRoyaltyFormulaSpec,
  CalcRulePackV2,
  V2PerUnitInput,
  V2PerUnitResult,
  WaterfallStageRecord,
} from './types';
import { CALC_ENGINE_V2_VERSION } from './types';

function validatePackPreEvaluationBounds(pack: CalcRulePackV2): void {
  const { content } = pack;
  if (!content || content.schemaVersion !== 2) {
    throw new RulePackIncompatibleError(
      'INVALID_SCHEMA_VERSION',
      'Expected RulePackV2 schemaVersion 2',
    );
  }
  const { route, royaltyTiers, printCostFormula } = content;
  if (
    !route ||
    route.hopChain.length === 0 ||
    route.hopChain.length > EVALUATOR_BUDGET_LIMITS.MAX_ROUTE_HOPS
  ) {
    throw new CalcBudgetExceededError(
      'ROUTE_HOP_LIMIT_EXCEEDED',
      `Route hop count must be 1..${EVALUATOR_BUDGET_LIMITS.MAX_ROUTE_HOPS}`,
    );
  }
  const seenHops = new Set<string>();
  for (const hop of route.hopChain) {
    if (seenHops.has(hop)) {
      throw new RulePackIncompatibleError(
        'ROUTE_CYCLE_DETECTED',
        `Cycle detected in route hopChain at "${hop}"`,
      );
    }
    seenHops.add(hop);
  }
  if (royaltyTiers && royaltyTiers.length > EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS) {
    throw new CalcBudgetExceededError(
      'TIER_LIMIT_EXCEEDED',
      `Royalty tiers exceed max ${EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS}`,
    );
  }
  if (
    printCostFormula?.kind === 'piecewise_brackets' &&
    printCostFormula.brackets.length > EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS
  ) {
    throw new CalcBudgetExceededError(
      'BRACKET_LIMIT_EXCEEDED',
      `Print cost brackets exceed max ${EVALUATOR_BUDGET_LIMITS.MAX_BRACKETS_OR_TIERS}`,
    );
  }
}

function selectRoyaltyFormula(pack: CalcRulePackV2, input: V2PerUnitInput): CalcRoyaltyFormulaSpec {
  const tiers = pack.content.royaltyTiers;
  if (!tiers || tiers.length === 0) {
    return pack.content.royaltyFormula;
  }

  const matching = tiers.filter(
    (t) =>
      input.listPriceMinor >= t.minPriceMinor &&
      (t.maxPriceMinor === null || input.listPriceMinor <= t.maxPriceMinor),
  );

  if (matching.length === 0) {
    throw new NoMatchingRoyaltyTierError(input.listPriceMinor, input.publishingCurrency);
  }

  if (input.selectedTierId !== undefined) {
    const explicit = matching.find((t) => t.tierId === input.selectedTierId);
    if (!explicit) {
      throw new NoMatchingRoyaltyTierError(input.listPriceMinor, input.publishingCurrency);
    }
    return explicit.formula;
  }

  return matching[0]!.formula;
}

function evaluateLeafPrintCost(
  spec: {
    readonly kind: 'flat' | 'linear';
    readonly fixedCostDecimal: string;
    readonly perPageCostDecimal?: string;
    readonly pageThreshold?: number;
  },
  pages: number,
  budget: BudgetedRationalContext,
): Rational {
  const fixed = budget.fromDecimal(spec.fixedCostDecimal);
  if (spec.kind === 'flat') {
    return fixed;
  }
  const perPage = budget.fromDecimal(spec.perPageCostDecimal ?? '0');
  const threshold = spec.pageThreshold ?? 0;
  const billablePages = Math.max(0, pages - threshold);
  const pageCost = budget.multiply(budget.fromMinor(billablePages), perPage);
  return budget.add(fixed, pageCost);
}

function evaluatePrintCost(
  spec: CalcPrintCostFormulaSpec | undefined,
  input: V2PerUnitInput,
  fixedPrintCostOverrideMinor: number | undefined,
  budget: BudgetedRationalContext,
): Rational {
  if (fixedPrintCostOverrideMinor !== undefined) {
    return budget.fromMinor(fixedPrintCostOverrideMinor);
  }
  if (!spec) {
    return Rational.zero();
  }
  switch (spec.kind) {
    case 'flat':
      return budget.fromDecimal(spec.fixedCostDecimal);
    case 'linear': {
      if (input.pages === undefined || !Number.isSafeInteger(input.pages) || input.pages < 0) {
        throw new CalcInputValidationError(
          'MISSING_PAGES',
          'pages is required for linear print cost',
        );
      }
      return evaluateLeafPrintCost(spec, input.pages, budget);
    }
    case 'piecewise_brackets': {
      if (input.pages === undefined || !Number.isSafeInteger(input.pages) || input.pages < 0) {
        throw new CalcInputValidationError(
          'MISSING_PAGES',
          'pages is required for piecewise print cost',
        );
      }
      const bracket = spec.brackets.find(
        (b) => input.pages! >= b.minPages && (b.maxPages === null || input.pages! <= b.maxPages),
      );
      if (!bracket) {
        throw new CalcInputValidationError(
          'PAGE_OUT_OF_RANGE',
          `Page count ${input.pages} does not match any print cost bracket`,
        );
      }
      return evaluateLeafPrintCost(bracket.formula, input.pages, budget);
    }
    case 'quote_required': {
      if (input.userPrintQuoteMinor === undefined) {
        throw new CalcUnsupportedCoverageError(
          'QUOTE_REQUIRED',
          `Print quote required: ${spec.reason}`,
        );
      }
      if (!Number.isSafeInteger(input.userPrintQuoteMinor) || input.userPrintQuoteMinor < 0) {
        throw new CalcInputValidationError(
          'INVALID_QUOTE',
          'userPrintQuoteMinor must be non-negative integer',
        );
      }
      return budget.fromMinor(input.userPrintQuoteMinor);
    }
  }
}

function makeStage(
  stageNumber: number,
  stageName: string,
  currency: PublishingCurrencyCode,
  input: Rational,
  deductions: Rational,
  fxAdjustment: Rational,
  roundingResidual: Rational,
  output: Rational,
  valueKind: ValueKind,
  provenance: Provenance,
  note: string,
  outputRoundedMinor?: number,
): WaterfallStageRecord {
  const lhs = input.subtract(deductions).subtract(fxAdjustment).subtract(roundingResidual);
  const conservationHolds = lhs.equals(output);
  return {
    stageNumber,
    stageName,
    currency,
    inputExactDecimal: input.toDecimalString(),
    deductionsExactDecimal: deductions.toDecimalString(),
    fxAdjustmentExactDecimal: fxAdjustment.toDecimalString(),
    roundingResidualExactDecimal: roundingResidual.toDecimalString(),
    outputExactDecimal: output.toDecimalString(),
    ...(outputRoundedMinor !== undefined ? { outputRoundedMinor } : {}),
    conservationHolds,
    valueKind,
    provenance,
    note,
  };
}

/**
 * Evaluates a single unit sale through the 9-stage ADR-030 typed financial waterfall
 * in exact BigInt rational arithmetic with deterministic resource budgets.
 */
export function evaluateV2Waterfall(
  input: V2PerUnitInput,
  pack: CalcRulePackV2,
  sharedBudget?: BudgetedRationalContext,
): V2PerUnitResult {
  if (!input || typeof input !== 'object') {
    throw new CalcInputValidationError('INVALID_INPUT', 'Calculation input must be an object');
  }
  if (!Number.isSafeInteger(input.listPriceMinor) || input.listPriceMinor < 0) {
    throw new CalcInputValidationError(
      'INVALID_LIST_PRICE',
      'listPriceMinor must be a non-negative integer',
    );
  }
  if (input.format !== pack.format) {
    throw new CalcFormatMismatchError(input.format, pack.format);
  }
  if (input.publishingCurrency !== pack.currency) {
    throw new CalcInputValidationError(
      'PUBLISHING_CURRENCY_MISMATCH',
      `Input publishingCurrency "${input.publishingCurrency}" does not match RulePack currency "${pack.currency}"`,
    );
  }

  // Coverage gate: fail closed unless production_supported or explicitly allowed for staging/model validation
  if (pack.coverageStatus !== 'production_supported' && !input.allowNonProductionCoverage) {
    throw new CalcUnsupportedCoverageError(
      'COVERAGE_NOT_PRODUCTION_SUPPORTED',
      `Configuration (${pack.platformId}, ${pack.routeId}, ${pack.territory}, ${pack.format}, ${pack.currency}) has coverageStatus="${pack.coverageStatus}" and fails closed`,
    );
  }

  validatePackPreEvaluationBounds(pack);

  const authority = resolveCommercialAuthority(pack, input);
  const budget = sharedBudget ?? new BudgetedRationalContext();
  const stages: WaterfallStageRecord[] = [];
  const pubCur = input.publishingCurrency;
  const calcCur = input.calculationCurrency;
  const roundingMode = pack.content.rounding.mode;

  const formula = selectRoyaltyFormula(pack, input);
  const valueKind: ValueKind =
    formula.kind === 'pool_consumption_share' ? 'estimated' : 'documented';
  const provenance: Provenance = valueKind === 'estimated' ? 'estimate' : 'official_fact';

  // Stage 1: Gross Retail List Price
  const grossRetailList = budget.fromMinor(input.listPriceMinor);
  stages.push(
    makeStage(
      1,
      'gross_retail_list_price',
      pubCur,
      grossRetailList,
      Rational.zero(),
      Rational.zero(),
      Rational.zero(),
      grossRetailList,
      valueKind,
      provenance,
      'Consumer-facing list price',
    ),
  );

  // Stage 2: Statutory Tax Pre-Deduction
  let taxDeduction = Rational.zero();
  let taxExcludedList = grossRetailList;
  const taxPolicy = pack.content.taxAndDeductionPolicy;
  if (
    taxPolicy.vatHandling === 'inclusive_deducted_before_royalty' &&
    taxPolicy.defaultVatRateDecimal !== undefined
  ) {
    const vatRate = budget.fromDecimal(taxPolicy.defaultVatRateDecimal);
    const divisor = budget.add(Rational.one(), vatRate);
    taxExcludedList = budget.divide(grossRetailList, divisor);
    taxDeduction = budget.subtract(grossRetailList, taxExcludedList);
  }
  stages.push(
    makeStage(
      2,
      'statutory_tax_pre_deduction',
      pubCur,
      grossRetailList,
      taxDeduction,
      Rational.zero(),
      Rational.zero(),
      taxExcludedList,
      valueKind,
      provenance,
      `VAT handling: ${taxPolicy.vatHandling}`,
    ),
  );

  // Compute production or delivery costs
  const printCost = evaluatePrintCost(
    pack.content.printCostFormula,
    input,
    authority.effectiveTerms.fixedPrintCostMinor,
    budget,
  );

  let deliveryCost = Rational.zero();
  const delSpec = pack.content.deliveryCostFormula;
  if (delSpec?.kind === 'per_mb') {
    const ratePerMb = budget.fromDecimal(
      authority.effectiveTerms.deliveryRatePerMbDecimal ?? delSpec.costPerMbDecimal,
    );
    const fileSizeMb = budget.fromDecimal(input.fileSizeMb ?? '0');
    deliveryCost = budget.multiply(fileSizeMb, ratePerMb);
  }
  const totalProdOrDelivery = budget.add(printCost, deliveryCost);

  let retailerReceipts = taxExcludedList;
  let wholesaleReceipts = taxExcludedList;
  let netInPubCur = Rational.zero();

  // Stages 3-7 by formula family
  switch (formula.kind) {
    case 'direct_retail_rate': {
      const rate = budget.fromDecimal(
        authority.effectiveTerms.royaltyRateDecimal ?? formula.rateDecimal,
      );
      const delFactor = budget.fromDecimal(formula.deliveryDeductionFactorDecimal);
      const grossRoyalty = budget.multiply(taxExcludedList, rate);
      const appliedDelivery = budget.multiply(deliveryCost, delFactor);
      netInPubCur = budget.subtract(grossRoyalty, appliedDelivery);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'Direct retail sale (no downstream split)',
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for direct retail',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for direct retail',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          grossRoyalty,
          appliedDelivery,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Direct retail rate=${rate.toDecimalString()}, deliveryFactor=${delFactor.toDecimalString()}`,
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          netInPubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          'N/A for direct retail',
        ),
      );
      break;
    }
    case 'direct_print_royalty': {
      const rate = budget.fromDecimal(
        authority.effectiveTerms.royaltyRateDecimal ?? formula.rateDecimal,
      );
      const grossRoyalty = budget.multiply(taxExcludedList, rate);
      netInPubCur = budget.subtract(grossRoyalty, printCost);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'Direct print sale',
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for direct print',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for direct print',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          grossRoyalty,
          printCost,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Direct print rate=${rate.toDecimalString()} minus printCost`,
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          netInPubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          'N/A for direct print',
        ),
      );
      break;
    }
    case 'wholesale_publisher_compensation': {
      const discountRate = budget.fromDecimal(
        authority.effectiveTerms.wholesaleDiscountRateDecimal ??
          formula.wholesaleDiscountRateDecimal,
      );
      const mafRate = budget.fromDecimal(
        authority.effectiveTerms.marketAccessFeeRateDecimal ?? formula.marketAccessFeeRateDecimal,
      );
      const wholesaleDiscount = budget.multiply(taxExcludedList, discountRate);
      wholesaleReceipts = budget.subtract(taxExcludedList, wholesaleDiscount);
      const maf = budget.multiply(taxExcludedList, mafRate);
      const afterMaf = budget.subtract(wholesaleReceipts, maf);
      netInPubCur = budget.subtract(afterMaf, printCost);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'Wholesale model',
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          taxExcludedList,
          wholesaleDiscount,
          Rational.zero(),
          Rational.zero(),
          wholesaleReceipts,
          valueKind,
          provenance,
          `Wholesale discount=${discountRate.toDecimalString()}`,
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          wholesaleReceipts,
          maf,
          Rational.zero(),
          Rational.zero(),
          afterMaf,
          valueKind,
          provenance,
          `Market Access Fee=${mafRate.toDecimalString()} of list`,
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          afterMaf,
          printCost,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          'Print manufacturing cost deducted',
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          netInPubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          'N/A for wholesale',
        ),
      );
      break;
    }
    case 'net_profit_split': {
      const channelFeeRate = budget.fromDecimal(
        authority.effectiveTerms.channelFeeRateDecimal ?? formula.channelFeeRateDecimal,
      );
      const creatorShareRate = budget.fromDecimal(
        authority.effectiveTerms.creatorShareRateDecimal ?? formula.creatorShareRateDecimal,
      );
      const channelFee = budget.multiply(taxExcludedList, channelFeeRate);
      retailerReceipts = budget.subtract(taxExcludedList, channelFee);
      const grossProfit = budget.subtract(retailerReceipts, printCost);
      if (grossProfit.isPositive()) {
        netInPubCur = budget.multiply(grossProfit, creatorShareRate);
      } else {
        netInPubCur = grossProfit;
      }
      const platformProfitShare = budget.subtract(grossProfit, netInPubCur);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          taxExcludedList,
          channelFee,
          Rational.zero(),
          Rational.zero(),
          retailerReceipts,
          valueKind,
          provenance,
          `Channel fee=${channelFeeRate.toDecimalString()}`,
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          retailerReceipts,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          retailerReceipts,
          valueKind,
          provenance,
          'N/A for net_profit_split',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          retailerReceipts,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          retailerReceipts,
          valueKind,
          provenance,
          'N/A for net_profit_split',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          retailerReceipts,
          printCost,
          Rational.zero(),
          Rational.zero(),
          grossProfit,
          valueKind,
          provenance,
          'Print cost deducted to yield gross profit',
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          grossProfit,
          platformProfitShare,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Creator share=${creatorShareRate.toDecimalString()} of gross profit`,
        ),
      );
      break;
    }
    case 'aggregator_pass_through': {
      const shareRate = budget.fromDecimal(
        authority.effectiveTerms.authorShareRateDecimal ?? formula.authorShareRateDecimal,
      );
      // Single selected route: of_retail_list forbids a second downstream cut
      const grossShare = budget.multiply(taxExcludedList, shareRate);
      const aggregatorCut = budget.subtract(taxExcludedList, grossShare);
      netInPubCur = budget.subtract(grossShare, totalProdOrDelivery);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          `Single-route aggregator (${formula.feeBasis})`,
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for aggregator',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          taxExcludedList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          taxExcludedList,
          valueKind,
          provenance,
          'N/A for aggregator',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          taxExcludedList,
          totalProdOrDelivery,
          Rational.zero(),
          Rational.zero(),
          budget.subtract(taxExcludedList, totalProdOrDelivery),
          valueKind,
          provenance,
          'Production/delivery cost',
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          budget.subtract(taxExcludedList, totalProdOrDelivery),
          aggregatorCut,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Author share=${shareRate.toDecimalString()} (${formula.feeBasis})`,
        ),
      );
      break;
    }
    case 'pool_consumption_share': {
      if (input.consumptionUnits === undefined) {
        throw new CalcInputValidationError(
          'MISSING_CONSUMPTION_UNITS',
          `consumptionUnits (${formula.unitLabel}) is required for pool_consumption_share`,
        );
      }
      const units = budget.fromDecimal(input.consumptionUnits);
      const ratePerUnit = budget.fromDecimal(formula.estimatedRatePerUnitDecimal);
      netInPubCur = budget.multiply(units, ratePerUnit);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          'Pool consumption model',
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          'N/A for pool',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          'N/A for pool',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          valueKind,
          provenance,
          'N/A for pool',
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          netInPubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Estimated ${formula.unitLabel} pool payout`,
        ),
      );
      break;
    }
    case 'library_lending': {
      const rate = budget.fromDecimal(formula.rateDecimal);
      const base =
        formula.model === 'cpc'
          ? budget.divide(grossRetailList, budget.fromMinor(formula.cpcDivisor ?? 1))
          : grossRetailList;
      netInPubCur = budget.multiply(base, rate);
      const retained = budget.subtract(base, netInPubCur);

      stages.push(
        makeStage(
          3,
          'downstream_retailer_deduction',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          `Library lending (${formula.model})`,
        ),
        makeStage(
          4,
          'wholesale_trade_discount',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          'N/A for library',
        ),
        makeStage(
          5,
          'distributor_market_access_fee',
          pubCur,
          grossRetailList,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          grossRetailList,
          valueKind,
          provenance,
          'N/A for library',
        ),
        makeStage(
          6,
          'manufacturing_or_delivery_cost',
          pubCur,
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          Rational.zero(),
          valueKind,
          provenance,
          'N/A for library',
        ),
        makeStage(
          7,
          'aggregator_or_creator_share',
          pubCur,
          base,
          retained,
          Rational.zero(),
          Rational.zero(),
          netInPubCur,
          valueKind,
          provenance,
          `Library ${formula.model} share=${rate.toDecimalString()}`,
        ),
      );
      break;
    }
  }

  // Stage 8: Explicit FX Conversion (when publishingCurrency !== calculationCurrency)
  let fxConversion: FxConversionStep | null = null;
  let netInCalcCur = netInPubCur;
  if (pubCur !== calcCur) {
    const preFxRound = budget.round(netInPubCur, roundingMode);
    const fxRes = convertCurrencyWithSnapshot(
      netInPubCur,
      preFxRound.roundedMinor,
      pubCur,
      calcCur,
      input.fxSnapshot,
      roundingMode,
      budget,
    );
    netInCalcCur = fxRes.targetExact;
    fxConversion = fxRes.conversionStep;
    stages.push(
      makeStage(
        8,
        'explicit_fx_conversion',
        calcCur,
        netInPubCur,
        Rational.zero(),
        budget.subtract(netInPubCur, netInCalcCur),
        Rational.zero(),
        netInCalcCur,
        valueKind,
        provenance,
        `FX ${pubCur}->${calcCur} @ ${fxConversion.rateDecimal}`,
      ),
    );
  } else {
    stages.push(
      makeStage(
        8,
        'explicit_fx_conversion',
        calcCur,
        netInPubCur,
        Rational.zero(),
        Rational.zero(),
        Rational.zero(),
        netInCalcCur,
        valueKind,
        provenance,
        'Same currency (no FX conversion)',
      ),
    );
  }

  // Stage 9: Final Net Publisher Proceeds & ADR-005 Rounding
  const finalRounded = budget.round(netInCalcCur, roundingMode);
  stages.push(
    makeStage(
      9,
      'net_publisher_proceeds',
      calcCur,
      netInCalcCur,
      Rational.zero(),
      Rational.zero(),
      finalRounded.residual,
      Rational.from(finalRounded.roundedMinor, 1),
      valueKind,
      provenance,
      `Final proceeds rounded via ${roundingMode}`,
      finalRounded.roundedMinor,
    ),
  );

  // Round intermediate Money summaries in publishingCurrency for display
  const taxExcludedRounded = budget.round(taxExcludedList, roundingMode);
  const retailerRounded = budget.round(retailerReceipts, roundingMode);
  const wholesaleRounded = budget.round(wholesaleReceipts, roundingMode);
  const costRounded = budget.round(totalProdOrDelivery, roundingMode);

  const manifest: CalculationExecutionManifest = {
    engineVersion: CALC_ENGINE_V2_VERSION,
    formulaEvaluatorVersion: 'v2-rational-1.0',
    rulePackSchemaVersion: 2,
    rulePackId: pack.id,
    rulePackVersion: pack.version,
    rulePackContentHash: pack.contentHash,
    requestParamsHash: hashCanonicalJson({
      listPriceMinor: input.listPriceMinor,
      publishingCurrency: input.publishingCurrency,
      calculationCurrency: input.calculationCurrency,
      format: input.format,
      territory: input.territory,
      asOfDate: input.asOfDate,
      pages: input.pages ?? null,
      fileSizeMb: input.fileSizeMb ?? null,
      consumptionUnits: input.consumptionUnits ?? null,
      selectedTierId: input.selectedTierId ?? null,
    }),
    fxSnapshot: input.fxSnapshot ?? null,
    contractualAgreementSnapshot: authority.agreementSnapshot,
    contractualAmendmentSnapshot: authority.amendmentSnapshot,
  };

  return {
    engineVersion: CALC_ENGINE_V2_VERSION,
    grossRetailListPrice: Money.ofPublishing(input.listPriceMinor, pubCur),
    taxExcludedListPrice: Money.ofPublishing(taxExcludedRounded.roundedMinor, pubCur),
    retailerReceipts: Money.ofPublishing(retailerRounded.roundedMinor, pubCur),
    wholesaleReceipts: Money.ofPublishing(wholesaleRounded.roundedMinor, pubCur),
    productionOrDeliveryCosts: Money.ofPublishing(costRounded.roundedMinor, pubCur),
    netPublisherProceeds: Money.ofPublishing(finalRounded.roundedMinor, calcCur),
    valueKind,
    provenance,
    stages,
    fxConversion,
    roundingResidualDecimal: finalRounded.residual.toDecimalString(),
    opsUsed: budget.getUnitOps(),
    manifest,
  };
}
