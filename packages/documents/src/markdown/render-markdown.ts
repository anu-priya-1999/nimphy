import { DomainError, toCanonicalJson } from '@nimphy/domain';
import { DossierRenderError } from '../errors/document-error';
import {
  DOSSIER_SCHEMA_VERSION,
  DOSSIER_SECTION_IDS,
  type DossierDocument,
  type DossierScenarioSnapshot,
} from '../dossier/types';
import {
  escapeMarkdownInline,
  escapeMarkdownParagraphs,
  renderSafeCodeFence,
  renderSafeInlineCode,
} from './escape';

export const MARKDOWN_RENDERER_VERSION = '1.0.0' as const;

export interface RenderedDossierMarkdown {
  readonly schemaVersion: typeof DOSSIER_SCHEMA_VERSION;
  readonly rendererVersion: typeof MARKDOWN_RENDERER_VERSION;
  readonly markdown: string;
}

function assertRenderRecord(
  value: unknown,
  fieldPath: string,
): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DossierRenderError(`Expected object at "${fieldPath}" for Markdown rendering`, {
      fieldPath,
    });
  }
}

function assertRenderString(value: unknown, fieldPath: string): string {
  if (typeof value !== 'string') {
    throw new DossierRenderError(`Expected string at "${fieldPath}" for Markdown rendering`, {
      fieldPath,
    });
  }
  return value;
}

function assertRenderNumber(value: unknown, fieldPath: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DossierRenderError(
      `Expected finite number at "${fieldPath}" for Markdown rendering`,
      { fieldPath },
    );
  }
  return value;
}

function assertRenderBoolean(value: unknown, fieldPath: string): boolean {
  if (typeof value !== 'boolean') {
    throw new DossierRenderError(`Expected boolean at "${fieldPath}" for Markdown rendering`, {
      fieldPath,
    });
  }
  return value;
}

function assertRenderArray(value: unknown, fieldPath: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new DossierRenderError(`Expected array at "${fieldPath}" for Markdown rendering`, {
      fieldPath,
    });
  }
  return value;
}

function assertRenderMoney(value: unknown, fieldPath: string): void {
  assertRenderRecord(value, fieldPath);
  assertRenderString(value.formatted, `${fieldPath}.formatted`);
}

function assertRenderScenario(value: unknown, fieldPath: string): void {
  assertRenderRecord(value, fieldPath);
  assertRenderString(value.scenarioName, `${fieldPath}.scenarioName`);
  assertRenderNumber(value.units, `${fieldPath}.units`);
  assertRenderMoney(value.listPrice, `${fieldPath}.listPrice`);
  assertRenderMoney(value.revenue, `${fieldPath}.revenue`);
  assertRenderMoney(value.grossRoyalty, `${fieldPath}.grossRoyalty`);
  assertRenderMoney(value.applicableCost, `${fieldPath}.applicableCost`);
  assertRenderMoney(value.netContribution, `${fieldPath}.netContribution`);
}

