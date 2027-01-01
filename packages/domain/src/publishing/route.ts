import type { PlatformId, RouteId, TerritoryCode } from '../identifiers/branded-ids';
import type { PublishingCurrencyCode } from '../money/currency';
import type { BookFormatV2 } from '../types';
import type { BusinessModel, ContractualEligibility, CoverageStatus } from './platform';

/**
 * Fee basis for aggregator/channel pass-through calculations (prevents double-counting).
 */
export const FEE_BASES = Object.freeze(['of_retail_list', 'of_downstream_net'] as const);
export type FeeBasis = (typeof FEE_BASES)[number];

export function isFeeBasis(value: unknown): value is FeeBasis {
  return typeof value === 'string' && (FEE_BASES as readonly string[]).includes(value);
}

/**
 * Explicit calculation basis declaring the monetary stage to which a rate applies.
 */
export const CALCULATION_BASES = Object.freeze([
  'of_retail_list',
  'of_tax_excluded_list',
  'of_downstream_net',
  'of_gross_profit',
  'fixed_per_unit',
  'per_consumption_unit',
] as const);
export type CalculationBasis = (typeof CALCULATION_BASES)[number];

export function isCalculationBasis(value: unknown): value is CalculationBasis {
  return typeof value === 'string' && (CALCULATION_BASES as readonly string[]).includes(value);
}

/**
 * Physical or digital format variant attributes (e.g., ink/paper/trim/binding).
 */
export interface FormatVariant {
  readonly variantKey: string;
  readonly inkType?: string;
  readonly paperType?: string;
  readonly trimSize?: string;
  readonly bindingType?: string;
}

/**
 * Extensible configuration-level coverage identity (ADR-030 §4A, OQ-005).
 */
export interface CoverageDimensions {
  readonly platformId: PlatformId;
  readonly routeId: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly variantKey: string;
  readonly businessModel: BusinessModel;
  readonly contractualEligibility: ContractualEligibility;
}

/**
 * Single-route-per-sale distribution route definition (DAG, max 4 hops).
 */
export interface DistributionRoute {
  readonly routeId: RouteId;
  readonly originPlatformId: PlatformId;
  readonly downstreamPlatformId: PlatformId | null;
  readonly hopChain: readonly PlatformId[];
  readonly hopCount: number;
  readonly businessModel: BusinessModel;
  readonly feeBasis: FeeBasis;
  readonly coverageStatus: CoverageStatus;
}

export const MAX_DISTRIBUTION_ROUTE_HOPS = 4;

/**
 * Validates distribution route DAG integrity:
 * - 1 <= hopChain.length <= 4
 * - hopCount === hopChain.length
 * - No cycles (all platform IDs in hopChain are distinct)
 * - hopChain[0] === originPlatformId
 * - If downstreamPlatformId is non-null, hopChain[hopChain.length - 1] === downstreamPlatformId and downstreamPlatformId !== originPlatformId
 */
export function validateDistributionRoute(route: DistributionRoute): readonly string[] {
  const issues: string[] = [];
  if (route.hopChain.length < 1 || route.hopChain.length > MAX_DISTRIBUTION_ROUTE_HOPS) {
    issues.push(
      `Distribution route "${route.routeId}" hopChain length (${route.hopChain.length}) must be between 1 and ${MAX_DISTRIBUTION_ROUTE_HOPS}.`,
    );
  }
  if (route.hopCount !== route.hopChain.length) {
    issues.push(
      `Distribution route "${route.routeId}" hopCount (${route.hopCount}) must equal hopChain.length (${route.hopChain.length}).`,
    );
  }
  const seen = new Set<string>();
  for (const hop of route.hopChain) {
    if (seen.has(hop)) {
      issues.push(`Distribution route "${route.routeId}" contains a cycle at platform "${hop}".`);
      break;
    }
    seen.add(hop);
  }
  if (route.hopChain.length > 0 && route.hopChain[0] !== route.originPlatformId) {
    issues.push(
      `Distribution route "${route.routeId}" hopChain[0] ("${route.hopChain[0]}") must match originPlatformId ("${route.originPlatformId}").`,
    );
  }
  if (route.downstreamPlatformId !== null) {
    if (route.downstreamPlatformId === route.originPlatformId) {
      issues.push(
        `Distribution route "${route.routeId}" downstreamPlatformId cannot equal originPlatformId ("${route.originPlatformId}").`,
      );
    }
    const lastHop = route.hopChain[route.hopChain.length - 1];
    if (route.hopChain.length > 0 && lastHop !== route.downstreamPlatformId) {
      issues.push(
        `Distribution route "${route.routeId}" last hop ("${lastHop}") must match downstreamPlatformId ("${route.downstreamPlatformId}").`,
      );
    }
  }
  return issues;
}
