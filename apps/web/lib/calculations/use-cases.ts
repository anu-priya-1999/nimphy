import {
  CALC_ENGINE_MODULE_VERSION,
  CalcEngineError,
  calculateBreakEven,
  calculateSensitivity,
  calculateTriadScenarios,
  type BreakEvenResult,
  type CalcAdditionalUnitCostItem,
  type SensitivityDriverConfig,
  type SensitivityResult,
  type TriadScenariosResult,
} from '@nimphy/calc-engine';
import {
  CurrencyMismatchError,
  InvalidMoneyError,
  Money,
  MoneyOverflowError,
  SCENARIO_DISCLAIMER_TEXT,
  hashCanonicalJson,
  type BookFormat,
  type CaseId,
  type CurrencyCode,
  type RulePackId,
  type RunId,
  type ScenarioName,
  type UserId,
} from '@nimphy/domain';
import type {
  CalculationRepository,
  CalculationRunRuleRef,
  CalculationRunWithRulePack,
  CaseRepository,
  RulePackRecord,
  RulePackRepository,
  SubscriptionRepository,
} from '@nimphy/persistence';
import {
  RulePackNotFoundError,
  normalizeAsOfDate,
  parseRulePack,
  selectRulePack,
  type RulePack,
} from '@nimphy/rules';
import { ApiProblemError } from '../api/errors';
import {
  computeMissingEvidenceFields,
  validateSaveRevisionBodyResult,
  type ValidatedCaseInputsDto,
  type ValidatedSaveRevisionInput,
} from '../cases/shared-validation';
import { assertCalculationQuotaAllowedUseCase } from '../subscriptions/use-cases';
import type { ValidatedRunCalculationInput } from './validation';

export interface CalculationUseCaseDeps {
  readonly caseRepo: CaseRepository;
  readonly rulePackRepo: RulePackRepository;
  readonly calcRepo: CalculationRepository;
  readonly subscriptionRepo?: SubscriptionRepository;
  readonly env?: Record<string, string | undefined>;
  readonly runInTransaction: <R>(
    fn: (txCalcRepo: CalculationRepository) => Promise<R>,
  ) => Promise<R>;
}

export interface GetRunUseCaseDeps {
  readonly calcRepo: CalculationRepository;
  readonly caseRepo?: CaseRepository;
}

export interface GetRulePackUseCaseDeps {
  readonly rulePackRepo: RulePackRepository;
}

