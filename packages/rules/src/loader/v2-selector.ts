import type {
  BookFormatV2,
  BusinessModel,
  CoverageStatus,
  PlatformId,
  PublishingCurrencyCode,
  RouteId,
  TerritoryCode,
} from '@nimphy/domain';
import { RulePackNotFoundError } from '../errors/rule-pack-error';
import { compareSemver } from '../schema/semver';
import type { RulePackStatus } from '../schema/types';
import type { RulePackV2 } from '../schema/v2-types';
import { normalizeAsOfDate } from './selector';

export interface RulePackV2SelectionCriteria {
  readonly platformId: PlatformId;
  readonly routeId?: RouteId;
  readonly territory: TerritoryCode;
  readonly format: BookFormatV2;
  readonly currency: PublishingCurrencyCode;
  readonly variantKey?: string;
  readonly businessModel?: BusinessModel;
  readonly asOf: string | Date;
  readonly status?: RulePackStatus;
  readonly allowedCoverageStatuses?: readonly CoverageStatus[];
}

/**
 * Finds all matching RulePackV2 records sorted by SemVer descending.
 * Defaults to fail-closed `production_supported` coverageStatus unless explicitly overridden.
 */
export function findRulePacksV2(
  packs: Iterable<RulePackV2>,
  criteria: RulePackV2SelectionCriteria,
): RulePackV2[] {
  const asOfStr = normalizeAsOfDate(criteria.asOf);
  const targetStatus = criteria.status ?? 'published';
  const allowedCoverage = criteria.allowedCoverageStatuses ?? ['production_supported'];

  const matches: RulePackV2[] = [];

  for (const pack of packs) {
    if (pack.platformId !== criteria.platformId) continue;
    if (criteria.routeId !== undefined && pack.routeId !== criteria.routeId) continue;
    if (pack.territory !== criteria.territory) continue;
    if (pack.format !== criteria.format) continue;
    if (pack.currency !== criteria.currency) continue;
    if (criteria.variantKey !== undefined && pack.variantKey !== criteria.variantKey) continue;
    if (criteria.businessModel !== undefined && pack.businessModel !== criteria.businessModel)
      continue;
    if (pack.status !== targetStatus) continue;
    if (!allowedCoverage.includes(pack.coverageStatus)) continue;
    if (pack.effectiveFrom > asOfStr) continue;
    if (pack.effectiveTo !== null && asOfStr > pack.effectiveTo) continue;
    matches.push(pack);
  }

  matches.sort((a, b) => compareSemver(b.version, a.version));
  return matches;
}

/**
 * Selects the highest-SemVer RulePackV2 matching the configuration criteria and asOf date.
 * Fails closed with RulePackNotFoundError if no supported configuration matches.
 */
export function selectRulePackV2(
  packs: Iterable<RulePackV2>,
  criteria: RulePackV2SelectionCriteria,
): RulePackV2 {
  const matches = findRulePacksV2(packs, criteria);
  if (matches.length === 0) {
    throw new RulePackNotFoundError(
      `No supported RulePackV2 found for platform=${criteria.platformId}, territory=${criteria.territory}, format=${criteria.format}, currency=${criteria.currency}, asOf=${String(criteria.asOf)}`,
      { ...criteria },
    );
  }
  return matches[0]!;
}
