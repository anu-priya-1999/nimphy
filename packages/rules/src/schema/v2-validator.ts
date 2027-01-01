import {
  isBookFormatV2,
  isBusinessModel,
  isContractualEligibility,
  isCoverageStatus,
  isFeeBasis,
  isPlatformId,
  isPublishingCurrency,
  isRouteId,
  isSourceId,
  isTerritoryCode,
  isUuidString,
} from '@nimphy/domain';
import { RulePackInvalidError, type RulePackValidationIssue } from '../errors/rule-pack-error';
import { verifyRulePackContentHash } from '../hashing/content-hash';
import { isValidSemver } from './semver';
import {
  isRoundingMode,
  isRoundingPoint,
  isRulePackStatus,
  type RulePackValidationResult,
} from './types';
import { isValidCalendarDate } from './validator';
import {
  RULE_PACK_V2_LIMITS,
  type PrintCostBracket,
  type PrintCostFormulaSpec,
  type RoyaltyTierV2,
  type RulePackContentV2,
  type RulePackV2,
} from './v2-types';

const DECIMAL_REGEX = /^-?\d+(\.\d+)?$/;

export function isValidBoundedDecimal(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= RULE_PACK_V2_LIMITS.MAX_DECIMAL_LENGTH &&
    DECIMAL_REGEX.test(value)
  );
}

function isNonNegativeDecimal(value: unknown): value is string {
  return isValidBoundedDecimal(value) && !value.startsWith('-');
}