export interface MoneyDto {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface CalculationRunDto {
  readonly runId: string;
  readonly revisionId: string;
  readonly ruleRef: {
    readonly id: string;
    readonly packKey: string;
    readonly version: string;
    readonly contentHash: string;
    readonly marketplace: string;
    readonly format: BookFormat;
    readonly currency: CurrencyCode;
  };
  readonly engineVersion: string;
  readonly asOf: string;
  readonly resultsHash: string;
  readonly scenarios: Record<string, unknown>;
  readonly breakEven: Record<string, unknown>;
  readonly sensitivity: Record<string, unknown>;
  readonly missingEvidence: readonly string[];
  readonly isIllustrative: true;
  readonly disclaimer: string;
  readonly createdAt: string;
  readonly trace?: Record<string, unknown>;
}

export interface RulePackDto {
  readonly id: string;
  readonly packKey: string;
  readonly version: string;
  readonly status: 'draft' | 'published' | 'retired';
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly createdAt: string;
}

function moneyToDto(money: Money): MoneyDto {
  return {
    amountMinor: money.amountMinor,
    currency: money.currency,
  };
}

function toRulePackEntity(record: RulePackRecord): RulePack {
  return parseRulePack({
    id: record.id,
    packKey: record.packKey,
    version: record.version,
    status: record.status,
    marketplace: record.marketplace,
    format: record.format,
    currency: record.currency,
    effectiveFrom: record.effectiveFrom,
    effectiveTo: record.effectiveTo,
    sourceRef: record.sourceRef,
    sourceRetrievedAt: record.sourceRetrievedAt,
    content: record.content,
    contentHash: record.contentHash,
  });
}

function computeFixedCostTotal(inputs: ValidatedCaseInputsDto): Money {
  const currency = inputs.listPrice.value.currency;
  let total = Money.zero(currency);
  for (const item of inputs.fixedCosts) {
    total = total.add(Money.of(item.value.amountMinor, item.value.currency));
  }
  return total;
}

function buildScenarioDto(
  scenarioName: ScenarioName,
  s: TriadScenariosResult['scenarios']['base'],
): Record<string, unknown> {
  return {
    scenarioName,
    units: s.units,
    listPrice: moneyToDto(s.listPrice),
    revenue: moneyToDto(s.revenue),
    grossRoyalty: moneyToDto(s.grossRoyalty),
    applicableCost: moneyToDto(s.applicableCost),
    netContribution: moneyToDto(s.netContribution),
  };
}

function buildNormalizedResults(
  triad: TriadScenariosResult,
  breakEven: BreakEvenResult,
  sensitivity: SensitivityResult,
  normalizedDrivers: readonly SensitivityDriverConfig[],
): {
  readonly scenarios: Record<string, unknown>;
  readonly breakEven: Record<string, unknown>;
  readonly sensitivity: Record<string, unknown>;
} {
  const scenarios = {
    low: buildScenarioDto('low', triad.scenarios.low),
    base: buildScenarioDto('base', triad.scenarios.base),
    high: buildScenarioDto('high', triad.scenarios.high),
    ordering: {
      areInputsMonotonicallyOrdered: triad.ordering.areInputsMonotonicallyOrdered,
      areTotalsMonotonicallyOrdered: triad.ordering.areTotalsMonotonicallyOrdered,
      netContributionOrderingSatisfied: triad.ordering.netContributionOrderingSatisfied,
      revenueOrderingSatisfied: triad.ordering.revenueOrderingSatisfied,
    },
  };

  const breakEvenDto: Record<string, unknown> = breakEven.reachable
    ? {
        reachable: true,
        units: breakEven.units,
        revenue: moneyToDto(breakEven.revenue),
        fixedCost: moneyToDto(breakEven.fixedCost),
        unitContributionMinor: breakEven.unitContributionMinor,
      }
    : {
        reachable: false,
        unreachableReason: breakEven.unreachableReason,
        fixedCost: moneyToDto(breakEven.fixedCost),
        unitContributionMinor: breakEven.unitContributionMinor,
      };

  const sensitivityDto = {
    rankingMetric: sensitivity.rankingMetric,
    declaredDrivers: normalizedDrivers.map((d) => ({
      driver: d.driver,
      perturbation: d.perturbation,
    })),
    rankedDrivers: sensitivity.rankedDrivers.map((d) => ({
      rank: d.rank,
      driver: d.driver,
      perturbation: d.perturbation,
      baselineValue: d.baselineValue,
      lowerValue: d.lowerValue,
      upperValue: d.upperValue,
      baselineNetContribution: moneyToDto(d.baselineNetContribution),
      lowerNetContribution: moneyToDto(d.lowerNetContribution),
      upperNetContribution: moneyToDto(d.upperNetContribution),
      deltaLower: moneyToDto(d.deltaLower),
      deltaUpper: moneyToDto(d.deltaUpper),
      impactScore: moneyToDto(d.impactScore),
    })),
  };

  return {
    scenarios,
    breakEven: breakEvenDto,
    sensitivity: sensitivityDto,
  };
}

/**
 * Validates persisted revision JSONB inputs against their stored `inputsSchemaVersion`
 * at the application boundary before any calculation or evidence inspection consumes them.
 * Invalid persisted data is treated as an internal data-integrity failure (`ERR-SYS-001`).
 */
function validatePersistedRevisionInputs(revision: {
  readonly inputsSchemaVersion: number;
  readonly inputs: unknown;
}): ValidatedSaveRevisionInput {
  const result = validateSaveRevisionBodyResult({
    inputsSchemaVersion: revision.inputsSchemaVersion,
    inputs: revision.inputs,
  });
  if (!result.ok) {
    throw new ApiProblemError('ERR-SYS-001', 'Persisted revision inputs failed schema validation');
  }
  return result.value;
}

/**
 * Adapts validated versioned case revision inputs (v1 or v2) to the v0.2.0 calculation engine cost model.
 * Relies strictly on the validated `inputsSchemaVersion` discriminant (no JSON-field-presence fallback):
 * - v1: legacy `unitProductionCost` maps to `platformCostOverrideMinor`; `additionalUnitCosts` defaults to [].
 * - v2: `platformCostOverride` and `additionalUnitCosts` are consumed directly.
 */
export function resolveCalculationCostInputs(validatedRevision: ValidatedSaveRevisionInput): {
  readonly platformCostOverrideMinor?: number;
  readonly additionalUnitCosts: readonly CalcAdditionalUnitCostItem[];
} {
  if (validatedRevision.inputsSchemaVersion === 2) {
    const v2 = validatedRevision.inputs;
    return {
      ...(v2.platformCostOverride !== undefined
        ? { platformCostOverrideMinor: v2.platformCostOverride.value.amountMinor }
        : {}),
      additionalUnitCosts: v2.additionalUnitCosts.map((item) => ({
        label: item.label,
        amountMinor: item.value.amountMinor,
      })),
    };
  }

  if (validatedRevision.inputsSchemaVersion === 1) {
    const v1 = validatedRevision.inputs;
    return {
      ...(v1.unitProductionCost !== undefined
        ? { platformCostOverrideMinor: v1.unitProductionCost.value.amountMinor }
        : {}),
      additionalUnitCosts: [],
    };
  }

  throw new ApiProblemError('ERR-SYS-001', 'Unsupported revision schema version');
}

function executeEngineCalculation(params: {
  readonly validatedRevision: ValidatedSaveRevisionInput;
  readonly rulePack: RulePack;
  readonly normalizedDrivers: readonly SensitivityDriverConfig[];
}): {
  readonly normalizedResults: {
    readonly scenarios: Record<string, unknown>;
    readonly breakEven: Record<string, unknown>;
    readonly sensitivity: Record<string, unknown>;
  };
  readonly persistedTrace: Record<string, unknown>;
} {
  const { validatedRevision, rulePack, normalizedDrivers } = params;
  const inputs = validatedRevision.inputs;
  const currency = inputs.listPrice.value.currency;

  try {
    const fixedCost = computeFixedCostTotal(inputs);
    const { platformCostOverrideMinor, additionalUnitCosts } =
      resolveCalculationCostInputs(validatedRevision);

    const triad = calculateTriadScenarios(
      {
        scenarios: {
          low: inputs.scenarios.low,
          base: inputs.scenarios.base,
          high: inputs.scenarios.high,
        },
        currency,
        format: inputs.format,
        pages: inputs.pageCount,
        fileSizeMb: inputs.fileSizeMb,
        platformCostOverrideMinor,
        additionalUnitCosts,
      },
      rulePack,
    );

    const breakEven = calculateBreakEven(
      {
        fixedCost,
        listPriceMinor: inputs.scenarios.base.listPriceMinor,
        currency,
        format: inputs.format,
        pages: inputs.pageCount,
        fileSizeMb: inputs.fileSizeMb,
        costVariancePercent: inputs.scenarios.base.costVariancePercent,
        platformCostOverrideMinor,
        additionalUnitCosts,
      },
      rulePack,
    );

    const sensitivity = calculateSensitivity(
      {
        baseline: {
          units: inputs.scenarios.base.units,
          listPriceMinor: inputs.scenarios.base.listPriceMinor,
          costVariancePercent: inputs.scenarios.base.costVariancePercent,
          currency,
          format: inputs.format,
          pages: inputs.pageCount,
          fileSizeMb: inputs.fileSizeMb,
          scenarioName: 'base',
          platformCostOverrideMinor,
          additionalUnitCosts,
        },
        drivers: normalizedDrivers,
      },
      rulePack,
    );

    const normalizedResults = buildNormalizedResults(
      triad,
      breakEven,
      sensitivity,
      normalizedDrivers,
    );

    const rawTrace = {
      scenarios: {
        low: triad.scenarios.low.trace,
        base: triad.scenarios.base.trace,
        high: triad.scenarios.high.trace,
      },
      breakEven: breakEven.trace,
      sensitivity: sensitivity.trace,
    };

    const persistedTrace = JSON.parse(JSON.stringify(rawTrace)) as Record<string, unknown>;

    return { normalizedResults, persistedTrace };
  } catch (err) {
    if (
      err instanceof CalcEngineError ||
      err instanceof MoneyOverflowError ||
      err instanceof CurrencyMismatchError ||
      err instanceof InvalidMoneyError
    ) {
      throw new ApiProblemError('ERR-CALC-002', 'Inputs out of supported range');
    }
    throw err;
  }
}

function toCalculationRunDto(params: {
  readonly record: CalculationRunWithRulePack;
  readonly asOf: string;
  readonly missingEvidence: readonly string[];
  readonly includeTrace: boolean;
}): CalculationRunDto {
  const { record, asOf, missingEvidence, includeTrace } = params;
  const { run, ruleRef } = record;
  const results = run.results as {
    scenarios: Record<string, unknown>;
    breakEven: Record<string, unknown>;
    sensitivity: Record<string, unknown>;
  };

  return {
    runId: run.id,
    revisionId: run.revisionId,
    ruleRef: {
      id: ruleRef.id,
      packKey: ruleRef.packKey,
      version: ruleRef.version,
      contentHash: ruleRef.contentHash,
      marketplace: ruleRef.marketplace,
      format: ruleRef.format,
      currency: ruleRef.currency,
    },
    engineVersion: run.engineVersion,
    asOf,
    resultsHash: run.resultsHash,
    scenarios: results.scenarios,
    breakEven: results.breakEven,
    sensitivity: results.sensitivity,
    missingEvidence,
    isIllustrative: true,
    disclaimer: SCENARIO_DISCLAIMER_TEXT,
    createdAt: run.createdAt.toISOString(),
    ...(includeTrace ? { trace: run.trace } : {}),
  };
}

class SelectionRaceLostError extends Error {
  constructor(readonly winningPackId: RulePackId) {
    super(`Selection race lost to Rule Pack "${winningPackId}"`);
    this.name = 'SelectionRaceLostError';
  }
}

class RunInsertRaceLostError extends Error {
  constructor() {
    super('Calculation run insert race lost');
    this.name = 'RunInsertRaceLostError';
  }
}

export async function runCalculationUseCase(
  deps: CalculationUseCaseDeps,
  input: {
    readonly userId: UserId;
    readonly caseId: CaseId;
    readonly revisionNo: number;
    readonly validated: ValidatedRunCalculationInput;
    readonly correlationId: string;
  },
): Promise<CalculationRunDto> {
  // 1. Load owned immutable revision (404 if missing, unowned, or pending_deletion)
  const revisionResult = await deps.caseRepo.getRevision({
    userId: input.userId,
    caseId: input.caseId,
    revisionNo: input.revisionNo,
  });
  if (!revisionResult) {
    throw new ApiProblemError('ERR-RES-001', 'Resource not found');
  }

  const { revision, evidenceItems } = revisionResult;

  // 2. Runtime-validate persisted revision JSONB against its stored inputsSchemaVersion
  const validatedRevision = validatePersistedRevisionInputs(revision);
  const inputs = validatedRevision.inputs;

  // 3. Calculation-time listPrice equality invariant
  if (inputs.listPrice.value.amountMinor !== inputs.scenarios.base.listPriceMinor) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [
        {
          path: 'inputs.scenarios.base.listPriceMinor',
          code: 'ERR-VAL-002',
          message:
            'inputs.listPrice.value.amountMinor must equal inputs.scenarios.base.listPriceMinor',
        },
      ],
    });
  }

  const asOf = normalizeAsOfDate(revision.createdAt);
  const missingEvidence = computeMissingEvidenceFields(inputs, evidenceItems);
  const engineVersion = CALC_ENGINE_MODULE_VERSION;
  const { requestParamsHash, normalizedSensitivityDrivers } = input.validated;

  // 4. Fast-path natural idempotency read before quota enforcement or Rule Pack selection (ADR-024)
  const existingRun = await deps.calcRepo.findRunByRequestIdentity({
    revisionId: revision.id,
    engineVersion,
    requestParamsHash,
  });
  if (existingRun) {
    return toCalculationRunDto({
      record: existingRun,
      asOf,
      missingEvidence,
      includeTrace: false,
    });
  }

  // 5. Enforce calculation quota only for genuinely new calculations (never on idempotent replay)
  if (deps.subscriptionRepo) {
    await assertCalculationQuotaAllowedUseCase(
      { subscriptionRepo: deps.subscriptionRepo, env: deps.env },
      { userId: input.userId },
    );
  }

  // 6. Resolve candidate Rule Pack (pinned if already selected, otherwise selectRulePack)
  const pinnedPackId = await deps.calcRepo.getPinnedRulePackId(revision.id);
  let activeRulePack: RulePack;

  if (pinnedPackId) {
    const pinnedRecord = await deps.rulePackRepo.getRulePackById(pinnedPackId);
    if (!pinnedRecord) {
      throw new ApiProblemError('ERR-CALC-001', 'No applicable Rule Pack');
    }
    activeRulePack = toRulePackEntity(pinnedRecord);
  } else {
    const candidateRecords = await deps.rulePackRepo.findRulePacksByCriteria({
      marketplace: inputs.marketplace,
      format: inputs.format,
      currency: inputs.listPrice.value.currency,
      asOf,
      status: 'published',
    });

    try {
      const candidateEntities = candidateRecords.map(toRulePackEntity);
      activeRulePack = selectRulePack(candidateEntities, {
        marketplace: inputs.marketplace,
        format: inputs.format,
        asOf,
        status: 'published',
      });
    } catch (err) {
      if (err instanceof RulePackNotFoundError) {
        throw new ApiProblemError('ERR-CALC-001', 'No applicable Rule Pack');
      }
      throw err;
    }
  }

  // 6. Compute outside transaction; retry if selection race is lost (ADR-024)
  for (let attempt = 0; attempt < 3; attempt++) {
    const { normalizedResults, persistedTrace } = executeEngineCalculation({
      validatedRevision,
      rulePack: activeRulePack,
      normalizedDrivers: normalizedSensitivityDrivers,
    });

    const resultsHash = hashCanonicalJson({
      resultsHashSchemaVersion: 1,
      revisionId: revision.id,
      inputsHash: revision.inputsHash,
      inputsSchemaVersion: validatedRevision.inputsSchemaVersion,
      asOf,
      requestParamsHash,
      sensitivityDrivers: normalizedSensitivityDrivers,
      rulePack: {
        id: activeRulePack.id,
        packKey: activeRulePack.packKey,
        version: activeRulePack.version,
        contentHash: activeRulePack.contentHash,
        marketplace: activeRulePack.marketplace,
        format: activeRulePack.format,
        currency: activeRulePack.currency,
      },
      engineVersion,
      results: normalizedResults,
    });

    const scenarioParams = {
      requestParamsSchemaVersion: 1,
      asOf,
      sensitivityDrivers: normalizedSensitivityDrivers,
    };

    try {
      const createdRun = await deps.runInTransaction(async (txCalcRepo) => {
        const winningPackId = await txCalcRepo.pinRulePackSelection({
          revisionId: revision.id,
          rulePackId: activeRulePack.id,
          selectedAsOf: asOf,
        });

        if (winningPackId !== activeRulePack.id) {
          throw new SelectionRaceLostError(winningPackId);
        }

        const insertResult = await txCalcRepo.insertCalculationRunIfAbsent({
          revisionId: revision.id,
          rulePackId: activeRulePack.id,
          engineVersion,
          requestParamsHash,
          scenarioParams,
          results: normalizedResults,
          trace: persistedTrace,
          resultsHash,
          actorUserId: input.userId,
          correlationId: input.correlationId,
        });

        if (!insertResult.inserted) {
          throw new RunInsertRaceLostError();
        }

        return insertResult.run;
      });

      const ruleRef: CalculationRunRuleRef = {
        id: activeRulePack.id,
        packKey: activeRulePack.packKey,
        version: activeRulePack.version,
        contentHash: activeRulePack.contentHash,
        marketplace: activeRulePack.marketplace,
        format: activeRulePack.format,
        currency: activeRulePack.currency,
      };

      return toCalculationRunDto({
        record: { run: createdRun, ruleRef },
        asOf,
        missingEvidence,
        includeTrace: false,
      });
    } catch (err) {
      if (err instanceof SelectionRaceLostError) {
        const winningRecord = await deps.rulePackRepo.getRulePackById(err.winningPackId);
        if (!winningRecord) {
          throw new ApiProblemError('ERR-CALC-001', 'No applicable Rule Pack');
        }
        activeRulePack = toRulePackEntity(winningRecord);
        continue;
      }

      if (err instanceof RunInsertRaceLostError) {
        const winningRun = await deps.calcRepo.findRunByRequestIdentity({
          revisionId: revision.id,
          engineVersion,
          requestParamsHash,
        });
        if (!winningRun) {
          throw new Error('Calculation run insert race lost, but winning run could not be read');
        }
        return toCalculationRunDto({
          record: winningRun,
          asOf,
          missingEvidence,
          includeTrace: false,
        });
      }

      throw err;
    }
  }

  throw new Error('Exceeded maximum Rule Pack selection race retries');
}

