import type { BookFormat, CurrencyCode, Provenance, ScenarioName } from '@nimphy/domain';
import type { MoneyInputDto, NumberTokenRegistry } from '../tokens/number-token-registry';

export interface ContextRuleRefInput {
  readonly packKey: string;
  readonly version: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface ContextScenarioInput {
  readonly scenarioName: ScenarioName;
  readonly units: number;
  readonly listPrice: MoneyInputDto;
  readonly revenue: MoneyInputDto;
  readonly grossRoyalty: MoneyInputDto;
  readonly applicableCost: MoneyInputDto;
  readonly netContribution: MoneyInputDto;
}

export interface ContextScenarioOrderingInput {
  readonly areInputsMonotonicallyOrdered: boolean;
  readonly areTotalsMonotonicallyOrdered: boolean;
  readonly netContributionOrderingSatisfied: boolean;
  readonly revenueOrderingSatisfied: boolean;
}

export interface ContextScenariosInput {
  readonly low: ContextScenarioInput;
  readonly base: ContextScenarioInput;
  readonly high: ContextScenarioInput;
  readonly ordering: ContextScenarioOrderingInput;
}

export type BreakEvenUnreachableReason = 'ZERO_CONTRIBUTION' | 'NEGATIVE_CONTRIBUTION';

export type ContextBreakEvenInput =
  | {
      readonly reachable: true;
      readonly units: number;
      readonly revenue: MoneyInputDto;
      readonly fixedCost: MoneyInputDto;
      readonly unitContribution: MoneyInputDto | null;
    }
  | {
      readonly reachable: false;
      readonly unreachableReason: BreakEvenUnreachableReason;
      readonly fixedCost: MoneyInputDto;
      readonly unitContribution: MoneyInputDto | null;
    };

export interface ContextSensitivityDriverInput {
  readonly rank: number;
  readonly driver: string;
  readonly perturbation: string;
  readonly baselineNetContribution: MoneyInputDto;
  readonly lowerNetContribution: MoneyInputDto;
  readonly upperNetContribution: MoneyInputDto;
  readonly deltaLower: MoneyInputDto;
  readonly deltaUpper: MoneyInputDto;
  readonly impactScore: MoneyInputDto;
}

export interface ContextSensitivityInput {
  readonly rankingMetric: string;
  readonly rankedDrivers: readonly ContextSensitivityDriverInput[];
}

export interface ContextEvidenceItemInput {
  readonly kind: string;
  readonly fieldPath: string;
  readonly provenance: Provenance;
  readonly summary: string;
}

/**
 * Read-only input contract for building sanitized LLM model context.
 * Intentionally excludes userId, caseId, revisionId, runId, email, and secrets.
 */
export interface ModelContextInput {
  readonly asOf: string;
  readonly ruleRef: ContextRuleRefInput;
  readonly scenarios: ContextScenariosInput;
  readonly breakEven: ContextBreakEvenInput;
  readonly sensitivity: ContextSensitivityInput;
  readonly provenanceMap: Readonly<Record<string, Provenance>>;
  readonly missingEvidence: readonly string[];
  readonly evidenceItems?: readonly ContextEvidenceItemInput[];
}

export interface SanitizedEvidenceSummary {
  readonly kind: string;
  readonly fieldPath: string;
  readonly provenance: Provenance;
  readonly summary: string;
  readonly truncated: boolean;
}

export interface SanitizedProvenanceEntry {
  readonly field: string;
  readonly provenance: Provenance;
}

export interface SanitizedModelContext {
  readonly asOf: string;
  readonly ruleRef: ContextRuleRefInput;
  readonly scenarios: {
    readonly low: Readonly<Record<string, string>>;
    readonly base: Readonly<Record<string, string>>;
    readonly high: Readonly<Record<string, string>>;
    readonly ordering: ContextScenarioOrderingInput;
  };
  readonly breakEven: {
    readonly reachable: boolean;
    readonly unreachableReason?: BreakEvenUnreachableReason;
    readonly unitsToken?: string;
    readonly revenueToken?: string;
    readonly fixedCostToken: string;
    readonly unitContributionToken: string | null;
  };
  readonly sensitivity: {
    readonly rankingMetric: string;
    readonly rankedDrivers: readonly {
      readonly rank: number;
      readonly driver: string;
      readonly rankToken: string;
      readonly perturbationToken: string;
      readonly baselineNetContributionToken: string;
      readonly lowerNetContributionToken: string;
      readonly upperNetContributionToken: string;
      readonly deltaLowerToken: string;
      readonly deltaUpperToken: string;
      readonly impactScoreToken: string;
    }[];
  };
  readonly provenance: readonly SanitizedProvenanceEntry[];
  readonly hasUncertainty: boolean;
  readonly missingEvidence: readonly string[];
  readonly evidenceSummaries: readonly SanitizedEvidenceSummary[];
  readonly disclaimer: string;
}

export interface BuiltModelContext {
  readonly context: SanitizedModelContext;
  readonly tokenRegistry: NumberTokenRegistry;
  readonly serializedCalculationBlock: string;
  readonly serializedEvidenceBlock: string;
}