function validateRoyaltyFormulaSpec(
  spec: unknown,
  path: string,
  issues: RulePackValidationIssue[],
): void {
  if (!spec || typeof spec !== 'object') {
    issues.push({
      path,
      code: 'INVALID_ROYALTY_FORMULA',
      message: 'Royalty formula must be an object',
    });
    return;
  }
  const f = spec as Record<string, unknown>;
  switch (f.kind) {
    case 'direct_retail_rate':
      if (!isNonNegativeDecimal(f.rateDecimal)) {
        issues.push({
          path: `${path}.rateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid rateDecimal',
        });
      }
      if (f.calculationBasis !== 'of_tax_excluded_list') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'direct_retail_rate requires of_tax_excluded_list',
        });
      }
      if (!isNonNegativeDecimal(f.deliveryDeductionFactorDecimal)) {
        issues.push({
          path: `${path}.deliveryDeductionFactorDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid deliveryDeductionFactorDecimal',
        });
      }
      break;
    case 'direct_print_royalty':
      if (!isNonNegativeDecimal(f.rateDecimal)) {
        issues.push({
          path: `${path}.rateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid rateDecimal',
        });
      }
      if (f.calculationBasis !== 'of_tax_excluded_list') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'direct_print_royalty requires of_tax_excluded_list',
        });
      }
      break;
    case 'wholesale_publisher_compensation':
      if (!isNonNegativeDecimal(f.wholesaleDiscountRateDecimal)) {
        issues.push({
          path: `${path}.wholesaleDiscountRateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid wholesaleDiscountRateDecimal',
        });
      }
      if (!isNonNegativeDecimal(f.marketAccessFeeRateDecimal)) {
        issues.push({
          path: `${path}.marketAccessFeeRateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid marketAccessFeeRateDecimal',
        });
      }
      if (f.calculationBasis !== 'of_tax_excluded_list') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'wholesale_publisher_compensation requires of_tax_excluded_list',
        });
      }
      break;
    case 'net_profit_split':
      if (!isNonNegativeDecimal(f.channelFeeRateDecimal)) {
        issues.push({
          path: `${path}.channelFeeRateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid channelFeeRateDecimal',
        });
      }
      if (!isNonNegativeDecimal(f.creatorShareRateDecimal)) {
        issues.push({
          path: `${path}.creatorShareRateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid creatorShareRateDecimal',
        });
      }
      if (f.calculationBasis !== 'of_gross_profit') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'net_profit_split requires of_gross_profit',
        });
      }
      break;
    case 'aggregator_pass_through':
      if (!isFeeBasis(f.feeBasis)) {
        issues.push({
          path: `${path}.feeBasis`,
          code: 'INVALID_FEE_BASIS',
          message: 'Invalid feeBasis',
        });
      }
      if (!isNonNegativeDecimal(f.authorShareRateDecimal)) {
        issues.push({
          path: `${path}.authorShareRateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid authorShareRateDecimal',
        });
      }
      if (
        f.fixedMonthlyOverheadMinor !== undefined &&
        (typeof f.fixedMonthlyOverheadMinor !== 'number' ||
          !Number.isSafeInteger(f.fixedMonthlyOverheadMinor) ||
          f.fixedMonthlyOverheadMinor < 0)
      ) {
        issues.push({
          path: `${path}.fixedMonthlyOverheadMinor`,
          code: 'INVALID_INTEGER',
          message: 'fixedMonthlyOverheadMinor must be a non-negative safe integer',
        });
      }
      break;
    case 'pool_consumption_share':
      if (!isNonNegativeDecimal(f.estimatedRatePerUnitDecimal)) {
        issues.push({
          path: `${path}.estimatedRatePerUnitDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid estimatedRatePerUnitDecimal',
        });
      }
      if (!['kenp_page', 'audio_minute', 'listen_credit'].includes(String(f.unitLabel))) {
        issues.push({
          path: `${path}.unitLabel`,
          code: 'INVALID_UNIT_LABEL',
          message: 'Invalid unitLabel',
        });
      }
      if (f.calculationBasis !== 'per_consumption_unit') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'pool_consumption_share requires per_consumption_unit',
        });
      }
      break;
    case 'library_lending':
      if (f.model !== 'ocou' && f.model !== 'cpc') {
        issues.push({
          path: `${path}.model`,
          code: 'INVALID_MODEL',
          message: 'Invalid library model',
        });
      }
      if (!isNonNegativeDecimal(f.rateDecimal)) {
        issues.push({
          path: `${path}.rateDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid rateDecimal',
        });
      }
      if (
        f.cpcDivisor !== undefined &&
        (typeof f.cpcDivisor !== 'number' ||
          !Number.isSafeInteger(f.cpcDivisor) ||
          f.cpcDivisor <= 0)
      ) {
        issues.push({
          path: `${path}.cpcDivisor`,
          code: 'INVALID_INTEGER',
          message: 'cpcDivisor must be a positive safe integer',
        });
      }
      if (f.calculationBasis !== 'of_retail_list') {
        issues.push({
          path: `${path}.calculationBasis`,
          code: 'INVALID_BASIS',
          message: 'library_lending requires of_retail_list',
        });
      }
      break;
    default:
      issues.push({
        path: `${path}.kind`,
        code: 'UNKNOWN_FORMULA_KIND',
        message: `Unsupported royalty formula kind: ${String(f.kind)}`,
      });
  }
}

