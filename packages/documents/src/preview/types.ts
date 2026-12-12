import type { BookFormat, CaseId, CurrencyCode, RevisionId, RunId } from '@nimphy/domain';
import type { DossierBreakEvenUnreachableReason, DossierMoneySnapshot } from '../dossier/types';

export const DOSSIER_PREVIEW_SCHEMA_VERSION = '1.0.0' as const;
export type DossierPreviewSchemaVersion = typeof DOSSIER_PREVIEW_SCHEMA_VERSION;

export const DOSSIER_PREVIEW_NOTICE_TEXT =
  'Free deterministic preview (OQ-004). Detailed scenario tables, sensitivity analysis, calculation trace, full evidence items, and AI-generated memo content are excluded from this preview.' as const;

export type DossierLockedSectionId =
  | 'detailed_scenarios'
  | 'sensitivity_analysis'
  | 'calculation_trace'
  | 'full_evidence'
  | 'ai_memo';

export interface DossierLockedSectionSummary {
  readonly id: DossierLockedSectionId;
  readonly title: string;
  readonly description: string;
}

export interface DossierPreviewIdentity {
  readonly caseId: CaseId;
  readonly caseTitle: string;
  readonly revisionId: RevisionId;
  readonly revisionNo?: number;
  readonly runId: RunId;
  readonly asOf: string;
  readonly engineVersion: string;
  readonly rulePackKey: string;
  readonly rulePackVersion: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface DossierPreviewExecutiveSummary {
  readonly headline: string;
  readonly summaryText: string;
  readonly source: 'deterministic_non_ai';
}

export interface DossierPreviewHeadlineMetrics {
  readonly baseUnits: number;
  readonly baseListPrice: DossierMoneySnapshot;
  readonly baseRevenue: DossierMoneySnapshot;
  readonly baseNetContribution: DossierMoneySnapshot;
}

export type DossierPreviewBreakEven =
  | {
      readonly reachable: true;
      readonly statusLabel: 'Reachable';
      readonly units: number;
      readonly revenue: DossierMoneySnapshot;
      readonly fixedCost: DossierMoneySnapshot;
      readonly unitContribution: DossierMoneySnapshot | null;
      readonly unitContributionDisplay: string;
    }
  | {
      readonly reachable: false;
      readonly statusLabel: 'Not reachable';
      readonly unreachableReason: DossierBreakEvenUnreachableReason;
      readonly fixedCost: DossierMoneySnapshot;
      readonly unitContribution: DossierMoneySnapshot | null;
      readonly unitContributionDisplay: string;
    };

export interface DossierPreviewMissingEvidenceWarnings {
  readonly count: number;
  readonly fields: readonly string[];
  readonly hasWarnings: boolean;
  readonly warningMessage: string | null;
}

export interface DossierPreviewDisclaimers {
  readonly isIllustrative: true;
  readonly scenarioDisclaimer: string;
  readonly previewNotice: string;
}

/**
 * Strictly typed OQ-004 free-preview DTO.
 * Structurally excludes detailed scenario tables, sensitivity analysis,
 * calculation trace, full evidence items, and memo/AI content.
 */
export interface DossierFreePreview {
  readonly previewSchemaVersion: DossierPreviewSchemaVersion;
  readonly identity: DossierPreviewIdentity;
  readonly executiveSummary: DossierPreviewExecutiveSummary;
  readonly headlineMetrics: DossierPreviewHeadlineMetrics;
  readonly breakEven: DossierPreviewBreakEven;
  readonly missingEvidenceWarnings: DossierPreviewMissingEvidenceWarnings;
  readonly disclaimers: DossierPreviewDisclaimers;
  readonly lockedSections: readonly DossierLockedSectionSummary[];
}