function validateDossierForRender(dossier: unknown): asserts dossier is DossierDocument {
  assertRenderRecord(dossier, 'dossier');
  if (dossier.schemaVersion !== DOSSIER_SCHEMA_VERSION) {
    throw new DossierRenderError(
      `Unsupported dossier schemaVersion "${String(dossier.schemaVersion)}" for Markdown renderer`,
      { schemaVersion: dossier.schemaVersion },
    );
  }

  assertRenderString(dossier.disclaimer, 'dossier.disclaimer');

  // businessCase
  assertRenderRecord(dossier.businessCase, 'dossier.businessCase');
  assertRenderString(dossier.businessCase.caseId, 'dossier.businessCase.caseId');
  assertRenderString(dossier.businessCase.title, 'dossier.businessCase.title');

  // identity
  assertRenderRecord(dossier.identity, 'dossier.identity');
  assertRenderString(dossier.identity.revisionId, 'dossier.identity.revisionId');
  if (dossier.identity.revisionNo !== undefined) {
    assertRenderNumber(dossier.identity.revisionNo, 'dossier.identity.revisionNo');
  }
  if (dossier.identity.inputsHash !== undefined) {
    assertRenderString(dossier.identity.inputsHash, 'dossier.identity.inputsHash');
  }
  assertRenderString(dossier.identity.runId, 'dossier.identity.runId');
  assertRenderString(dossier.identity.asOf, 'dossier.identity.asOf');
  assertRenderString(dossier.identity.engineVersion, 'dossier.identity.engineVersion');
  assertRenderString(dossier.identity.resultsHash, 'dossier.identity.resultsHash');
  if (dossier.identity.runCreatedAt !== undefined) {
    assertRenderString(dossier.identity.runCreatedAt, 'dossier.identity.runCreatedAt');
  }

  // presentation
  assertRenderRecord(dossier.presentation, 'dossier.presentation');
  assertRenderRecord(dossier.presentation.sectionTitles, 'dossier.presentation.sectionTitles');
  for (const sectionId of DOSSIER_SECTION_IDS) {
    if (!Object.hasOwn(dossier.presentation.sectionTitles, sectionId)) {
      throw new DossierRenderError(
        `Missing section title "${sectionId}" at "dossier.presentation.sectionTitles"`,
        { fieldPath: `dossier.presentation.sectionTitles.${sectionId}` },
      );
    }
    assertRenderString(
      dossier.presentation.sectionTitles[sectionId],
      `dossier.presentation.sectionTitles.${sectionId}`,
    );
  }
  assertRenderRecord(
    dossier.presentation.memoHeadingLabels,
    'dossier.presentation.memoHeadingLabels',
  );

  // memo (null when no AI memo is attached)
  if (dossier.memo !== null) {
    assertRenderRecord(dossier.memo, 'dossier.memo');
    assertRenderString(dossier.memo.memoId, 'dossier.memo.memoId');
    assertRenderString(dossier.memo.promptId, 'dossier.memo.promptId');
    assertRenderString(dossier.memo.promptVersion, 'dossier.memo.promptVersion');
    assertRenderString(dossier.memo.modelId, 'dossier.memo.modelId');
    assertRenderRecord(dossier.memo.content, 'dossier.memo.content');
    assertRenderString(dossier.memo.content.summary, 'dossier.memo.content.summary');

    const sections = assertRenderArray(
      dossier.memo.content.sections,
      'dossier.memo.content.sections',
    );
    for (let i = 0; i < sections.length; i++) {
      const sPath = `dossier.memo.content.sections[${i}]`;
      const section = sections[i];
      assertRenderRecord(section, sPath);
      assertRenderString(section.heading, `${sPath}.heading`);
      const paragraphs = assertRenderArray(section.paragraphs, `${sPath}.paragraphs`);
      for (let j = 0; j < paragraphs.length; j++) {
        const pPath = `${sPath}.paragraphs[${j}]`;
        const paragraph = paragraphs[j];
        assertRenderRecord(paragraph, pPath);
        assertRenderString(paragraph.text, `${pPath}.text`);
      }
    }

    const missingEvidenceNotes = assertRenderArray(
      dossier.memo.content.missingEvidenceNotes,
      'dossier.memo.content.missingEvidenceNotes',
    );
    for (let i = 0; i < missingEvidenceNotes.length; i++) {
      assertRenderString(
        missingEvidenceNotes[i],
        `dossier.memo.content.missingEvidenceNotes[${i}]`,
      );
    }
  }

  // provenance
  const provenance = assertRenderArray(dossier.provenance, 'dossier.provenance');
  for (let i = 0; i < provenance.length; i++) {
    const entry = provenance[i];
    assertRenderRecord(entry, `dossier.provenance[${i}]`);
    assertRenderString(entry.field, `dossier.provenance[${i}].field`);
    assertRenderString(entry.provenance, `dossier.provenance[${i}].provenance`);
  }

  // ruleRef
  assertRenderRecord(dossier.ruleRef, 'dossier.ruleRef');
  assertRenderString(dossier.ruleRef.id, 'dossier.ruleRef.id');
  assertRenderString(dossier.ruleRef.packKey, 'dossier.ruleRef.packKey');
  assertRenderString(dossier.ruleRef.version, 'dossier.ruleRef.version');
  assertRenderString(dossier.ruleRef.marketplace, 'dossier.ruleRef.marketplace');
  assertRenderString(dossier.ruleRef.format, 'dossier.ruleRef.format');
  assertRenderString(dossier.ruleRef.currency, 'dossier.ruleRef.currency');
  assertRenderString(dossier.ruleRef.contentHash, 'dossier.ruleRef.contentHash');

  // scenarios
  assertRenderRecord(dossier.scenarios, 'dossier.scenarios');
  assertRenderScenario(dossier.scenarios.low, 'dossier.scenarios.low');
  assertRenderScenario(dossier.scenarios.base, 'dossier.scenarios.base');
  assertRenderScenario(dossier.scenarios.high, 'dossier.scenarios.high');
  assertRenderRecord(dossier.scenarios.ordering, 'dossier.scenarios.ordering');
  assertRenderBoolean(
    dossier.scenarios.ordering.areInputsMonotonicallyOrdered,
    'dossier.scenarios.ordering.areInputsMonotonicallyOrdered',
  );
  assertRenderBoolean(
    dossier.scenarios.ordering.areTotalsMonotonicallyOrdered,
    'dossier.scenarios.ordering.areTotalsMonotonicallyOrdered',
  );
  assertRenderBoolean(
    dossier.scenarios.ordering.revenueOrderingSatisfied,
    'dossier.scenarios.ordering.revenueOrderingSatisfied',
  );
  assertRenderBoolean(
    dossier.scenarios.ordering.netContributionOrderingSatisfied,
    'dossier.scenarios.ordering.netContributionOrderingSatisfied',
  );

  // breakEven
  assertRenderRecord(dossier.breakEven, 'dossier.breakEven');
  const reachable = assertRenderBoolean(dossier.breakEven.reachable, 'dossier.breakEven.reachable');
  if (reachable) {
    assertRenderNumber(dossier.breakEven.units, 'dossier.breakEven.units');
    assertRenderMoney(dossier.breakEven.revenue, 'dossier.breakEven.revenue');
  } else {
    assertRenderString(dossier.breakEven.unreachableReason, 'dossier.breakEven.unreachableReason');
  }
  assertRenderMoney(dossier.breakEven.fixedCost, 'dossier.breakEven.fixedCost');
  if (dossier.breakEven.unitContribution !== null) {
    assertRenderMoney(dossier.breakEven.unitContribution, 'dossier.breakEven.unitContribution');
  }

  // sensitivity
  assertRenderRecord(dossier.sensitivity, 'dossier.sensitivity');
  assertRenderString(dossier.sensitivity.rankingMetric, 'dossier.sensitivity.rankingMetric');
  const rankedDrivers = assertRenderArray(
    dossier.sensitivity.rankedDrivers,
    'dossier.sensitivity.rankedDrivers',
  );
  for (let i = 0; i < rankedDrivers.length; i++) {
    const dPath = `dossier.sensitivity.rankedDrivers[${i}]`;
    const d = rankedDrivers[i];
    assertRenderRecord(d, dPath);
    assertRenderNumber(d.rank, `${dPath}.rank`);
    assertRenderString(d.driver, `${dPath}.driver`);
    assertRenderString(d.perturbation, `${dPath}.perturbation`);
    assertRenderMoney(d.baselineNetContribution, `${dPath}.baselineNetContribution`);
    assertRenderMoney(d.lowerNetContribution, `${dPath}.lowerNetContribution`);
    assertRenderMoney(d.upperNetContribution, `${dPath}.upperNetContribution`);
    assertRenderMoney(d.deltaLower, `${dPath}.deltaLower`);
    assertRenderMoney(d.deltaUpper, `${dPath}.deltaUpper`);
    assertRenderMoney(d.impactScore, `${dPath}.impactScore`);
  }

  // evidenceItems
  const evidenceItems = assertRenderArray(dossier.evidenceItems, 'dossier.evidenceItems');
  for (let i = 0; i < evidenceItems.length; i++) {
    const ePath = `dossier.evidenceItems[${i}]`;
    const item = evidenceItems[i];
    assertRenderRecord(item, ePath);
    assertRenderString(item.provenance, `${ePath}.provenance`);
    assertRenderString(item.kind, `${ePath}.kind`);
    assertRenderString(item.summary, `${ePath}.summary`);
    if (item.fieldPath !== null && item.fieldPath !== undefined) {
      assertRenderString(item.fieldPath, `${ePath}.fieldPath`);
    }
    if (item.sourceRef !== null && item.sourceRef !== undefined) {
      assertRenderString(item.sourceRef, `${ePath}.sourceRef`);
    }
    if (item.capturedAt !== null && item.capturedAt !== undefined) {
      assertRenderString(item.capturedAt, `${ePath}.capturedAt`);
    }
  }

  // missingEvidence, estimatesAndAssumptions, uncertainties, questionsToInvestigate
  const missingEvidence = assertRenderArray(dossier.missingEvidence, 'dossier.missingEvidence');
  for (let i = 0; i < missingEvidence.length; i++) {
    assertRenderString(missingEvidence[i], `dossier.missingEvidence[${i}]`);
  }

  const estimatesAndAssumptions = assertRenderArray(
    dossier.estimatesAndAssumptions,
    'dossier.estimatesAndAssumptions',
  );
  for (let i = 0; i < estimatesAndAssumptions.length; i++) {
    const item = estimatesAndAssumptions[i];
    assertRenderRecord(item, `dossier.estimatesAndAssumptions[${i}]`);
    assertRenderString(item.field, `dossier.estimatesAndAssumptions[${i}].field`);
    assertRenderString(item.provenance, `dossier.estimatesAndAssumptions[${i}].provenance`);
  }

  const uncertainties = assertRenderArray(dossier.uncertainties, 'dossier.uncertainties');
  for (let i = 0; i < uncertainties.length; i++) {
    assertRenderString(uncertainties[i], `dossier.uncertainties[${i}]`);
  }

  const questionsToInvestigate = assertRenderArray(
    dossier.questionsToInvestigate,
    'dossier.questionsToInvestigate',
  );
  for (let i = 0; i < questionsToInvestigate.length; i++) {
    assertRenderString(questionsToInvestigate[i], `dossier.questionsToInvestigate[${i}]`);
  }

  if (dossier.trace !== undefined) {
    assertRenderRecord(dossier.trace, 'dossier.trace');
  }
}

