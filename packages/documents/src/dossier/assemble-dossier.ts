import {
  DomainError,
  Money,
  SCENARIO_DISCLAIMER_TEXT,
  assertProvenance,
  isBookFormat,
  isScenarioName,
  parseCaseId,
  parseCurrencyCode,
  parseMemoId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  type CurrencyCode,
  type ScenarioName,
} from '@nimphy/domain';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
  UnsupportedDossierSchemaError,
} from '../errors/document-error';
import {
  DOSSIER_SCHEMA_VERSION,
  DOSSIER_SECTION_IDS,
  DOSSIER_SECTION_TITLES,
  MEMO_SECTION_HEADING_LABELS,
  SUPPORTED_DOSSIER_SCHEMA_VERSIONS,
  type DossierAssemblyInput,
  type DossierBreakEvenInput,
  type DossierBreakEvenSnapshot,
  type DossierDocument,
  type DossierEvidenceItemSnapshot,
  type DossierMemoContentSnapshot,
  type DossierMoneyInput,
  type DossierMoneySnapshot,
  type DossierProvenanceEntry,
  type DossierScenarioInput,
  type DossierScenarioSnapshot,
  type DossierSensitivityDriverSnapshot,
} from './types';

function assertRecord(value: unknown, fieldPath: string): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DossierAssemblyIncompleteError(`Expected object for "${fieldPath}"`, { fieldPath });
  }
}

function assertNonEmptyString(value: unknown, fieldPath: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DossierAssemblyIncompleteError(`Expected non-empty string for "${fieldPath}"`, {
      fieldPath,
    });
  }
  return value;
}

function assertNonNegativeSafeInt(value: unknown, fieldPath: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new DossierAssemblyIncompleteError(
      `Expected non-negative safe integer for "${fieldPath}"`,
      { fieldPath },
    );
  }
  return value;
}

function assertBoolean(value: unknown, fieldPath: string): boolean {
  if (typeof value !== 'boolean') {
    throw new DossierAssemblyIncompleteError(`Expected boolean for "${fieldPath}"`, { fieldPath });
  }
  return value;
}

function parseBrandedOrThrow<T>(fn: (val: unknown) => T, val: unknown, fieldPath: string): T {
  try {
    return fn(val);
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierAssemblyIncompleteError(
        `Invalid identifier for "${fieldPath}": ${err.message}`,
        {
          fieldPath,
          causeCode: err.code,
        },
      );
    }
    throw err;
  }
}

function toMoneySnapshot(
  input: unknown,
  expectedCurrency: CurrencyCode,
  fieldPath: string,
): DossierMoneySnapshot {
  assertRecord(input, fieldPath);
  let money: Money;
  try {
    money = Money.of(input.amountMinor as number, input.currency as CurrencyCode);
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierAssemblyIncompleteError(
        `Invalid money value at "${fieldPath}": ${err.message}`,
        {
          fieldPath,
          causeCode: err.code,
        },
      );
    }
    throw err;
  }

  if (money.currency !== expectedCurrency) {
    throw new DossierAssemblyInconsistentError(
      `Currency mismatch at "${fieldPath}": expected ${expectedCurrency}, got ${money.currency}`,
      { fieldPath, expectedCurrency, actualCurrency: money.currency },
    );
  }

  let formatted: string;
  if (input.formatted !== undefined) {
    formatted = assertNonEmptyString(input.formatted, `${fieldPath}.formatted`);
  } else {
    formatted = money.toString();
  }

  return Object.freeze({
    amountMinor: money.amountMinor,
    currency: money.currency,
    formatted,
  });
}

