import {
  SCENARIO_DISCLAIMER_TEXT,
  isProvenance,
  type CaseId,
  type CurrencyCode,
  type Provenance,
  type RunId,
  type ScenarioName,
  type UserId,
} from '@nimphy/domain';
import {
  assembleAndRenderDossierMarkdown,
  projectDossierFreePreview,
  type DossierAssemblyInput,
  type DossierBreakEvenInput,
  type DossierFreePreview,
  type DossierMoneyInput,
  type DossierProvenanceEntry,
  type DossierScenarioInput,
  type DossierSensitivityDriverInput,
} from '@nimphy/documents';
import type {
  CalculationRepository,
  CalculationRunWithRulePack,
  CaseRepository,
  DossierRepository,
  EvidenceItemRecord,
} from '@nimphy/persistence';
import { ApiProblemError } from '../api/errors';
import { computeMissingEvidenceFields } from '../cases/shared-validation';

export interface DossierPreviewSnapshotDto {
  readonly dossierId: string;
  readonly runId: string;
  readonly version: number;
  readonly format: 'markdown';
  readonly contentHash: string;
  readonly storageKey: null;
  readonly memoId: null;
  readonly createdAt: string;
}

export interface DossierPreviewResponseDto {
  readonly snapshot: DossierPreviewSnapshotDto;
  readonly preview: DossierFreePreview;
}

