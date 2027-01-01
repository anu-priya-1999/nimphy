import type {
  ContractualCommercialTerms,
  ContractualSnapshotRef,
  CoverageScope,
} from '@nimphy/domain';
import { CalcContractConflictError } from '../errors/calc-error';
import type { CalcRulePackV2, V2PerUnitInput } from './types';

function isWithinEffectiveWindow(
  effectiveFrom: string,
  effectiveTo: string | null,
  asOfDate: string,
): boolean {
  return effectiveFrom <= asOfDate && (effectiveTo === null || asOfDate <= effectiveTo);
}

function matchesScope(scope: CoverageScope, pack: CalcRulePackV2): boolean {
  if (scope.platformId !== pack.platformId) return false;
  if (scope.routeId !== undefined && scope.routeId !== pack.routeId) return false;
  if (scope.territory !== undefined && scope.territory !== pack.territory) return false;
  if (scope.format !== undefined && scope.format !== pack.format) return false;
  if (scope.currency !== undefined && scope.currency !== pack.currency) return false;
  if (scope.variantKey !== undefined && scope.variantKey !== pack.variantKey) return false;
  if (scope.businessModel !== undefined && scope.businessModel !== pack.businessModel) return false;
  return true;
}

export interface ResolvedCommercialAuthority {
  readonly effectiveTerms: ContractualCommercialTerms;
  readonly agreementSnapshot: ContractualSnapshotRef | null;
  readonly amendmentSnapshot: ContractualSnapshotRef | null;
}

/**
 * Resolves commercial authority with strict binding precedence (ADR-030 §B):
 *   1. Verified ContractualAmendment (must reference exact agreementId, scoped, active)
 *   2. Verified ContractualAgreement (scoped, active)
 *   3. Public RulePackV2
 *
 * Fails closed on overlapping agreements, overlapping amendments, orphaned amendments,
 * or userScenarioOverrides attempting to supersede binding commercial terms.
 */
export function resolveCommercialAuthority(
  pack: CalcRulePackV2,
  input: V2PerUnitInput,
): ResolvedCommercialAuthority {
  const activeAgreements = (input.agreements ?? []).filter(
    (a) =>
      a.verificationStatus === 'verified' &&
      isWithinEffectiveWindow(a.effectiveFrom, a.effectiveTo, input.asOfDate) &&
      matchesScope(a.coverageScope, pack),
  );

  if (activeAgreements.length > 1) {
    throw new CalcContractConflictError(
      'OVERLAPPING_AGREEMENTS',
      `Multiple verified ContractualAgreements overlap for platform=${pack.platformId} at ${input.asOfDate}`,
      { agreementIds: activeAgreements.map((a) => a.id) },
    );
  }

  const activeAgreement = activeAgreements[0] ?? null;

  const matchingAmendments = (input.amendments ?? []).filter(
    (am) =>
      am.verificationStatus === 'verified' &&
      isWithinEffectiveWindow(am.effectiveFrom, am.effectiveTo, input.asOfDate) &&
      matchesScope(am.coverageScope, pack),
  );

  if (matchingAmendments.length > 0 && !activeAgreement) {
    throw new CalcContractConflictError(
      'ORPHANED_AMENDMENT',
      'ContractualAmendment cannot apply without a matching active verified ContractualAgreement',
      { amendmentIds: matchingAmendments.map((a) => a.id) },
    );
  }

  if (activeAgreement) {
    for (const am of matchingAmendments) {
      if (am.agreementId !== activeAgreement.id) {
        throw new CalcContractConflictError(
          'AMENDMENT_AGREEMENT_MISMATCH',
          `ContractualAmendment ${am.id} references agreement ${am.agreementId}, not active agreement ${activeAgreement.id}`,
        );
      }
    }
  }

  if (matchingAmendments.length > 1) {
    throw new CalcContractConflictError(
      'OVERLAPPING_AMENDMENTS',
      `Multiple verified ContractualAmendments overlap for agreement ${activeAgreement!.id} at ${input.asOfDate}`,
      { amendmentIds: matchingAmendments.map((a) => a.id) },
    );
  }

  const activeAmendment = matchingAmendments[0] ?? null;

  // User scenario overrides can NEVER supersede binding contractual or rule-pack rates
  if (
    input.userScenarioOverrides &&
    (input.userScenarioOverrides.royaltyRateDecimal !== undefined ||
      input.userScenarioOverrides.wholesaleDiscountRateDecimal !== undefined)
  ) {
    throw new CalcContractConflictError(
      'USER_OVERRIDE_FORBIDDEN',
      'CaseRevision userScenarioOverrides cannot supersede binding ContractualAgreement, ContractualAmendment, or RulePack commercial terms',
    );
  }

  const effectiveTerms: ContractualCommercialTerms = {
    ...(activeAgreement ? activeAgreement.terms : {}),
    ...(activeAmendment ? activeAmendment.terms : {}),
  };

  return {
    effectiveTerms,
    agreementSnapshot: activeAgreement
      ? {
          id: activeAgreement.id,
          version: activeAgreement.agreementVersion,
          contentHash: activeAgreement.contentHash,
          effectiveFrom: activeAgreement.effectiveFrom,
          effectiveTo: activeAgreement.effectiveTo,
        }
      : null,
    amendmentSnapshot: activeAmendment
      ? {
          id: activeAmendment.id,
          version: activeAmendment.amendmentVersion,
          contentHash: activeAmendment.contentHash,
          effectiveFrom: activeAmendment.effectiveFrom,
          effectiveTo: activeAmendment.effectiveTo,
        }
      : null,
  };
}
