import type {
  AgreementId,
  AmendmentId,
  PlatformId,
  RouteId,
  RulePackId,
  TerritoryCode,
  UserId,
} from '../identifiers/branded-ids';
import type { PublishingCurrencyCode } from '../money/currency';
import type { BookFormatV2 } from '../types';
import type { FxRateSnapshot } from './fx';
import type { BusinessModel } from './platform';

export const VERIFICATION_STATUSES = Object.freeze([
  'pending_verification',
  'verified',
  'expired',
  'revoked',
] as const);
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export function isVerificationStatus(value: unknown): value is VerificationStatus {
  return typeof value === 'string' && (VERIFICATION_STATUSES as readonly string[]).includes(value);
}

/**
 * Configuration scope to which a contractual agreement or amendment applies.
 * Amendments cannot act as global overrides; they must declare explicit scope.
 */
export interface CoverageScope {
  readonly platformId: PlatformId;
  readonly routeId?: RouteId;
  readonly territory?: TerritoryCode;
  readonly format?: BookFormatV2;
  readonly currency?: PublishingCurrencyCode;
  readonly variantKey?: string;
  readonly businessModel?: BusinessModel;
}

/**
 * Negotiated commercial terms attached to a verified agreement or amendment.
 */
export interface ContractualCommercialTerms {
  readonly royaltyRateDecimal?: string;
  readonly wholesaleDiscountRateDecimal?: string;
  readonly marketAccessFeeRateDecimal?: string;
  readonly authorShareRateDecimal?: string;
  readonly channelFeeRateDecimal?: string;
  readonly creatorShareRateDecimal?: string;
  readonly fixedPrintCostMinor?: number;
  readonly deliveryRatePerMbDecimal?: string;
}

/**
 * Publisher/account-level verified contractual agreement (P-06 userId isolated).
 */
export interface ContractualAgreement {
  readonly id: AgreementId;
  readonly userId: UserId;
  readonly platformId: PlatformId;
  readonly agreementKey: string;
  readonly agreementVersion: number;
  readonly supersedesAgreementId: AgreementId | null;
  readonly verificationStatus: VerificationStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly coverageScope: CoverageScope;
  readonly terms: ContractualCommercialTerms;
  readonly contentHash: string;
  readonly sourceRef: string;
}

/**
 * Transaction/title-specific executed contractual amendment.
 * Must identify the exact agreement it amends (`agreementId`), carry its own effective
 * period and configuration scope, and can never act as a globally applicable override.
 */
export interface ContractualAmendment {
  readonly id: AmendmentId;
  readonly userId: UserId;
  readonly agreementId: AgreementId;
  readonly platformId: PlatformId;
  readonly amendmentKey: string;
  readonly amendmentVersion: number;
  readonly supersedesAmendmentId: AmendmentId | null;
  readonly verificationStatus: VerificationStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly coverageScope: CoverageScope;
  readonly terms: ContractualCommercialTerms;
  readonly contentHash: string;
  readonly executedEvidenceRef: string;
}

export interface ContractualSnapshotRef {
  readonly id: string;
  readonly version: number;
  readonly contentHash: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
}

/**
 * Immutable execution manifest persisted alongside v2 calculation runs for bit-for-bit replay.
 */
export interface CalculationExecutionManifest {
  readonly engineVersion: string;
  readonly formulaEvaluatorVersion: 'v1-legacy' | 'v2-rational-1.0';
  readonly rulePackSchemaVersion: 1 | 2;
  readonly rulePackId: RulePackId;
  readonly rulePackVersion: string;
  readonly rulePackContentHash: string;
  readonly requestParamsHash: string;
  readonly fxSnapshot: FxRateSnapshot | null;
  readonly contractualAgreementSnapshot: ContractualSnapshotRef | null;
  readonly contractualAmendmentSnapshot: ContractualSnapshotRef | null;
}