export async function getCalculationRunUseCase(
  deps: GetRunUseCaseDeps,
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly includeTrace: boolean;
  },
): Promise<CalculationRunDto> {
  const record = await deps.calcRepo.getRunByIdForUser({
    userId: input.userId,
    runId: input.runId,
  });

  if (!record) {
    throw new ApiProblemError('ERR-RES-001', 'Resource not found');
  }

  const scenarioParams = record.run.scenarioParams as { asOf?: string };
  const asOf =
    typeof scenarioParams.asOf === 'string'
      ? scenarioParams.asOf
      : normalizeAsOfDate(record.run.createdAt);

  // Derive missingEvidence if caseRepo is provided, otherwise empty
  let missingEvidence: readonly string[] = [];
  if (deps.caseRepo) {
    const revRow = await deps.caseRepo.getRevisionByIdForUser?.({
      userId: input.userId,
      revisionId: record.run.revisionId,
    });
    if (revRow) {
      const validatedRevision = validatePersistedRevisionInputs(revRow.revision);
      missingEvidence = computeMissingEvidenceFields(
        validatedRevision.inputs,
        revRow.evidenceItems,
      );
    }
  }

  return toCalculationRunDto({
    record,
    asOf,
    missingEvidence,
    includeTrace: input.includeTrace,
  });
}

export async function getRulePackUseCase(
  deps: GetRulePackUseCaseDeps,
  input: {
    readonly packId: RulePackId;
  },
): Promise<RulePackDto> {
  const record = await deps.rulePackRepo.getRulePackById(input.packId, {
    allowedStatuses: ['published', 'retired'],
  });

  if (!record) {
    throw new ApiProblemError('ERR-RES-001', 'Resource not found');
  }

  return {
    id: record.id,
    packKey: record.packKey,
    version: record.version,
    status: record.status,
    marketplace: record.marketplace,
    format: record.format,
    currency: record.currency,
    effectiveFrom: record.effectiveFrom,
    effectiveTo: record.effectiveTo,
    sourceRef: record.sourceRef,
    sourceRetrievedAt: record.sourceRetrievedAt,
    content: record.content,
    contentHash: record.contentHash,
    createdAt: record.createdAt.toISOString(),
  };
}
