import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import type { DossierDocument, DossierMoneySnapshot } from '../dossier/types';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
} from '../errors/document-error';
import {
  DOSSIER_PREVIEW_NOTICE_TEXT,
  DOSSIER_PREVIEW_SCHEMA_VERSION,
  type DossierFreePreview,
  type DossierLockedSectionSummary,
  type DossierPreviewBreakEven,
} from './types';

export const DOSSIER_LOCKED_SECTIONS: readonly DossierLockedSectionSummary[] = Object.freeze([
  Object.freeze({
    id: 'detailed_scenarios',
    title: 'Detailed Scenario Tables',
    description:
      'Low, base, and high scenario breakdowns including gross royalty, applicable costs, and ordering diagnostics.',
  }),
  Object.freeze({
    id: 'sensitivity_analysis',
    title: 'Sensitivity Analysis',
    description:
      'Ranked driver impact comparisons across perturbed units, list price, and cost variance.',
  }),
  Object.freeze({
    id: 'calculation_trace',
    title: 'Calculation Trace',
    description: 'Step-by-step deterministic engine audit trace and intermediate values.',
  }),
  Object.freeze({
    id: 'full_evidence',
    title: 'Full Evidence & Provenance',
    description:
      'Attached evidence summaries, source references, capture dates, and field-level provenance.',
  }),
  Object.freeze({
    id: 'ai_memo',
    title: 'Narrative Memo & Uncertainties',
    description: 'Structured memo narrative, key uncertainties, and investigation questions.',
  }),
]);

function cloneMoneySnapshot(money: DossierMoneySnapshot, fieldPath: string): DossierMoneySnapshot {
  if (
    !money ||
    typeof money !== 'object' ||
    typeof money.amountMinor !== 'number' ||
    !Number.isSafeInteger(money.amountMinor) ||
    typeof money.currency !== 'string' ||
    typeof money.formatted !== 'string' ||
    money.formatted.trim().length === 0
  ) {
    throw new DossierAssemblyIncompleteError(`Invalid money snapshot at "${fieldPath}"`, {
      fieldPath,
    });
  }
  return Object.freeze({
    amountMinor: money.amountMinor,
    currency: money.currency,
    formatted: money.formatted,
  });
}

function formatBreakEvenSummaryClause(breakEven: DossierPreviewBreakEven): string {
  if (breakEven.reachable) {
    return `Break-even is reachable at ${breakEven.units} units (${breakEven.revenue.formatted} revenue) against fixed costs of ${breakEven.fixedCost.formatted}; unit contribution is ${breakEven.unitContributionDisplay}.`;
  }
  const reasonText =
    breakEven.unreachableReason === 'ZERO_CONTRIBUTION'
      ? 'zero unit contribution'
      : 'negative unit contribution';
  return `Break-even is not reachable (${reasonText}) against fixed costs of ${breakEven.fixedCost.formatted}; unit contribution is ${breakEven.unitContributionDisplay}.`;
}

/**
 * Pure, deterministic OQ-004 free-preview projection.
 *
 * Projects a canonical `DossierDocument` into a strictly typed `DossierFreePreview`
 * containing only:
 * - Deterministic non-AI executive summary
 * - Base headline financial metrics
 * - High-level break-even information (preserving `unitContribution: null`)
 * - Missing-evidence warnings
 * - Required disclaimers (`SCENARIO_DISCLAIMER_TEXT`)
 *
 * Paid-only fields (detailed scenarios, sensitivity, trace, full evidence, memo)
 * are structurally excluded and never copied onto the returned DTO.
 */