function validatePrintCostFormulaSpec(
  spec: unknown,
  path: string,
  issues: RulePackValidationIssue[],
): void {
  if (!spec || typeof spec !== 'object') {
    issues.push({
      path,
      code: 'INVALID_PRINT_COST',
      message: 'printCostFormula must be an object',
    });
    return;
  }
  const p = spec as Record<string, unknown>;
  switch (p.kind) {
    case 'flat':
      if (!isNonNegativeDecimal(p.fixedCostDecimal)) {
        issues.push({
          path: `${path}.fixedCostDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid fixedCostDecimal',
        });
      }
      break;
    case 'linear':
      if (!isNonNegativeDecimal(p.fixedCostDecimal)) {
        issues.push({
          path: `${path}.fixedCostDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid fixedCostDecimal',
        });
      }
      if (!isNonNegativeDecimal(p.perPageCostDecimal)) {
        issues.push({
          path: `${path}.perPageCostDecimal`,
          code: 'INVALID_DECIMAL',
          message: 'Invalid perPageCostDecimal',
        });
      }
      if (
        p.pageThreshold !== undefined &&
        (typeof p.pageThreshold !== 'number' ||
          !Number.isSafeInteger(p.pageThreshold) ||
          p.pageThreshold < 0)
      ) {
        issues.push({
          path: `${path}.pageThreshold`,
          code: 'INVALID_INTEGER',
          message: 'pageThreshold must be a non-negative safe integer',
        });
      }
      break;
    case 'piecewise_brackets': {
      if (!Array.isArray(p.brackets) || p.brackets.length === 0) {
        issues.push({
          path: `${path}.brackets`,
          code: 'EMPTY_BRACKETS',
          message: 'piecewise_brackets requires at least 1 bracket',
        });
        return;
      }
      if (p.brackets.length > RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS) {
        issues.push({
          path: `${path}.brackets`,
          code: 'BRACKET_LIMIT_EXCEEDED',
          message: `Exceeds max ${RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS} brackets`,
        });
        return;
      }
      const normalized: Array<{ minPages: number; maxPages: number }> = [];
      for (let i = 0; i < p.brackets.length; i++) {
        const b = p.brackets[i] as PrintCostBracket;
        const bPath = `${path}.brackets[${i}]`;
        if (typeof b.minPages !== 'number' || !Number.isSafeInteger(b.minPages) || b.minPages < 0) {
          issues.push({
            path: `${bPath}.minPages`,
            code: 'INVALID_INTEGER',
            message: 'Invalid minPages',
          });
          continue;
        }
        if (
          b.maxPages !== null &&
          (typeof b.maxPages !== 'number' ||
            !Number.isSafeInteger(b.maxPages) ||
            b.maxPages < b.minPages)
        ) {
          issues.push({
            path: `${bPath}.maxPages`,
            code: 'INVALID_INTEGER',
            message: 'Invalid maxPages',
          });
          continue;
        }
        normalized.push({
          minPages: b.minPages,
          maxPages: b.maxPages === null ? Number.MAX_SAFE_INTEGER : b.maxPages,
        });
        validatePrintCostFormulaSpec(b.formula, `${bPath}.formula`, issues);
      }
      // Disjointness check
      const sorted = [...normalized].sort((a, b) => a.minPages - b.minPages);
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i]!.minPages <= sorted[i - 1]!.maxPages) {
          issues.push({
            path: `${path}.brackets`,
            code: 'OVERLAPPING_BRACKETS',
            message: 'Piecewise print cost brackets must be strictly disjoint',
          });
          break;
        }
      }
      break;
    }
    case 'quote_required':
      if (typeof p.reason !== 'string' || p.reason.trim().length === 0) {
        issues.push({
          path: `${path}.reason`,
          code: 'MISSING_REASON',
          message: 'quote_required requires reason',
        });
      }
      break;
    default:
      issues.push({
        path: `${path}.kind`,
        code: 'UNKNOWN_PRINT_COST_KIND',
        message: `Unsupported printCostFormula kind: ${String(p.kind)}`,
      });
  }
}

/**
 * Computes formula tree depth and AST node count for RulePackContentV2.
 */
export function measureAstComplexity(content: RulePackContentV2): { depth: number; nodes: number } {
  let nodes = 1; // root content
  let maxDepth = 1;

  // route + rounding + tax + eligibility
  nodes += 4;
  maxDepth = Math.max(maxDepth, 2);

  // royaltyFormula
  nodes += 1;
  maxDepth = Math.max(maxDepth, 2);

  if (content.royaltyTiers) {
    nodes += 1 + content.royaltyTiers.length * 2; // tier + nested formula
    maxDepth = Math.max(maxDepth, 3);
  }

  if (content.printCostFormula) {
    nodes += 1;
    if (content.printCostFormula.kind === 'piecewise_brackets') {
      nodes += content.printCostFormula.brackets.length * 2; // bracket + leaf formula
      maxDepth = Math.max(maxDepth, 4);
    } else {
      maxDepth = Math.max(maxDepth, 2);
    }
  }

  if (content.deliveryCostFormula) {
    nodes += 1;
  }

  return { depth: maxDepth, nodes };
}