/**
 * Checks whether two [effectiveFrom, effectiveTo] calendar-date intervals overlap.
 * Note: effectiveTo is exclusive or inclusive? In Nimphy RulePacks & agreements,
 * effectiveTo > effectiveFrom and intervals [aFrom, aTo] and [bFrom, bTo] overlap if
 * (aTo === null || bFrom <= aTo) && (bTo === null || aFrom <= bTo) (inclusive date boundary)
 * or strictly if effectiveTo is exclusive; using inclusive check catches any boundary collision.
 */
export function effectivePeriodsOverlap(
  aFrom: string,
  aTo: string | null,
  bFrom: string,
  bTo: string | null,
): boolean {
  const aBeforeBEnd = bTo === null || aFrom <= bTo;
  const bBeforeAEnd = aTo === null || bFrom <= aTo;
  return aBeforeBEnd && bBeforeAEnd;
}

/**
 * Checks whether two CoverageScope objects can match the same configuration
 * (i.e. on every dimension where both specify a value, the values are equal).
 */
export function coverageScopesOverlap(a: CoverageScope, b: CoverageScope): boolean {
  if (a.platformId !== b.platformId) return false;
  if (a.routeId && b.routeId && a.routeId !== b.routeId) return false;
  if (a.territory && b.territory && a.territory !== b.territory) return false;
  if (a.format && b.format && a.format !== b.format) return false;
  if (a.currency && b.currency && a.currency !== b.currency) return false;
  if (a.variantKey && b.variantKey && a.variantKey !== b.variantKey) return false;
  if (a.businessModel && b.businessModel && a.businessModel !== b.businessModel) return false;
  return true;
}

/**
 * Verifies that an amendment's scope inherits and does not widen its parent agreement's
 * explicit scope constraints, and that its effective period falls within the parent's bounds
 * when the parent defines an effectiveTo.
 */
export function validateAmendmentScopeInheritance(
  parent: Pick<
    ContractualAgreement,
    'platformId' | 'userId' | 'coverageScope' | 'effectiveFrom' | 'effectiveTo'
  >,
  amendment: Pick<
    ContractualAmendment,
    'platformId' | 'userId' | 'coverageScope' | 'effectiveFrom' | 'effectiveTo'
  >,
): readonly string[] {
  const issues: string[] = [];
  if (amendment.userId !== parent.userId) {
    issues.push('Amendment userId must match parent agreement userId.');
  }
  if (amendment.platformId !== parent.platformId) {
    issues.push('Amendment platformId must match parent agreement platformId.');
  }
  if (amendment.coverageScope.platformId !== parent.coverageScope.platformId) {
    issues.push(
      'Amendment coverageScope.platformId must match parent agreement coverageScope.platformId.',
    );
  }

  const dims: readonly (keyof Omit<CoverageScope, 'platformId'>)[] = [
    'routeId',
    'territory',
    'format',
    'currency',
    'variantKey',
    'businessModel',
  ];
  for (const dim of dims) {
    const parentVal = parent.coverageScope[dim];
    const amendVal = amendment.coverageScope[dim];
    if (parentVal !== undefined && amendVal !== parentVal) {
      issues.push(
        `Amendment coverageScope.${String(dim)} ("${String(amendVal ?? '<unset>')}") must inherit parent constraint ("${String(parentVal)}").`,
      );
    }
  }

  if (amendment.effectiveFrom < parent.effectiveFrom) {
    issues.push(
      `Amendment effectiveFrom (${amendment.effectiveFrom}) cannot precede parent agreement effectiveFrom (${parent.effectiveFrom}).`,
    );
  }
  if (parent.effectiveTo !== null) {
    if (amendment.effectiveTo === null || amendment.effectiveTo > parent.effectiveTo) {
      issues.push(
        `Amendment effectiveTo (${amendment.effectiveTo ?? 'null'}) cannot exceed parent agreement effectiveTo (${parent.effectiveTo}).`,
      );
    }
  }

  return issues;
}