function resolveMemoHeadingLabel(
  labels: Readonly<Record<string, string>>,
  heading: string,
): string {
  if (Object.hasOwn(labels, heading)) {
    const mapped = labels[heading];
    if (typeof mapped === 'string' && mapped.trim().length > 0) {
      return mapped;
    }
  }
  return heading;
}

function renderScenarioRow(scenario: DossierScenarioSnapshot): string {
  const label = escapeMarkdownInline(scenario.scenarioName.toUpperCase());
  const units = String(scenario.units);
  const listPrice = escapeMarkdownInline(scenario.listPrice.formatted);
  const revenue = escapeMarkdownInline(scenario.revenue.formatted);
  const grossRoyalty = escapeMarkdownInline(scenario.grossRoyalty.formatted);
  const applicableCost = escapeMarkdownInline(scenario.applicableCost.formatted);
  const netContribution = escapeMarkdownInline(scenario.netContribution.formatted);
  return `| ${label} | ${units} | ${listPrice} | ${revenue} | ${grossRoyalty} | ${applicableCost} | ${netContribution} |`;
}

/**
 * Deterministically renders a canonical DossierDocument into escaped Markdown.
 *
 * Fixed section order:
 * 1. Business case context
 * 2. Executive summary (and validated memo sections)
 * 3. Calculation inputs and provenance
 * 4. Rule Pack identity
 * 5. Low/base/high scenario results
 * 6. Break-even analysis
 * 7. Sensitivity analysis
 * 8. Evidence and missing-evidence disclosures
 * 9. Uncertainties and assumptions
 * 10. Investigation questions
 * 11. Required disclaimers
 * 12. Trace appendix (when present)
 */