export function validateRulePackContentV2(content: unknown): RulePackValidationResult {
  const issues: RulePackValidationIssue[] = [];
  if (!content || typeof content !== 'object') {
    return {
      valid: false,
      issues: [{ path: 'content', code: 'INVALID_CONTENT', message: 'Content must be an object' }],
    };
  }
  const c = content as Record<string, unknown>;
  if (c.schemaVersion !== 2) {
    issues.push({
      path: 'content.schemaVersion',
      code: 'INVALID_SCHEMA_VERSION',
      message: 'RulePackContentV2 requires schemaVersion: 2',
    });
  }

  // Reject arbitrary code/expression fields
  for (const forbidden of ['eval', 'expression', 'script', 'fn', 'code']) {
    if (forbidden in c) {
      issues.push({
        path: `content.${forbidden}`,
        code: 'FORBIDDEN_CODE_FIELD',
        message: `Arbitrary code field "${forbidden}" is strictly forbidden`,
      });
    }
  }

  // Coverage
  const cov = c.coverage as Record<string, unknown> | undefined;
  if (!cov || typeof cov !== 'object') {
    issues.push({
      path: 'content.coverage',
      code: 'MISSING_COVERAGE',
      message: 'coverage is required',
    });
  } else {
    if (!isPlatformId(cov.platformId)) {
      issues.push({
        path: 'content.coverage.platformId',
        code: 'INVALID_ID',
        message: 'Invalid platformId',
      });
    }
    if (!isRouteId(cov.routeId)) {
      issues.push({
        path: 'content.coverage.routeId',
        code: 'INVALID_ID',
        message: 'Invalid routeId',
      });
    }
    if (!isTerritoryCode(cov.territory)) {
      issues.push({
        path: 'content.coverage.territory',
        code: 'INVALID_TERRITORY',
        message: 'Invalid territory',
      });
    }
    if (!isBookFormatV2(cov.format)) {
      issues.push({
        path: 'content.coverage.format',
        code: 'INVALID_FORMAT',
        message: 'Invalid format',
      });
    }
    if (!isPublishingCurrency(cov.currency)) {
      issues.push({
        path: 'content.coverage.currency',
        code: 'INVALID_CURRENCY',
        message: 'Invalid currency',
      });
    }
    if (typeof cov.variantKey !== 'string' || cov.variantKey.trim().length === 0) {
      issues.push({
        path: 'content.coverage.variantKey',
        code: 'INVALID_VARIANT',
        message: 'Invalid variantKey',
      });
    }
    if (!isBusinessModel(cov.businessModel)) {
      issues.push({
        path: 'content.coverage.businessModel',
        code: 'INVALID_BUSINESS_MODEL',
        message: 'Invalid businessModel',
      });
    }
    if (!isContractualEligibility(cov.contractualEligibility)) {
      issues.push({
        path: 'content.coverage.contractualEligibility',
        code: 'INVALID_ELIGIBILITY',
        message: 'Invalid contractualEligibility',
      });
    }
  }

  // Route DAG & hop count
  const route = c.route as Record<string, unknown> | undefined;
  if (!route || typeof route !== 'object') {
    issues.push({ path: 'content.route', code: 'MISSING_ROUTE', message: 'route is required' });
  } else {
    if (!isRouteId(route.routeId)) {
      issues.push({
        path: 'content.route.routeId',
        code: 'INVALID_ID',
        message: 'Invalid routeId',
      });
    }
    if (!isFeeBasis(route.feeBasis)) {
      issues.push({
        path: 'content.route.feeBasis',
        code: 'INVALID_FEE_BASIS',
        message: 'Invalid feeBasis',
      });
    }
    if (!Array.isArray(route.hopChain) || route.hopChain.length === 0) {
      issues.push({
        path: 'content.route.hopChain',
        code: 'EMPTY_HOP_CHAIN',
        message: 'hopChain must contain at least 1 platform',
      });
    } else {
      if (route.hopChain.length > RULE_PACK_V2_LIMITS.MAX_ROUTE_HOPS) {
        issues.push({
          path: 'content.route.hopChain',
          code: 'ROUTE_HOP_LIMIT_EXCEEDED',
          message: `hopChain exceeds max ${RULE_PACK_V2_LIMITS.MAX_ROUTE_HOPS} hops`,
        });
      }
      const seen = new Set<string>();
      for (const hop of route.hopChain) {
        if (!isPlatformId(hop)) {
          issues.push({
            path: 'content.route.hopChain',
            code: 'INVALID_HOP',
            message: `Invalid hop: ${String(hop)}`,
          });
        } else if (seen.has(hop)) {
          issues.push({
            path: 'content.route.hopChain',
            code: 'ROUTE_CYCLE_DETECTED',
            message: `Cycle detected in route hopChain at platform "${hop}"`,
          });
          break;
        } else {
          seen.add(hop);
        }
      }
    }
  }

  // Rounding
  const rounding = c.rounding as Record<string, unknown> | undefined;
  if (!rounding || !isRoundingMode(rounding.mode) || !isRoundingPoint(rounding.point)) {
    issues.push({
      path: 'content.rounding',
      code: 'INVALID_ROUNDING',
      message: 'Valid rounding policy required',
    });
  }

  // Royalty formula & optional tiers
  validateRoyaltyFormulaSpec(c.royaltyFormula, 'content.royaltyFormula', issues);

  if (c.royaltyTiers !== undefined) {
    if (!Array.isArray(c.royaltyTiers) || c.royaltyTiers.length === 0) {
      issues.push({
        path: 'content.royaltyTiers',
        code: 'INVALID_TIERS',
        message: 'royaltyTiers must be a non-empty array when provided',
      });
    } else if (c.royaltyTiers.length > RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS) {
      issues.push({
        path: 'content.royaltyTiers',
        code: 'TIER_LIMIT_EXCEEDED',
        message: `royaltyTiers exceeds max ${RULE_PACK_V2_LIMITS.MAX_BRACKETS_OR_TIERS} tiers`,
      });
    } else {
      for (let i = 0; i < c.royaltyTiers.length; i++) {
        const tier = c.royaltyTiers[i] as RoyaltyTierV2;
        const tPath = `content.royaltyTiers[${i}]`;
        if (
          typeof tier.minPriceMinor !== 'number' ||
          !Number.isSafeInteger(tier.minPriceMinor) ||
          tier.minPriceMinor < 0
        ) {
          issues.push({
            path: `${tPath}.minPriceMinor`,
            code: 'INVALID_PRICE',
            message: 'Invalid minPriceMinor',
          });
        }
        if (
          tier.maxPriceMinor !== null &&
          (typeof tier.maxPriceMinor !== 'number' ||
            !Number.isSafeInteger(tier.maxPriceMinor) ||
            tier.maxPriceMinor < tier.minPriceMinor)
        ) {
          issues.push({
            path: `${tPath}.maxPriceMinor`,
            code: 'INVALID_PRICE',
            message: 'Invalid maxPriceMinor',
          });
        }
        validateRoyaltyFormulaSpec(tier.formula, `${tPath}.formula`, issues);
      }
    }
  }

  if (c.printCostFormula !== undefined) {
    validatePrintCostFormulaSpec(
      c.printCostFormula as PrintCostFormulaSpec,
      'content.printCostFormula',
      issues,
    );
  }

  if (c.deliveryCostFormula !== undefined) {
    const del = c.deliveryCostFormula as Record<string, unknown>;
    if (!del || (del.kind !== 'none' && del.kind !== 'per_mb')) {
      issues.push({
        path: 'content.deliveryCostFormula',
        code: 'INVALID_DELIVERY_COST',
        message: 'deliveryCostFormula must be none or per_mb',
      });
    } else if (del.kind === 'per_mb' && !isNonNegativeDecimal(del.costPerMbDecimal)) {
      issues.push({
        path: 'content.deliveryCostFormula.costPerMbDecimal',
        code: 'INVALID_DECIMAL',
        message: 'Invalid costPerMbDecimal',
      });
    }
  }

  // Tax & Deduction Policy
  const tax = c.taxAndDeductionPolicy as Record<string, unknown> | undefined;
  if (
    !tax ||
    !['none', 'exclusive', 'inclusive_deducted_before_royalty'].includes(String(tax.vatHandling))
  ) {
    issues.push({
      path: 'content.taxAndDeductionPolicy.vatHandling',
      code: 'INVALID_VAT_HANDLING',
      message: 'Invalid vatHandling',
    });
  } else {
    for (const field of [
      'defaultVatRateDecimal',
      'returnsReserveRateDecimal',
      'withholdingTaxRateDecimal',
    ]) {
      if (tax[field] !== undefined && !isNonNegativeDecimal(tax[field])) {
        issues.push({
          path: `content.taxAndDeductionPolicy.${field}`,
          code: 'INVALID_DECIMAL',
          message: `Invalid ${field}`,
        });
      }
    }
  }

  // Eligibility
  const elig = c.eligibility as Record<string, unknown> | undefined;
  if (!elig || typeof elig !== 'object') {
    issues.push({
      path: 'content.eligibility',
      code: 'MISSING_ELIGIBILITY',
      message: 'eligibility is required',
    });
  } else {
    if (!isContractualEligibility(elig.contractualEligibility)) {
      issues.push({
        path: 'content.eligibility.contractualEligibility',
        code: 'INVALID_ELIGIBILITY',
        message: 'Invalid contractualEligibility',
      });
    }
    if (
      typeof elig.minListPriceMinor !== 'number' ||
      !Number.isSafeInteger(elig.minListPriceMinor) ||
      elig.minListPriceMinor < 0
    ) {
      issues.push({
        path: 'content.eligibility.minListPriceMinor',
        code: 'INVALID_PRICE',
        message: 'Invalid minListPriceMinor',
      });
    }
    if (
      typeof elig.maxListPriceMinor !== 'number' ||
      !Number.isSafeInteger(elig.maxListPriceMinor) ||
      elig.maxListPriceMinor < (elig.minListPriceMinor as number)
    ) {
      issues.push({
        path: 'content.eligibility.maxListPriceMinor',
        code: 'INVALID_PRICE',
        message: 'Invalid maxListPriceMinor',
      });
    }
  }

  // AST complexity check
  if (issues.length === 0) {
    const complexity = measureAstComplexity(content as RulePackContentV2);
    if (complexity.depth > RULE_PACK_V2_LIMITS.MAX_FORMULA_DEPTH) {
      issues.push({
        path: 'content',
        code: 'FORMULA_DEPTH_EXCEEDED',
        message: `Formula depth ${complexity.depth} exceeds max ${RULE_PACK_V2_LIMITS.MAX_FORMULA_DEPTH}`,
      });
    }
    if (complexity.nodes > RULE_PACK_V2_LIMITS.MAX_AST_NODES) {
      issues.push({
        path: 'content',
        code: 'AST_NODE_LIMIT_EXCEEDED',
        message: `AST node count ${complexity.nodes} exceeds max ${RULE_PACK_V2_LIMITS.MAX_AST_NODES}`,
      });
    }
  }

  return { valid: issues.length === 0, issues };
}