function toScenarioSnapshot(
  expectedName: ScenarioName,
  input: DossierScenarioInput,
  expectedCurrency: CurrencyCode,
  fieldPath: string,
): DossierScenarioSnapshot {
  assertRecord(input, fieldPath);
  if (!isScenarioName(input.scenarioName)) {
    throw new DossierAssemblyIncompleteError(
      `Invalid scenarioName at "${fieldPath}.scenarioName"`,
      {
        fieldPath,
      },
    );
  }
  if (input.scenarioName !== expectedName) {
    throw new DossierAssemblyInconsistentError(
      `Scenario key "${expectedName}" does not match scenarioName "${input.scenarioName}"`,
      { fieldPath, expectedName, actualName: input.scenarioName },
    );
  }

  const units = assertNonNegativeSafeInt(input.units, `${fieldPath}.units`);

  return Object.freeze({
    scenarioName: expectedName,
    units,
    listPrice: toMoneySnapshot(input.listPrice, expectedCurrency, `${fieldPath}.listPrice`),
    revenue: toMoneySnapshot(input.revenue, expectedCurrency, `${fieldPath}.revenue`),
    grossRoyalty: toMoneySnapshot(
      input.grossRoyalty,
      expectedCurrency,
      `${fieldPath}.grossRoyalty`,
    ),
    applicableCost: toMoneySnapshot(
      input.applicableCost,
      expectedCurrency,
      `${fieldPath}.applicableCost`,
    ),
    netContribution: toMoneySnapshot(
      input.netContribution,
      expectedCurrency,
      `${fieldPath}.netContribution`,
    ),
  });
}

function toBreakEvenSnapshot(
  input: DossierBreakEvenInput,
  expectedCurrency: CurrencyCode,
): DossierBreakEvenSnapshot {
  assertRecord(input, 'run.breakEven');
  const reachable = assertBoolean(input.reachable, 'run.breakEven.reachable');
  const fixedCost = toMoneySnapshot(input.fixedCost, expectedCurrency, 'run.breakEven.fixedCost');
  const unitContribution =
    input.unitContribution === null
      ? null
      : toMoneySnapshot(input.unitContribution, expectedCurrency, 'run.breakEven.unitContribution');

  if (reachable) {
    const units = assertNonNegativeSafeInt(
      (input as { units?: unknown }).units,
      'run.breakEven.units',
    );
    const revenue = toMoneySnapshot(
      (input as { revenue: DossierMoneyInput }).revenue,
      expectedCurrency,
      'run.breakEven.revenue',
    );
    return Object.freeze({
      reachable: true,
      units,
      revenue,
      fixedCost,
      unitContribution,
    });
  }

  const unreachableReason = (input as { unreachableReason?: unknown }).unreachableReason;
  if (unreachableReason !== 'ZERO_CONTRIBUTION' && unreachableReason !== 'NEGATIVE_CONTRIBUTION') {
    throw new DossierAssemblyIncompleteError(
      'Invalid or missing "run.breakEven.unreachableReason" for unreachable break-even',
      { fieldPath: 'run.breakEven.unreachableReason' },
    );
  }

  return Object.freeze({
    reachable: false,
    unreachableReason,
    fixedCost,
    unitContribution,
  });
}

function clonePlainJsonValue(value: unknown, fieldPath: string): unknown {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new DossierAssemblyIncompleteError(`Non-finite number in "${fieldPath}"`, {
        fieldPath,
      });
    }
    return value;
  }
  if (Array.isArray(value)) {
    return Object.freeze(
      value.map((item, idx) => clonePlainJsonValue(item, `${fieldPath}[${idx}]`)),
    );
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new DossierAssemblyIncompleteError(`Non-plain object in "${fieldPath}"`, { fieldPath });
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== undefined) {
        out[key] = clonePlainJsonValue(prop, `${fieldPath}.${key}`);
      }
    }
    return Object.freeze(out);
  }
  throw new DossierAssemblyIncompleteError(`Unsupported value type in "${fieldPath}"`, {
    fieldPath,
  });
}

