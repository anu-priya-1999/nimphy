import type {
  BookFormat,
  CaseId,
  CurrencyCode,
  MemoId,
  Provenance,
  RevisionId,
  RulePackId,
  RunId,
  ScenarioName,
} from '@nimphy/domain';

export const DOSSIER_SCHEMA_VERSION = '1.0.0' as const;
export const SUPPORTED_DOSSIER_SCHEMA_VERSIONS = Object.freeze([DOSSIER_SCHEMA_VERSION] as const);
export type DossierSchemaVersion = (typeof SUPPORTED_DOSSIER_SCHEMA_VERSIONS)[number];

export const DOSSIER_SECTION_IDS = Object.freeze([
  'business_case_context',
  'executive_summary',
  'calculation_inputs_and_provenance',
  'rule_pack_identity',
  'scenario_results',
  'break_even_analysis',
  'sensitivity_analysis',
  'evidence_and_missing_evidence',
  'uncertainties_and_assumptions',
  'investigation_questions',
  'required_disclaimers',
  'trace_appendix',
] as const);

export type DossierSectionId = (typeof DOSSIER_SECTION_IDS)[number];

export const DOSSIER_SECTION_TITLES: Readonly<Record<DossierSectionId, string>> = Object.freeze({
  business_case_context: 'Business Case Context',
  executive_summary: 'Executive Summary',
  calculation_inputs_and_provenance: 'Calculation Inputs and Provenance',
  rule_pack_identity: 'Rule Pack Identity',
  scenario_results: 'Scenario Results (Low / Base / High)',
  break_even_analysis: 'Break-Even Analysis',
  sensitivity_analysis: 'Sensitivity Analysis',
  evidence_and_missing_evidence: 'Evidence and Missing-Evidence Disclosures',
  uncertainties_and_assumptions: 'Uncertainties and Assumptions',
  investigation_questions: 'Questions to Investigate',
  required_disclaimers: 'Required Disclaimers',
  trace_appendix: 'Trace Appendix',
});

export const MEMO_SECTION_HEADING_LABELS: Readonly<Record<string, string>> = Object.freeze({
  executive_summary: 'Executive Summary',
  scenario_comparison: 'Scenario Comparison',
  break_even_analysis: 'Break-Even Analysis',
  sensitivity_drivers: 'Sensitivity Drivers',
  evidence_and_assumptions: 'Evidence and Assumptions',
});

/**
 * Money DTO supplied at the application boundary.
 * When `formatted` is provided by an authoritative upstream formatter, it is preserved verbatim.
 */
export interface DossierMoneyInput {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly formatted?: string;
}

/**
 * Canonical, immutable money snapshot stored in an assembled dossier.
 */
export interface DossierMoneySnapshot {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly formatted: string;
}