export function renderDossierMarkdown(dossier: DossierDocument): RenderedDossierMarkdown {
  validateDossierForRender(dossier);

  const lines: string[] = [];

  // Document Title & Top Illustrative Notice
  lines.push(`# Business Case Dossier: ${escapeMarkdownInline(dossier.businessCase.title)}`);
  lines.push('');
  lines.push(`> **Illustrative Notice:** ${escapeMarkdownInline(dossier.disclaimer)}`);
  lines.push('');

  // 1. Business Case Context
  lines.push(`## 1. ${dossier.presentation.sectionTitles.business_case_context}`);
  lines.push('');
  lines.push(`- **Case ID:** ${renderSafeInlineCode(dossier.businessCase.caseId)}`);
  lines.push(`- **Title:** ${escapeMarkdownInline(dossier.businessCase.title)}`);
  lines.push(`- **Revision ID:** ${renderSafeInlineCode(dossier.identity.revisionId)}`);
  if (dossier.identity.revisionNo !== undefined) {
    lines.push(`- **Revision Number:** ${dossier.identity.revisionNo}`);
  }
  if (dossier.identity.inputsHash !== undefined) {
    lines.push(`- **Inputs Hash:** ${renderSafeInlineCode(dossier.identity.inputsHash)}`);
  }
  lines.push(`- **Calculation Run ID:** ${renderSafeInlineCode(dossier.identity.runId)}`);
  lines.push(`- **As-Of Date:** ${escapeMarkdownInline(dossier.identity.asOf)}`);
  lines.push(`- **Engine Version:** ${escapeMarkdownInline(dossier.identity.engineVersion)}`);
  lines.push(`- **Results Hash:** ${renderSafeInlineCode(dossier.identity.resultsHash)}`);
  if (dossier.identity.runCreatedAt !== undefined) {
    lines.push(`- **Run Created At:** ${escapeMarkdownInline(dossier.identity.runCreatedAt)}`);
  }
  lines.push(`- **Dossier Schema Version:** ${dossier.schemaVersion}`);
  lines.push(`- **Markdown Renderer Version:** ${MARKDOWN_RENDERER_VERSION}`);
  lines.push('');

  // 2. Executive Summary & Validated Memo Narrative
  lines.push(`## 2. ${dossier.presentation.sectionTitles.executive_summary}`);
  lines.push('');
  if (dossier.memo !== null) {
    lines.push(escapeMarkdownParagraphs(dossier.memo.content.summary));
    lines.push('');
    lines.push(
      `_Memo provenance: ID ${renderSafeInlineCode(dossier.memo.memoId)}, prompt ${renderSafeInlineCode(`${dossier.memo.promptId}@${dossier.memo.promptVersion}`)}, model ${renderSafeInlineCode(dossier.memo.modelId)}._`,
    );
    lines.push('');

    for (const section of dossier.memo.content.sections) {
      const label = resolveMemoHeadingLabel(
        dossier.presentation.memoHeadingLabels,
        section.heading,
      );
      lines.push(`### ${escapeMarkdownInline(label)}`);
      lines.push('');
      for (const paragraph of section.paragraphs) {
        lines.push(escapeMarkdownParagraphs(paragraph.text));
        lines.push('');
      }
    }
  } else {
    lines.push(
      `No AI memo attached. Deterministic calculation dossier for ${escapeMarkdownInline(dossier.businessCase.title)} (${renderSafeInlineCode(dossier.identity.runId)}).`,
    );
    lines.push('');
  }

  // 3. Calculation Inputs and Provenance
  lines.push(`## 3. ${dossier.presentation.sectionTitles.calculation_inputs_and_provenance}`);
  lines.push('');
  if (dossier.provenance.length === 0) {
    lines.push('No provenance entries recorded.');
  } else {
    lines.push('| Input Field | Provenance |');
    lines.push('| --- | --- |');
    for (const entry of dossier.provenance) {
      lines.push(
        `| ${escapeMarkdownInline(entry.field)} | ${escapeMarkdownInline(entry.provenance)} |`,
      );
    }
  }
  lines.push('');

  // 4. Rule Pack Identity
  lines.push(`## 4. ${dossier.presentation.sectionTitles.rule_pack_identity}`);
  lines.push('');
  lines.push(`- **Rule Pack ID:** ${renderSafeInlineCode(dossier.ruleRef.id)}`);
  lines.push(`- **Pack Key:** ${escapeMarkdownInline(dossier.ruleRef.packKey)}`);
  lines.push(`- **Version:** ${escapeMarkdownInline(dossier.ruleRef.version)}`);
  lines.push(`- **Marketplace:** ${escapeMarkdownInline(dossier.ruleRef.marketplace)}`);
  lines.push(`- **Format:** ${escapeMarkdownInline(dossier.ruleRef.format)}`);
  lines.push(`- **Currency:** ${escapeMarkdownInline(dossier.ruleRef.currency)}`);
  lines.push(`- **Content Hash:** ${renderSafeInlineCode(dossier.ruleRef.contentHash)}`);
  lines.push('');

  // 5. Scenario Results (Low / Base / High)
  lines.push(`## 5. ${dossier.presentation.sectionTitles.scenario_results}`);
  lines.push('');
  lines.push(
    '| Scenario | Units | List Price | Revenue | Gross Royalty | Applicable Cost | Net Contribution |',
  );
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  lines.push(renderScenarioRow(dossier.scenarios.low));
  lines.push(renderScenarioRow(dossier.scenarios.base));
  lines.push(renderScenarioRow(dossier.scenarios.high));
  lines.push('');
  lines.push(
    `- **Inputs Monotonically Ordered:** ${dossier.scenarios.ordering.areInputsMonotonicallyOrdered ? 'Yes' : 'No'}`,
  );
  lines.push(
    `- **Totals Monotonically Ordered:** ${dossier.scenarios.ordering.areTotalsMonotonicallyOrdered ? 'Yes' : 'No'}`,
  );
  lines.push(
    `- **Revenue Ordering Satisfied:** ${dossier.scenarios.ordering.revenueOrderingSatisfied ? 'Yes' : 'No'}`,
  );
  lines.push(
    `- **Net Contribution Ordering Satisfied:** ${dossier.scenarios.ordering.netContributionOrderingSatisfied ? 'Yes' : 'No'}`,
  );
  lines.push('');

  // 6. Break-Even Analysis
  lines.push(`## 6. ${dossier.presentation.sectionTitles.break_even_analysis}`);
  lines.push('');
  if (dossier.breakEven.reachable) {
    lines.push('- **Status:** Reachable');
    lines.push(`- **Break-Even Units:** ${dossier.breakEven.units}`);
    lines.push(
      `- **Break-Even Revenue:** ${escapeMarkdownInline(dossier.breakEven.revenue.formatted)}`,
    );
  } else {
    lines.push('- **Status:** Unreachable');
    lines.push(
      `- **Unreachable Reason:** ${escapeMarkdownInline(dossier.breakEven.unreachableReason)}`,
    );
  }
  lines.push(`- **Fixed Cost:** ${escapeMarkdownInline(dossier.breakEven.fixedCost.formatted)}`);
  const unitContributionText =
    dossier.breakEven.unitContribution === null
      ? 'Unavailable'
      : escapeMarkdownInline(dossier.breakEven.unitContribution.formatted);
  lines.push(`- **Unit Contribution:** ${unitContributionText}`);
  lines.push('');

  // 7. Sensitivity Analysis
  lines.push(`## 7. ${dossier.presentation.sectionTitles.sensitivity_analysis}`);
  lines.push('');
  lines.push(`- **Ranking Metric:** ${escapeMarkdownInline(dossier.sensitivity.rankingMetric)}`);
  lines.push('');
  if (dossier.sensitivity.rankedDrivers.length === 0) {
    lines.push('No sensitivity drivers recorded.');
  } else {
    lines.push(
      '| Rank | Driver | Perturbation | Baseline Net | Lower Net | Upper Net | Delta Lower | Delta Upper | Impact Score |',
    );
    lines.push('| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const d of dossier.sensitivity.rankedDrivers) {
      lines.push(
        `| ${d.rank} | ${escapeMarkdownInline(d.driver)} | ${escapeMarkdownInline(d.perturbation)} | ${escapeMarkdownInline(d.baselineNetContribution.formatted)} | ${escapeMarkdownInline(d.lowerNetContribution.formatted)} | ${escapeMarkdownInline(d.upperNetContribution.formatted)} | ${escapeMarkdownInline(d.deltaLower.formatted)} | ${escapeMarkdownInline(d.deltaUpper.formatted)} | ${escapeMarkdownInline(d.impactScore.formatted)} |`,
      );
    }
  }
  lines.push('');

  // 8. Evidence and Missing-Evidence Disclosures
  lines.push(`## 8. ${dossier.presentation.sectionTitles.evidence_and_missing_evidence}`);
  lines.push('');
  lines.push('### Evidence Items');
  lines.push('');
  if (dossier.evidenceItems.length === 0) {
    lines.push('No evidence items attached.');
  } else {
    for (const item of dossier.evidenceItems) {
      const fieldText = item.fieldPath ? escapeMarkdownInline(item.fieldPath) : 'general';
      const sourceText = item.sourceRef ? escapeMarkdownInline(item.sourceRef) : 'none';
      const capturedText = item.capturedAt ? escapeMarkdownInline(item.capturedAt) : 'unspecified';
      lines.push(
        `- **[${escapeMarkdownInline(item.provenance)}] (${escapeMarkdownInline(item.kind)}) ${fieldText}:** ${escapeMarkdownInline(item.summary)} _(Source reference: ${sourceText}; Captured: ${capturedText})_`,
      );
    }
  }
  lines.push('');
  lines.push('### Missing Evidence');
  lines.push('');
  if (dossier.missingEvidence.length === 0) {
    lines.push('None.');
  } else {
    for (const missing of dossier.missingEvidence) {
      lines.push(`- ${escapeMarkdownInline(missing)}`);
    }
  }
  lines.push('');
  if (dossier.memo !== null && dossier.memo.content.missingEvidenceNotes.length > 0) {
    lines.push('### Missing-Evidence Notes');
    lines.push('');
    for (const note of dossier.memo.content.missingEvidenceNotes) {
      lines.push(`- ${escapeMarkdownInline(note)}`);
    }
    lines.push('');
  }

  // 9. Uncertainties and Assumptions
  lines.push(`## 9. ${dossier.presentation.sectionTitles.uncertainties_and_assumptions}`);
  lines.push('');
  lines.push('### Estimates and Assumptions');
  lines.push('');
  if (dossier.estimatesAndAssumptions.length === 0) {
    lines.push('No estimate or assumption fields recorded.');
  } else {
    for (const item of dossier.estimatesAndAssumptions) {
      lines.push(
        `- **${escapeMarkdownInline(item.field)}:** ${escapeMarkdownInline(item.provenance)}`,
      );
    }
  }
  lines.push('');
  lines.push('### Key Uncertainties');
  lines.push('');
  if (dossier.uncertainties.length === 0) {
    lines.push('None stated.');
  } else {
    for (const uncertainty of dossier.uncertainties) {
      lines.push(`- ${escapeMarkdownInline(uncertainty)}`);
    }
  }
  lines.push('');

  // 10. Investigation Questions
  lines.push(`## 10. ${dossier.presentation.sectionTitles.investigation_questions}`);
  lines.push('');
  if (dossier.questionsToInvestigate.length === 0) {
    lines.push('None stated.');
  } else {
    for (const question of dossier.questionsToInvestigate) {
      lines.push(`- ${escapeMarkdownInline(question)}`);
    }
  }
  lines.push('');

  // 11. Required Disclaimers
  lines.push(`## 11. ${dossier.presentation.sectionTitles.required_disclaimers}`);
  lines.push('');
  lines.push(escapeMarkdownParagraphs(dossier.disclaimer));
  lines.push('');

  // 12. Trace Appendix (when present)
  if (dossier.trace !== undefined) {
    lines.push(`## 12. ${dossier.presentation.sectionTitles.trace_appendix}`);
    lines.push('');
    let canonicalTrace: string;
    try {
      canonicalTrace = toCanonicalJson(dossier.trace);
    } catch (err) {
      if (err instanceof DomainError) {
        throw new DossierRenderError(`Failed to serialize dossier trace: ${err.message}`, {
          fieldPath: 'dossier.trace',
          causeCode: err.code,
        });
      }
      throw err;
    }
    lines.push(renderSafeCodeFence(canonicalTrace, 'json'));
    lines.push('');
  }

  return Object.freeze({
    schemaVersion: dossier.schemaVersion,
    rendererVersion: MARKDOWN_RENDERER_VERSION,
    markdown: lines.join('\n'),
  });
}