function cloneMemoContent(content: DossierMemoContentSnapshot): DossierMemoContentSnapshot {
  assertRecord(content, 'memo.content');
  const summary = assertNonEmptyString(content.summary, 'memo.content.summary');
  if (content.disclaimerAcknowledged !== true) {
    throw new DossierAssemblyInconsistentError(
      'Memo content must acknowledge the illustrative scenario disclaimer',
      { fieldPath: 'memo.content.disclaimerAcknowledged' },
    );
  }
  if (!Array.isArray(content.sections) || content.sections.length === 0) {
    throw new DossierAssemblyIncompleteError('Memo content must include at least one section', {
      fieldPath: 'memo.content.sections',
    });
  }

  const sections = content.sections.map((section, sIdx) => {
    const sPath = `memo.content.sections[${sIdx}]`;
    assertRecord(section, sPath);
    const heading = assertNonEmptyString(section.heading, `${sPath}.heading`);
    if (!Array.isArray(section.paragraphs) || section.paragraphs.length === 0) {
      throw new DossierAssemblyIncompleteError(`Section "${heading}" must include paragraphs`, {
        fieldPath: `${sPath}.paragraphs`,
      });
    }
    const paragraphs = section.paragraphs.map((p, pIdx) => {
      const pPath = `${sPath}.paragraphs[${pIdx}]`;
      assertRecord(p, pPath);
      const text = assertNonEmptyString(p.text, `${pPath}.text`);
      if (!Array.isArray(p.numberRefs)) {
        throw new DossierAssemblyIncompleteError(`Expected array for "${pPath}.numberRefs"`, {
          fieldPath: `${pPath}.numberRefs`,
        });
      }
      const numberRefs = p.numberRefs.map((ref, rIdx) =>
        assertNonEmptyString(ref, `${pPath}.numberRefs[${rIdx}]`),
      );
      return Object.freeze({
        text,
        numberRefs: Object.freeze(numberRefs),
      });
    });
    return Object.freeze({
      heading,
      paragraphs: Object.freeze(paragraphs),
    });
  });

  const cloneStringArray = (arr: unknown, fieldPath: string): readonly string[] => {
    if (!Array.isArray(arr)) {
      throw new DossierAssemblyIncompleteError(`Expected array for "${fieldPath}"`, { fieldPath });
    }
    return Object.freeze(
      arr.map((item, idx) => assertNonEmptyString(item, `${fieldPath}[${idx}]`)),
    );
  };

  return Object.freeze({
    summary,
    sections: Object.freeze(sections),
    uncertainties: cloneStringArray(content.uncertainties, 'memo.content.uncertainties'),
    missingEvidenceNotes: cloneStringArray(
      content.missingEvidenceNotes,
      'memo.content.missingEvidenceNotes',
    ),
    questionsToInvestigate: cloneStringArray(
      content.questionsToInvestigate,
      'memo.content.questionsToInvestigate',
    ),
    disclaimerAcknowledged: true,
  });
}

/**
 * Pure dossier assembly (M-06).
 *
 * Maps validated authoritative snapshots (business case, calculation run, rule pack reference,
 * validated memo, and optional evidence items) into a canonical, deeply frozen DossierDocument.
 *
 * Invariants enforced:
 * - Zero I/O, zero wall-clock timestamps, zero randomness, zero financial arithmetic.
 * - Memo must belong to the same calculation run and (when present) same revision.
 * - Business case and evidence items must belong to the same revision as the run.
 * - Scenario values and sensitivity ranking order are preserved verbatim without recomputation.
 * - Missing evidence and required illustrative disclaimer cannot be omitted.
 */