export function validateRulePackV2(pack: unknown): RulePackValidationResult {
  const issues: RulePackValidationIssue[] = [];
  if (!pack || typeof pack !== 'object') {
    return {
      valid: false,
      issues: [{ path: '', code: 'INVALID_PACK', message: 'RulePackV2 must be an object' }],
    };
  }
  const p = pack as Record<string, unknown>;
  if (!isUuidString(p.id)) {
    issues.push({ path: 'id', code: 'INVALID_ID', message: 'id must be a valid UUID' });
  }
  if (p.schemaVersion !== 2) {
    issues.push({
      path: 'schemaVersion',
      code: 'INVALID_SCHEMA_VERSION',
      message: 'schemaVersion must be 2',
    });
  }
  if (typeof p.packKey !== 'string' || p.packKey.trim().length === 0) {
    issues.push({ path: 'packKey', code: 'INVALID_PACK_KEY', message: 'packKey is required' });
  }
  if (typeof p.version !== 'string' || !isValidSemver(p.version)) {
    issues.push({
      path: 'version',
      code: 'INVALID_SEMVER',
      message: 'version must be valid SemVer',
    });
  }
  if (!isPlatformId(p.platformId)) {
    issues.push({ path: 'platformId', code: 'INVALID_ID', message: 'Invalid platformId' });
  }
  if (!isRouteId(p.routeId)) {
    issues.push({ path: 'routeId', code: 'INVALID_ID', message: 'Invalid routeId' });
  }
  if (!isTerritoryCode(p.territory)) {
    issues.push({ path: 'territory', code: 'INVALID_TERRITORY', message: 'Invalid territory' });
  }
  if (!isBookFormatV2(p.format)) {
    issues.push({ path: 'format', code: 'INVALID_FORMAT', message: 'Invalid format' });
  }
  if (!isPublishingCurrency(p.currency)) {
    issues.push({ path: 'currency', code: 'INVALID_CURRENCY', message: 'Invalid currency' });
  }
  if (!isBusinessModel(p.businessModel)) {
    issues.push({
      path: 'businessModel',
      code: 'INVALID_BUSINESS_MODEL',
      message: 'Invalid businessModel',
    });
  }
  if (!isCoverageStatus(p.coverageStatus)) {
    issues.push({
      path: 'coverageStatus',
      code: 'INVALID_COVERAGE_STATUS',
      message: 'Invalid coverageStatus',
    });
  }
  if (!isRulePackStatus(p.status)) {
    issues.push({ path: 'status', code: 'INVALID_STATUS', message: 'Invalid status' });
  }
  if (typeof p.effectiveFrom !== 'string' || !isValidCalendarDate(p.effectiveFrom)) {
    issues.push({
      path: 'effectiveFrom',
      code: 'INVALID_DATE',
      message: 'effectiveFrom must be YYYY-MM-DD',
    });
  }
  if (
    p.effectiveTo !== null &&
    (typeof p.effectiveTo !== 'string' || !isValidCalendarDate(p.effectiveTo))
  ) {
    issues.push({
      path: 'effectiveTo',
      code: 'INVALID_DATE',
      message: 'effectiveTo must be null or YYYY-MM-DD',
    });
  }
  if (
    typeof p.effectiveFrom === 'string' &&
    typeof p.effectiveTo === 'string' &&
    isValidCalendarDate(p.effectiveFrom) &&
    isValidCalendarDate(p.effectiveTo) &&
    p.effectiveTo < p.effectiveFrom
  ) {
    issues.push({
      path: 'effectiveTo',
      code: 'DATE_RANGE_INVALID',
      message: 'effectiveTo cannot precede effectiveFrom',
    });
  }
  if (p.sourceId !== null && !isSourceId(p.sourceId)) {
    issues.push({ path: 'sourceId', code: 'INVALID_ID', message: 'sourceId must be null or UUID' });
  }
  if (typeof p.sourceRetrievedAt !== 'string' || !isValidCalendarDate(p.sourceRetrievedAt)) {
    issues.push({
      path: 'sourceRetrievedAt',
      code: 'INVALID_DATE',
      message: 'sourceRetrievedAt must be YYYY-MM-DD',
    });
  }

  const contentRes = validateRulePackContentV2(p.content);
  if (!contentRes.valid) {
    issues.push(...contentRes.issues);
  } else if (
    typeof p.contentHash !== 'string' ||
    !verifyRulePackContentHash({ content: p.content, contentHash: p.contentHash })
  ) {
    issues.push({
      path: 'contentHash',
      code: 'CONTENT_HASH_MISMATCH',
      message: 'contentHash does not match RFC 8785 JCS hash of content',
    });
  }

  return { valid: issues.length === 0, issues };
}

export function parseRulePackV2(pack: unknown): RulePackV2 {
  const res = validateRulePackV2(pack);
  if (!res.valid) {
    throw new RulePackInvalidError(
      `Invalid RulePackV2: ${res.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`,
      res.issues,
    );
  }
  return pack as RulePackV2;
}

export function safeParseRulePackV2(
  pack: unknown,
): { success: true; data: RulePackV2 } | { success: false; error: RulePackInvalidError } {
  const res = validateRulePackV2(pack);
  if (!res.valid) {
    return {
      success: false,
      error: new RulePackInvalidError('Invalid RulePackV2', res.issues),
    };
  }
  return { success: true, data: pack as RulePackV2 };
}