export interface DossierRuleRefInput {
  readonly id: RulePackId | string;
  readonly packKey: string;
  readonly version: string;
  readonly contentHash: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface DossierRuleRefSnapshot {
  readonly id: RulePackId;
  readonly packKey: string;
  readonly version: string;
  readonly contentHash: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface DossierBusinessCaseInput {
  readonly caseId: CaseId | string;
  readonly title: string;
  readonly revisionId: RevisionId | string;
  readonly revisionNo?: number;
  readonly inputsHash?: string;
}

export interface DossierBusinessCaseSnapshot {
  readonly caseId: CaseId;
  readonly title: string;
  readonly revisionId: RevisionId;
  readonly revisionNo?: number;
  readonly inputsHash?: string;
}

export interface DossierScenarioInput {
  readonly scenarioName: ScenarioName;
  readonly units: number;
  readonly listPrice: DossierMoneyInput;
  readonly revenue: DossierMoneyInput;
  readonly grossRoyalty: DossierMoneyInput;
  readonly applicableCost: DossierMoneyInput;
  readonly netContribution: DossierMoneyInput;
}

export interface DossierScenarioSnapshot {
  readonly scenarioName: ScenarioName;
  readonly units: number;
  readonly listPrice: DossierMoneySnapshot;
  readonly revenue: DossierMoneySnapshot;
  readonly grossRoyalty: DossierMoneySnapshot;
  readonly applicableCost: DossierMoneySnapshot;
  readonly netContribution: DossierMoneySnapshot;
}

export interface DossierScenarioOrdering {
  readonly areInputsMonotonicallyOrdered: boolean;
  readonly areTotalsMonotonicallyOrdered: boolean;
  readonly netContributionOrderingSatisfied: boolean;
  readonly revenueOrderingSatisfied: boolean;
}

export interface DossierScenariosInput {
  readonly low: DossierScenarioInput;
  readonly base: DossierScenarioInput;
  readonly high: DossierScenarioInput;
  readonly ordering: DossierScenarioOrdering;
}

export interface DossierScenariosSnapshot {
  readonly low: DossierScenarioSnapshot;
  readonly base: DossierScenarioSnapshot;
  readonly high: DossierScenarioSnapshot;
  readonly ordering: DossierScenarioOrdering;
}

export type DossierBreakEvenUnreachableReason = 'ZERO_CONTRIBUTION' | 'NEGATIVE_CONTRIBUTION';

export type DossierBreakEvenInput =
  | {
      readonly reachable: true;
      readonly units: number;
      readonly revenue: DossierMoneyInput;
      readonly fixedCost: DossierMoneyInput;
      readonly unitContribution: DossierMoneyInput | null;
    }
  | {
      readonly reachable: false;
      readonly unreachableReason: DossierBreakEvenUnreachableReason;
      readonly fixedCost: DossierMoneyInput;
      readonly unitContribution: DossierMoneyInput | null;
    };

export type DossierBreakEvenSnapshot =
  | {
      readonly reachable: true;
      readonly units: number;
      readonly revenue: DossierMoneySnapshot;
      readonly fixedCost: DossierMoneySnapshot;
      readonly unitContribution: DossierMoneySnapshot | null;
    }
  | {
      readonly reachable: false;
      readonly unreachableReason: DossierBreakEvenUnreachableReason;
      readonly fixedCost: DossierMoneySnapshot;
      readonly unitContribution: DossierMoneySnapshot | null;
    };

export interface DossierSensitivityDriverInput {
  readonly rank: number;
  readonly driver: string;
  readonly perturbation: string;
  readonly baselineNetContribution: DossierMoneyInput;
  readonly lowerNetContribution: DossierMoneyInput;
  readonly upperNetContribution: DossierMoneyInput;
  readonly deltaLower: DossierMoneyInput;
  readonly deltaUpper: DossierMoneyInput;
  readonly impactScore: DossierMoneyInput;
}

export interface DossierSensitivityDriverSnapshot {
  readonly rank: number;
  readonly driver: string;
  readonly perturbation: string;
  readonly baselineNetContribution: DossierMoneySnapshot;
  readonly lowerNetContribution: DossierMoneySnapshot;
  readonly upperNetContribution: DossierMoneySnapshot;
  readonly deltaLower: DossierMoneySnapshot;
  readonly deltaUpper: DossierMoneySnapshot;
  readonly impactScore: DossierMoneySnapshot;
}

export interface DossierSensitivityInput {
  readonly rankingMetric: string;
  readonly rankedDrivers: readonly DossierSensitivityDriverInput[];
}

export interface DossierSensitivitySnapshot {
  readonly rankingMetric: string;
  readonly rankedDrivers: readonly DossierSensitivityDriverSnapshot[];
}

export interface DossierProvenanceEntry {
  readonly field: string;
  readonly provenance: Provenance;
}

export interface DossierEvidenceItemInput {
  readonly revisionId?: RevisionId | string;
  readonly kind: string;
  readonly fieldPath: string | null;
  readonly provenance: Provenance;
  readonly summary: string;
  readonly sourceRef: string | null;
  readonly capturedAt?: string | null;
}

export interface DossierEvidenceItemSnapshot {
  readonly kind: string;
  readonly fieldPath: string | null;
  readonly provenance: Provenance;
  readonly summary: string;
  readonly sourceRef: string | null;
  readonly capturedAt: string | null;
}

export interface DossierMemoParagraph {
  readonly text: string;
  readonly numberRefs: readonly string[];
}

export interface DossierMemoSection {
  readonly heading: string;
  readonly paragraphs: readonly DossierMemoParagraph[];
}

/**
 * Minimum structural snapshot required from a memo that has already passed
 * `validateMemoDraftResult` at the application boundary (memo_draft@1.0.0).
 */
export interface DossierMemoContentSnapshot {
  readonly summary: string;
  readonly sections: readonly DossierMemoSection[];
  readonly uncertainties: readonly string[];
  readonly missingEvidenceNotes: readonly string[];
  readonly questionsToInvestigate: readonly string[];
  readonly disclaimerAcknowledged: true;
}

export interface DossierMemoSnapshotInput {
  readonly memoId: MemoId | string;
  readonly runId: RunId | string;
  readonly revisionId?: RevisionId | string;
  readonly promptId: string;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly validationStatus: 'passed';
  readonly content: DossierMemoContentSnapshot;
}

export interface DossierMemoSnapshot {
  readonly memoId: MemoId;
  readonly runId: RunId;
  readonly promptId: string;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly validationStatus: 'passed';
  readonly content: DossierMemoContentSnapshot;
}

export interface DossierRunSnapshotInput {
  readonly runId: RunId | string;
  readonly revisionId: RevisionId | string;
  readonly engineVersion: string;
  readonly asOf: string;
  readonly resultsHash: string;
  readonly createdAt?: string;
  readonly ruleRef: DossierRuleRefInput;
  readonly scenarios: DossierScenariosInput;
  readonly breakEven: DossierBreakEvenInput;
  readonly sensitivity: DossierSensitivityInput;
  readonly provenance: readonly DossierProvenanceEntry[];
  readonly missingEvidence: readonly string[];
  readonly disclaimer: string;
  readonly trace?: Readonly<Record<string, unknown>>;
}

export interface DossierAssemblyInput {
  readonly schemaVersion?: string;
  readonly businessCase: DossierBusinessCaseInput;
  readonly run: DossierRunSnapshotInput;
  readonly memo: DossierMemoSnapshotInput | null;
  readonly evidenceItems?: readonly DossierEvidenceItemInput[];
}

/**
 * Presentation-only metadata separated from authoritative source data.
 */
export interface DossierPresentationMetadata {
  readonly sectionOrder: readonly DossierSectionId[];
  readonly sectionTitles: Readonly<Record<DossierSectionId, string>>;
  readonly memoHeadingLabels: Readonly<Record<string, string>>;
  readonly illustrativeNotice: string;
}

/**
 * Canonical, deeply frozen dossier representation produced by pure assembly.
 */
export interface DossierDocument {
  readonly schemaVersion: DossierSchemaVersion;
  readonly identity: {
    readonly runId: RunId;
    readonly revisionId: RevisionId;
    readonly caseId: CaseId;
    readonly revisionNo?: number;
    readonly inputsHash?: string;
    readonly engineVersion: string;
    readonly asOf: string;
    readonly resultsHash: string;
    readonly runCreatedAt?: string;
  };
  readonly businessCase: DossierBusinessCaseSnapshot;
  readonly ruleRef: DossierRuleRefSnapshot;
  readonly memo: DossierMemoSnapshot | null;
  readonly scenarios: DossierScenariosSnapshot;
  readonly breakEven: DossierBreakEvenSnapshot;
  readonly sensitivity: DossierSensitivitySnapshot;
  readonly provenance: readonly DossierProvenanceEntry[];
  readonly evidenceItems: readonly DossierEvidenceItemSnapshot[];
  readonly missingEvidence: readonly string[];
  readonly estimatesAndAssumptions: readonly DossierProvenanceEntry[];
  readonly uncertainties: readonly string[];
  readonly questionsToInvestigate: readonly string[];
  readonly disclaimer: string;
  readonly trace?: Readonly<Record<string, unknown>>;
  readonly presentation: DossierPresentationMetadata;
}