export function assembleDossier(input: DossierAssemblyInput): DossierDocument {
  assertRecord(input, 'input');

  const requestedVersion =
    input.schemaVersion === undefined ? DOSSIER_SCHEMA_VERSION : input.schemaVersion;
  if (
    typeof requestedVersion !== 'string' ||
    !(SUPPORTED_DOSSIER_SCHEMA_VERSIONS as readonly string[]).includes(requestedVersion)
  ) {
    throw new UnsupportedDossierSchemaError(
      `Unsupported dossier schema version: "${String(requestedVersion)}"`,
      { requestedVersion, supportedVersions: [...SUPPORTED_DOSSIER_SCHEMA_VERSIONS] },
    );
  }

  assertRecord(input.businessCase, 'businessCase');
  assertRecord(input.run, 'run');
  if (input.memo !== null) {
    assertRecord(input.memo, 'memo');
  }

  // 1. Validate identities & cross-entity consistency
  const caseId = parseBrandedOrThrow(parseCaseId, input.businessCase.caseId, 'businessCase.caseId');
  const title = assertNonEmptyString(input.businessCase.title, 'businessCase.title');
  const caseRevisionId = parseBrandedOrThrow(
    parseRevisionId,
    input.businessCase.revisionId,
    'businessCase.revisionId',
  );

  const runId = parseBrandedOrThrow(parseRunId, input.run.runId, 'run.runId');
  const runRevisionId = parseBrandedOrThrow(
    parseRevisionId,
    input.run.revisionId,
    'run.revisionId',
  );

  if (caseRevisionId !== runRevisionId) {
    throw new DossierAssemblyInconsistentError(
      'Business case revisionId does not match calculation run revisionId',
      { caseRevisionId, runRevisionId },
    );
  }

  if (input.memo !== null) {
    parseBrandedOrThrow(parseMemoId, input.memo.memoId, 'memo.memoId');
    const memoRunId = parseBrandedOrThrow(parseRunId, input.memo.runId, 'memo.runId');
    if (memoRunId !== runId) {
      throw new DossierAssemblyInconsistentError('Memo runId does not match calculation runId', {
        memoRunId,
        runId,
      });
    }

    if (input.memo.revisionId !== undefined) {
      const memoRevisionId = parseBrandedOrThrow(
        parseRevisionId,
        input.memo.revisionId,
        'memo.revisionId',
      );
      if (memoRevisionId !== runRevisionId) {
        throw new DossierAssemblyInconsistentError(
          'Memo revisionId does not match calculation run revisionId',
          { memoRevisionId, runRevisionId },
        );
      }
    }

    if (input.memo.validationStatus !== 'passed') {
      throw new DossierAssemblyInconsistentError(
        'Memo must have validationStatus === "passed" before dossier assembly',
        { validationStatus: input.memo.validationStatus },
      );
    }
  }

  // 2. Validate run metadata & ruleRef
  const engineVersion = assertNonEmptyString(input.run.engineVersion, 'run.engineVersion');
  const asOf = assertNonEmptyString(input.run.asOf, 'run.asOf');
  const resultsHash = assertNonEmptyString(input.run.resultsHash, 'run.resultsHash');
  const runCreatedAt =
    input.run.createdAt !== undefined
      ? assertNonEmptyString(input.run.createdAt, 'run.createdAt')
      : undefined;

  const revisionNo =
    input.businessCase.revisionNo !== undefined
      ? assertNonNegativeSafeInt(input.businessCase.revisionNo, 'businessCase.revisionNo')
      : undefined;
  const inputsHash =
    input.businessCase.inputsHash !== undefined
      ? assertNonEmptyString(input.businessCase.inputsHash, 'businessCase.inputsHash')
      : undefined;

  assertRecord(input.run.ruleRef, 'run.ruleRef');
  const rulePackId = parseBrandedOrThrow(parseRulePackId, input.run.ruleRef.id, 'run.ruleRef.id');
  const packKey = assertNonEmptyString(input.run.ruleRef.packKey, 'run.ruleRef.packKey');
  const ruleVersion = assertNonEmptyString(input.run.ruleRef.version, 'run.ruleRef.version');
  const ruleContentHash = assertNonEmptyString(
    input.run.ruleRef.contentHash,
    'run.ruleRef.contentHash',
  );
  const marketplace = assertNonEmptyString(
    input.run.ruleRef.marketplace,
    'run.ruleRef.marketplace',
  );
  if (!isBookFormat(input.run.ruleRef.format)) {
    throw new DossierAssemblyIncompleteError(
      `Invalid book format in "run.ruleRef.format": "${String(input.run.ruleRef.format)}"`,
      { fieldPath: 'run.ruleRef.format' },
    );
  }
  let ruleCurrency: CurrencyCode;
  try {
    ruleCurrency = parseCurrencyCode(input.run.ruleRef.currency);
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierAssemblyIncompleteError(
        `Invalid currency in "run.ruleRef.currency": ${err.message}`,
        {
          fieldPath: 'run.ruleRef.currency',
          causeCode: err.code,
        },
      );
    }
    throw err;
  }

  // 3. Validate disclaimer (cannot be omitted)
  const disclaimer = assertNonEmptyString(input.run.disclaimer, 'run.disclaimer');
  if (!disclaimer.includes(SCENARIO_DISCLAIMER_TEXT)) {
    throw new DossierAssemblyInconsistentError(
      'Run disclaimer must include the mandatory illustrative scenario disclaimer text',
      { fieldPath: 'run.disclaimer' },
    );
  }

  // 4. Validate scenarios (no arithmetic, no recomputation)
  assertRecord(input.run.scenarios, 'run.scenarios');
  assertRecord(input.run.scenarios.ordering, 'run.scenarios.ordering');
  const scenarios = Object.freeze({
    low: toScenarioSnapshot('low', input.run.scenarios.low, ruleCurrency, 'run.scenarios.low'),
    base: toScenarioSnapshot('base', input.run.scenarios.base, ruleCurrency, 'run.scenarios.base'),
    high: toScenarioSnapshot('high', input.run.scenarios.high, ruleCurrency, 'run.scenarios.high'),
    ordering: Object.freeze({
      areInputsMonotonicallyOrdered: assertBoolean(
        input.run.scenarios.ordering.areInputsMonotonicallyOrdered,
        'run.scenarios.ordering.areInputsMonotonicallyOrdered',
      ),
      areTotalsMonotonicallyOrdered: assertBoolean(
        input.run.scenarios.ordering.areTotalsMonotonicallyOrdered,
        'run.scenarios.ordering.areTotalsMonotonicallyOrdered',
      ),
      netContributionOrderingSatisfied: assertBoolean(
        input.run.scenarios.ordering.netContributionOrderingSatisfied,
        'run.scenarios.ordering.netContributionOrderingSatisfied',
      ),
      revenueOrderingSatisfied: assertBoolean(
        input.run.scenarios.ordering.revenueOrderingSatisfied,
        'run.scenarios.ordering.revenueOrderingSatisfied',
      ),
    }),
  });

  // 5. Validate break-even
  const breakEven = toBreakEvenSnapshot(input.run.breakEven, ruleCurrency);

  // 6. Validate sensitivity (preserve server-provided ranking order verbatim)
  assertRecord(input.run.sensitivity, 'run.sensitivity');
  const rankingMetric = assertNonEmptyString(
    input.run.sensitivity.rankingMetric,
    'run.sensitivity.rankingMetric',
  );
  if (!Array.isArray(input.run.sensitivity.rankedDrivers)) {
    throw new DossierAssemblyIncompleteError('Expected array for "run.sensitivity.rankedDrivers"', {
      fieldPath: 'run.sensitivity.rankedDrivers',
    });
  }
  let previousRank = 0;
  const rankedDrivers: DossierSensitivityDriverSnapshot[] = input.run.sensitivity.rankedDrivers.map(
    (d, idx) => {
      const dPath = `run.sensitivity.rankedDrivers[${idx}]`;
      assertRecord(d, dPath);
      const rank = assertNonNegativeSafeInt(d.rank, `${dPath}.rank`);
      if (rank < 1 || rank <= previousRank) {
        throw new DossierAssemblyInconsistentError(
          `Sensitivity driver rank at index ${idx} must be strictly increasing from 1 (got ${rank} after ${previousRank})`,
          { fieldPath: `${dPath}.rank`, rank, previousRank },
        );
      }
      previousRank = rank;
      return Object.freeze({
        rank,
        driver: assertNonEmptyString(d.driver, `${dPath}.driver`),
        perturbation: assertNonEmptyString(d.perturbation, `${dPath}.perturbation`),
        baselineNetContribution: toMoneySnapshot(
          d.baselineNetContribution,
          ruleCurrency,
          `${dPath}.baselineNetContribution`,
        ),
        lowerNetContribution: toMoneySnapshot(
          d.lowerNetContribution,
          ruleCurrency,
          `${dPath}.lowerNetContribution`,
        ),
        upperNetContribution: toMoneySnapshot(
          d.upperNetContribution,
          ruleCurrency,
          `${dPath}.upperNetContribution`,
        ),
        deltaLower: toMoneySnapshot(d.deltaLower, ruleCurrency, `${dPath}.deltaLower`),
        deltaUpper: toMoneySnapshot(d.deltaUpper, ruleCurrency, `${dPath}.deltaUpper`),
        impactScore: toMoneySnapshot(d.impactScore, ruleCurrency, `${dPath}.impactScore`),
      });
    },
  );

  // 7. Validate provenance (deterministic sort by field)
  if (!Array.isArray(input.run.provenance)) {
    throw new DossierAssemblyIncompleteError('Expected array for "run.provenance"', {
      fieldPath: 'run.provenance',
    });
  }
  const provenanceEntries: DossierProvenanceEntry[] = input.run.provenance.map((entry, idx) => {
    const pPath = `run.provenance[${idx}]`;
    assertRecord(entry, pPath);
    const field = assertNonEmptyString(entry.field, `${pPath}.field`);
    try {
      assertProvenance(entry.provenance);
    } catch (err) {
      if (err instanceof DomainError) {
        throw new DossierAssemblyIncompleteError(`Invalid provenance at "${pPath}.provenance"`, {
          fieldPath: `${pPath}.provenance`,
        });
      }
      throw err;
    }
    return Object.freeze({
      field,
      provenance: entry.provenance,
    });
  });
  provenanceEntries.sort((a, b) => (a.field < b.field ? -1 : a.field > b.field ? 1 : 0));

  const estimatesAndAssumptions = provenanceEntries.filter(
    (entry) => entry.provenance === 'estimate' || entry.provenance === 'assumption',
  );

  // 8. Validate missingEvidence (cannot be omitted)
  if (!Array.isArray(input.run.missingEvidence)) {
    throw new DossierAssemblyIncompleteError('Expected array for "run.missingEvidence"', {
      fieldPath: 'run.missingEvidence',
    });
  }
  const missingEvidence = Object.freeze(
    input.run.missingEvidence.map((item, idx) =>
      assertNonEmptyString(item, `run.missingEvidence[${idx}]`),
    ),
  );

  // 9. Validate optional evidenceItems (must match run.revisionId if provided)
  const evidenceItemsInput = input.evidenceItems === undefined ? [] : input.evidenceItems;
  if (!Array.isArray(evidenceItemsInput)) {
    throw new DossierAssemblyIncompleteError('Expected array for "evidenceItems"', {
      fieldPath: 'evidenceItems',
    });
  }
  const evidenceItems: DossierEvidenceItemSnapshot[] = evidenceItemsInput.map((item, idx) => {
    const ePath = `evidenceItems[${idx}]`;
    assertRecord(item, ePath);
    if (item.revisionId !== undefined) {
      const itemRevId = parseBrandedOrThrow(
        parseRevisionId,
        item.revisionId,
        `${ePath}.revisionId`,
      );
      if (itemRevId !== runRevisionId) {
        throw new DossierAssemblyInconsistentError(
          `Evidence item at index ${idx} belongs to revision "${itemRevId}", expected "${runRevisionId}"`,
          { fieldPath: `${ePath}.revisionId`, itemRevId, runRevisionId },
        );
      }
    }
    try {
      assertProvenance(item.provenance);
    } catch (err) {
      if (err instanceof DomainError) {
        throw new DossierAssemblyIncompleteError(`Invalid provenance at "${ePath}.provenance"`, {
          fieldPath: `${ePath}.provenance`,
        });
      }
      throw err;
    }
    if (item.fieldPath !== null && typeof item.fieldPath !== 'string') {
      throw new DossierAssemblyIncompleteError(`Expected string or null for "${ePath}.fieldPath"`, {
        fieldPath: `${ePath}.fieldPath`,
      });
    }
    if (item.sourceRef !== null && typeof item.sourceRef !== 'string') {
      throw new DossierAssemblyIncompleteError(`Expected string or null for "${ePath}.sourceRef"`, {
        fieldPath: `${ePath}.sourceRef`,
      });
    }
    if (
      item.capturedAt !== undefined &&
      item.capturedAt !== null &&
      typeof item.capturedAt !== 'string'
    ) {
      throw new DossierAssemblyIncompleteError(
        `Expected string, null, or undefined for "${ePath}.capturedAt"`,
        { fieldPath: `${ePath}.capturedAt` },
      );
    }
    return Object.freeze({
      kind: assertNonEmptyString(item.kind, `${ePath}.kind`),
      fieldPath: item.fieldPath,
      provenance: item.provenance,
      summary: assertNonEmptyString(item.summary, `${ePath}.summary`),
      sourceRef: item.sourceRef,
      capturedAt: item.capturedAt ?? null,
    });
  });

  // 10. Validate optional memo snapshot
  let memoSnapshot: DossierDocument['memo'] = null;
  if (input.memo !== null) {
    const memoId = parseBrandedOrThrow(parseMemoId, input.memo.memoId, 'memo.memoId');
    const memoRunId = parseBrandedOrThrow(parseRunId, input.memo.runId, 'memo.runId');
    const promptId = assertNonEmptyString(input.memo.promptId, 'memo.promptId');
    const promptVersion = assertNonEmptyString(input.memo.promptVersion, 'memo.promptVersion');
    const modelId = assertNonEmptyString(input.memo.modelId, 'memo.modelId');
    const memoContent = cloneMemoContent(input.memo.content);
    memoSnapshot = Object.freeze({
      memoId,
      runId: memoRunId,
      promptId,
      promptVersion,
      modelId,
      validationStatus: 'passed',
      content: memoContent,
    });
  }

  // 11. Clone optional trace
  let trace: Readonly<Record<string, unknown>> | undefined;
  if (input.run.trace !== undefined) {
    assertRecord(input.run.trace, 'run.trace');
    trace = clonePlainJsonValue(input.run.trace, 'run.trace') as Readonly<Record<string, unknown>>;
  }

  return Object.freeze({
    schemaVersion: DOSSIER_SCHEMA_VERSION,
    identity: Object.freeze({
      runId,
      revisionId: runRevisionId,
      caseId,
      ...(revisionNo !== undefined ? { revisionNo } : {}),
      ...(inputsHash !== undefined ? { inputsHash } : {}),
      engineVersion,
      asOf,
      resultsHash,
      ...(runCreatedAt !== undefined ? { runCreatedAt } : {}),
    }),
    businessCase: Object.freeze({
      caseId,
      title,
      revisionId: caseRevisionId,
      ...(revisionNo !== undefined ? { revisionNo } : {}),
      ...(inputsHash !== undefined ? { inputsHash } : {}),
    }),
    ruleRef: Object.freeze({
      id: rulePackId,
      packKey,
      version: ruleVersion,
      contentHash: ruleContentHash,
      marketplace,
      format: input.run.ruleRef.format,
      currency: ruleCurrency,
    }),
    memo: memoSnapshot,
    scenarios,
    breakEven,
    sensitivity: Object.freeze({
      rankingMetric,
      rankedDrivers: Object.freeze(rankedDrivers),
    }),
    provenance: Object.freeze(provenanceEntries),
    evidenceItems: Object.freeze(evidenceItems),
    missingEvidence,
    estimatesAndAssumptions: Object.freeze(estimatesAndAssumptions),
    uncertainties: memoSnapshot ? memoSnapshot.content.uncertainties : Object.freeze([]),
    questionsToInvestigate: memoSnapshot
      ? memoSnapshot.content.questionsToInvestigate
      : Object.freeze([]),
    disclaimer,
    ...(trace !== undefined ? { trace } : {}),
    presentation: Object.freeze({
      sectionOrder: DOSSIER_SECTION_IDS,
      sectionTitles: DOSSIER_SECTION_TITLES,
      memoHeadingLabels: MEMO_SECTION_HEADING_LABELS,
      illustrativeNotice: SCENARIO_DISCLAIMER_TEXT,
    }),
  });
}