export function projectDossierFreePreview(dossier: DossierDocument): DossierFreePreview {
  if (!dossier || typeof dossier !== 'object' || Array.isArray(dossier)) {
    throw new DossierAssemblyIncompleteError('Expected DossierDocument for preview projection', {
      fieldPath: 'dossier',
    });
  }
  if (!dossier.identity || !dossier.businessCase || !dossier.ruleRef || !dossier.scenarios?.base) {
    throw new DossierAssemblyIncompleteError(
      'DossierDocument is missing required identity, businessCase, ruleRef, or base scenario',
      { fieldPath: 'dossier' },
    );
  }
  if (
    typeof dossier.disclaimer !== 'string' ||
    !dossier.disclaimer.includes(SCENARIO_DISCLAIMER_TEXT)
  ) {
    throw new DossierAssemblyInconsistentError(
      'DossierDocument disclaimer must include SCENARIO_DISCLAIMER_TEXT',
      { fieldPath: 'dossier.disclaimer' },
    );
  }

  const base = dossier.scenarios.base;
  const baseListPrice = cloneMoneySnapshot(base.listPrice, 'scenarios.base.listPrice');
  const baseRevenue = cloneMoneySnapshot(base.revenue, 'scenarios.base.revenue');
  const baseNetContribution = cloneMoneySnapshot(
    base.netContribution,
    'scenarios.base.netContribution',
  );

  const fixedCost = cloneMoneySnapshot(dossier.breakEven.fixedCost, 'breakEven.fixedCost');
  const unitContribution =
    dossier.breakEven.unitContribution === null
      ? null
      : cloneMoneySnapshot(dossier.breakEven.unitContribution, 'breakEven.unitContribution');
  const unitContributionDisplay =
    unitContribution === null ? 'Unavailable' : unitContribution.formatted;

  let breakEvenPreview: DossierPreviewBreakEven;
  if (dossier.breakEven.reachable) {
    const breakEvenRevenue = cloneMoneySnapshot(dossier.breakEven.revenue, 'breakEven.revenue');
    breakEvenPreview = Object.freeze({
      reachable: true,
      statusLabel: 'Reachable',
      units: dossier.breakEven.units,
      revenue: breakEvenRevenue,
      fixedCost,
      unitContribution,
      unitContributionDisplay,
    });
  } else {
    breakEvenPreview = Object.freeze({
      reachable: false,
      statusLabel: 'Not reachable',
      unreachableReason: dossier.breakEven.unreachableReason,
      fixedCost,
      unitContribution,
      unitContributionDisplay,
    });
  }

  const missingFields = Object.freeze([...dossier.missingEvidence]);
  const hasWarnings = missingFields.length > 0;
  const warningMessage = hasWarnings
    ? `${missingFields.length} input field${missingFields.length === 1 ? '' : 's'} lack attached evidence: ${missingFields.join(', ')}.`
    : null;

  const headline = `Deterministic summary for ${dossier.businessCase.title} (${dossier.ruleRef.marketplace}, ${dossier.ruleRef.format}, ${dossier.ruleRef.currency}) as of ${dossier.identity.asOf}.`;
  const summaryText = `Base scenario models ${base.units} units at ${baseListPrice.formatted} list price, yielding ${baseRevenue.formatted} revenue and ${baseNetContribution.formatted} net contribution. ${formatBreakEvenSummaryClause(breakEvenPreview)}`;

  return Object.freeze({
    previewSchemaVersion: DOSSIER_PREVIEW_SCHEMA_VERSION,
    identity: Object.freeze({
      caseId: dossier.businessCase.caseId,
      caseTitle: dossier.businessCase.title,
      revisionId: dossier.identity.revisionId,
      ...(dossier.identity.revisionNo !== undefined
        ? { revisionNo: dossier.identity.revisionNo }
        : {}),
      runId: dossier.identity.runId,
      asOf: dossier.identity.asOf,
      engineVersion: dossier.identity.engineVersion,
      rulePackKey: dossier.ruleRef.packKey,
      rulePackVersion: dossier.ruleRef.version,
      marketplace: dossier.ruleRef.marketplace,
      format: dossier.ruleRef.format,
      currency: dossier.ruleRef.currency,
    }),
    executiveSummary: Object.freeze({
      headline,
      summaryText,
      source: 'deterministic_non_ai',
    }),
    headlineMetrics: Object.freeze({
      baseUnits: base.units,
      baseListPrice,
      baseRevenue,
      baseNetContribution,
    }),
    breakEven: breakEvenPreview,
    missingEvidenceWarnings: Object.freeze({
      count: missingFields.length,
      fields: missingFields,
      hasWarnings,
      warningMessage,
    }),
    disclaimers: Object.freeze({
      isIllustrative: true,
      scenarioDisclaimer: dossier.disclaimer,
      previewNotice: DOSSIER_PREVIEW_NOTICE_TEXT,
    }),
    lockedSections: DOSSIER_LOCKED_SECTIONS,
  });
}