export interface GetDossierFreePreviewDeps {
  readonly calcRepo: CalculationRepository;
  readonly caseRepo: CaseRepository;
  readonly dossierRepo: DossierRepository;
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Invalid persisted ${label}`);
  }
  return value as Record<string, unknown>;
}

function asDossierMoneyInput(value: unknown, label: string): DossierMoneyInput {
  const rec = asRecord(value, label);
  if (typeof rec.amountMinor !== 'number' || typeof rec.currency !== 'string') {
    throw new Error(`Invalid MoneyDto in ${label}`);
  }
  return {
    amountMinor: rec.amountMinor,
    currency: rec.currency as CurrencyCode,
  };
}

function extractScenarioInput(raw: unknown, scenarioName: ScenarioName): DossierScenarioInput {
  const rec = asRecord(raw, `scenarios.${scenarioName}`);
  if (typeof rec.units !== 'number') {
    throw new Error(`Invalid units in scenarios.${scenarioName}`);
  }
  return {
    scenarioName,
    units: rec.units,
    listPrice: asDossierMoneyInput(rec.listPrice, `scenarios.${scenarioName}.listPrice`),
    revenue: asDossierMoneyInput(rec.revenue, `scenarios.${scenarioName}.revenue`),
    grossRoyalty: asDossierMoneyInput(rec.grossRoyalty, `scenarios.${scenarioName}.grossRoyalty`),
    applicableCost: asDossierMoneyInput(
      rec.applicableCost,
      `scenarios.${scenarioName}.applicableCost`,
    ),
    netContribution: asDossierMoneyInput(
      rec.netContribution,
      `scenarios.${scenarioName}.netContribution`,
    ),
  };
}

function extractBreakEvenInput(raw: unknown, currency: CurrencyCode): DossierBreakEvenInput {
  const rec = asRecord(raw, 'breakEven');
  const fixedCost = asDossierMoneyInput(rec.fixedCost, 'breakEven.fixedCost');

  let unitContribution: DossierMoneyInput | null;
  if (rec.unitContributionMinor === null) {
    unitContribution = null;
  } else if (typeof rec.unitContributionMinor === 'number') {
    unitContribution = { amountMinor: rec.unitContributionMinor, currency };
  } else {
    throw new Error('Invalid breakEven.unitContributionMinor');
  }

  if (rec.reachable === true) {
    if (typeof rec.units !== 'number') {
      throw new Error('Invalid breakEven.units');
    }
    return {
      reachable: true,
      units: rec.units,
      revenue: asDossierMoneyInput(rec.revenue, 'breakEven.revenue'),
      fixedCost,
      unitContribution,
    };
  }

  const reason = rec.unreachableReason;
  if (reason !== 'ZERO_CONTRIBUTION' && reason !== 'NEGATIVE_CONTRIBUTION') {
    throw new Error('Invalid breakEven.unreachableReason');
  }
  return {
    reachable: false,
    unreachableReason: reason,
    fixedCost,
    unitContribution,
  };
}

function extractSensitivityDrivers(raw: unknown): readonly DossierSensitivityDriverInput[] {
  if (!Array.isArray(raw)) {
    throw new Error('Invalid sensitivity.rankedDrivers');
  }
  return raw.map((item, idx) => {
    const rec = asRecord(item, `sensitivity.rankedDrivers[${idx}]`);
    if (typeof rec.rank !== 'number' || typeof rec.driver !== 'string') {
      throw new Error(`Invalid sensitivity driver at index ${idx}`);
    }
    const perturbation =
      typeof rec.perturbation === 'number' || typeof rec.perturbation === 'string'
        ? String(rec.perturbation)
        : '0';
    return {
      rank: rec.rank,
      driver: rec.driver,
      perturbation,
      baselineNetContribution: asDossierMoneyInput(
        rec.baselineNetContribution,
        `sensitivity.rankedDrivers[${idx}].baselineNetContribution`,
      ),
      lowerNetContribution: asDossierMoneyInput(
        rec.lowerNetContribution,
        `sensitivity.rankedDrivers[${idx}].lowerNetContribution`,
      ),
      upperNetContribution: asDossierMoneyInput(
        rec.upperNetContribution,
        `sensitivity.rankedDrivers[${idx}].upperNetContribution`,
      ),
      deltaLower: asDossierMoneyInput(
        rec.deltaLower,
        `sensitivity.rankedDrivers[${idx}].deltaLower`,
      ),
      deltaUpper: asDossierMoneyInput(
        rec.deltaUpper,
        `sensitivity.rankedDrivers[${idx}].deltaUpper`,
      ),
      impactScore: asDossierMoneyInput(
        rec.impactScore,
        `sensitivity.rankedDrivers[${idx}].impactScore`,
      ),
    };
  });
}

function extractProvenanceEntries(
  inputs: Record<string, unknown>,
): readonly DossierProvenanceEntry[] {
  const entries: DossierProvenanceEntry[] = [];
  const listPrice = inputs.listPrice as { provenance?: unknown } | undefined;
  if (listPrice && isProvenance(listPrice.provenance)) {
    entries.push({ field: 'listPrice', provenance: listPrice.provenance });
  }
  const unitProdCost = inputs.unitProductionCost as { provenance?: unknown } | undefined;
  if (unitProdCost && isProvenance(unitProdCost.provenance)) {
    entries.push({ field: 'unitProductionCost', provenance: unitProdCost.provenance });
  }
  const platformCostOverride = inputs.platformCostOverride as { provenance?: unknown } | undefined;
  if (platformCostOverride && isProvenance(platformCostOverride.provenance)) {
    entries.push({ field: 'platformCostOverride', provenance: platformCostOverride.provenance });
  }
  if (Array.isArray(inputs.additionalUnitCosts)) {
    inputs.additionalUnitCosts.forEach((entry, idx) => {
      const item = entry as { provenance?: unknown } | undefined;
      if (item && isProvenance(item.provenance)) {
        entries.push({
          field: `additionalUnitCosts[${idx}]`,
          provenance: item.provenance as Provenance,
        });
      }
    });
  }
  if (Array.isArray(inputs.fixedCosts)) {
    inputs.fixedCosts.forEach((entry, idx) => {
      const item = entry as { provenance?: unknown } | undefined;
      if (item && isProvenance(item.provenance)) {
        entries.push({ field: `fixedCosts[${idx}]`, provenance: item.provenance as Provenance });
      }
    });
  }
  if (entries.length === 0) {
    entries.push({ field: 'listPrice', provenance: 'user_input' });
  }
  return entries;
}

export function buildDossierAssemblyInputFromRun(params: {
  readonly runWithPack: CalculationRunWithRulePack;
  readonly caseId: CaseId;
  readonly caseTitle: string;
  readonly revisionNo: number;
  readonly inputsHash: string;
  readonly revisionInputs: Record<string, unknown>;
  readonly evidenceItems: readonly EvidenceItemRecord[];
}): DossierAssemblyInput {
  const { runWithPack, caseId, caseTitle, revisionNo, inputsHash, revisionInputs, evidenceItems } =
    params;
  const { run, ruleRef } = runWithPack;
  const results = asRecord(run.results, 'run.results');
  const scenarioParams = asRecord(run.scenarioParams, 'run.scenarioParams');
  const scenarios = asRecord(results.scenarios, 'run.results.scenarios');
  const ordering = asRecord(scenarios.ordering, 'run.results.scenarios.ordering');
  const sensitivity = asRecord(results.sensitivity, 'run.results.sensitivity');

  const asOf =
    typeof scenarioParams.asOf === 'string'
      ? scenarioParams.asOf
      : run.createdAt.toISOString().slice(0, 10);

  const normalizedInputs = {
    ...revisionInputs,
    fixedCosts: Array.isArray(revisionInputs.fixedCosts) ? revisionInputs.fixedCosts : [],
  };
  const missingEvidence = computeMissingEvidenceFields(
    normalizedInputs as unknown as Parameters<typeof computeMissingEvidenceFields>[0],
    evidenceItems,
  );

  return {
    businessCase: {
      caseId,
      title: caseTitle,
      revisionId: run.revisionId,
      revisionNo,
      inputsHash,
    },
    run: {
      runId: run.id,
      revisionId: run.revisionId,
      engineVersion: run.engineVersion,
      asOf,
      resultsHash: run.resultsHash,
      createdAt: run.createdAt.toISOString(),
      ruleRef: {
        id: ruleRef.id,
        packKey: ruleRef.packKey,
        version: ruleRef.version,
        contentHash: ruleRef.contentHash,
        marketplace: ruleRef.marketplace,
        format: ruleRef.format,
        currency: ruleRef.currency,
      },
      scenarios: {
        low: extractScenarioInput(scenarios.low, 'low'),
        base: extractScenarioInput(scenarios.base, 'base'),
        high: extractScenarioInput(scenarios.high, 'high'),
        ordering: {
          areInputsMonotonicallyOrdered: Boolean(ordering.areInputsMonotonicallyOrdered),
          areTotalsMonotonicallyOrdered: Boolean(ordering.areTotalsMonotonicallyOrdered),
          netContributionOrderingSatisfied: Boolean(ordering.netContributionOrderingSatisfied),
          revenueOrderingSatisfied: Boolean(ordering.revenueOrderingSatisfied),
        },
      },
      breakEven: extractBreakEvenInput(results.breakEven, ruleRef.currency),
      sensitivity: {
        rankingMetric:
          typeof sensitivity.rankingMetric === 'string'
            ? sensitivity.rankingMetric
            : 'total_net_contribution',
        rankedDrivers: extractSensitivityDrivers(sensitivity.rankedDrivers),
      },
      provenance: extractProvenanceEntries(revisionInputs),
      missingEvidence,
      disclaimer: SCENARIO_DISCLAIMER_TEXT,
    },
    memo: null,
    evidenceItems: evidenceItems.map((item) => ({
      revisionId: item.revisionId,
      kind: item.kind,
      fieldPath: item.fieldPath,
      provenance: item.provenance,
      summary: item.summary,
      sourceRef: item.sourceRef,
      capturedAt: item.capturedAt,
    })),
  };
}

/**
 * Orchestrates deterministic dossier snapshot creation/reuse (OQ-003) and
 * projects the OQ-004 free preview without loading or invoking memo/AI flows.
 */
export async function getDossierFreePreviewUseCase(
  deps: GetDossierFreePreviewDeps,
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly expectedCaseId?: CaseId;
  },
): Promise<DossierPreviewResponseDto> {
  const runWithPack = await deps.calcRepo.getRunByIdForUser({
    runId: input.runId,
    userId: input.userId,
  });
  if (!runWithPack) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const revRow = await deps.caseRepo.getRevisionByIdForUser?.({
    revisionId: runWithPack.run.revisionId,
    userId: input.userId,
  });
  if (!revRow) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  if (input.expectedCaseId !== undefined && revRow.revision.caseId !== input.expectedCaseId) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const caseResult = await deps.caseRepo.getCaseWithLatestRevision({
    caseId: revRow.revision.caseId,
    userId: input.userId,
  });
  if (!caseResult) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const assemblyInput = buildDossierAssemblyInputFromRun({
    runWithPack,
    caseId: caseResult.businessCase.id,
    caseTitle: caseResult.businessCase.title,
    revisionNo: revRow.revision.revisionNo,
    inputsHash: revRow.revision.inputsHash,
    revisionInputs: revRow.revision.inputs,
    evidenceItems: revRow.evidenceItems,
  });

  const assembled = assembleAndRenderDossierMarkdown(assemblyInput);

  const snapshotResult = await deps.dossierRepo.createOrReuseDossierSnapshotForUser({
    runId: input.runId,
    userId: input.userId,
    memoId: null,
    format: 'markdown',
    contentHash: assembled.contentHash,
    storageKey: null,
  });
  if (!snapshotResult) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  const preview = projectDossierFreePreview(assembled.dossier);

  return {
    snapshot: {
      dossierId: snapshotResult.dossier.id,
      runId: snapshotResult.dossier.runId,
      version: snapshotResult.dossier.version,
      format: 'markdown',
      contentHash: snapshotResult.dossier.contentHash,
      storageKey: null,
      memoId: null,
      createdAt: snapshotResult.dossier.createdAt.toISOString(),
    },
    preview,
  };
}
