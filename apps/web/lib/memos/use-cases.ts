import {
  AiBudgetExceededError,
  AiOutputRejectedError,
  DEFAULT_PROMPT_REGISTRY,
  FAKE_LLM_DEFAULT_MODEL_ID,
  FakeLlmAdapter,
  MEMO_DRAFT_V1_TEMPLATE,
  buildModelContext,
  validateMemoDraftResult,
  type ContextBreakEvenInput,
  type ContextEvidenceItemInput,
  type ContextScenarioInput,
  type ContextSensitivityDriverInput,
  type LlmPort,
  type MemoDraftOutput,
  type ModelContextInput,
  type MoneyInputDto,
} from '@nimphy/ai';
import {
  SCENARIO_DISCLAIMER_TEXT,
  isProvenance,
  type CurrencyCode,
  type MemoId,
  type Provenance,
  type RunId,
  type ScenarioName,
  type UserId,
} from '@nimphy/domain';
import type {
  CalculationRepository,
  CalculationRunWithRulePack,
  CaseRepository,
  EvidenceItemRecord,
  MemoRecord,
  MemoRepository,
} from '@nimphy/persistence';
import { ApiProblemError } from '../api/errors';
import { computeMissingEvidenceFields } from '../cases/shared-validation';

export const DEFAULT_DAILY_AI_INVOCATION_CAP = 20;
export const DEFAULT_MEMO_MAX_OUTPUT_TOKENS = 2000;
export const DEFAULT_MEMO_TIMEOUT_MS = 15_000;
export const DEFAULT_MEMO_CLAIM_LEASE_MS = 60_000;
export const DEFAULT_MEMO_GENERATION_TIMEOUT_MS = 35_000;
export const ADR_017_DISABLED_MODEL_ID = 'disabled-adr-017';

export interface MemoDto {
  readonly id: string;
  readonly runId: string;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly validationStatus: 'passed' | 'failed';
  readonly content: MemoDraftOutput;
  readonly isIllustrative: true;
  readonly disclaimer: string;
  readonly createdAt: string;
}

export interface GenerateMemoUseCaseDeps {
  readonly calcRepo: CalculationRepository;
  readonly caseRepo: CaseRepository;
  readonly memoRepo: MemoRepository;
  readonly llmPort?: LlmPort;
  readonly nodeEnv?: string;
  readonly appEnv?: string;
  readonly allowDevFakeAdapter?: boolean;
  readonly dailyInvocationCap?: number;
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  readonly now?: () => Date;
}

export interface GetMemoUseCaseDeps {
  readonly memoRepo: MemoRepository;
}

export interface GetLatestMemoForRunDeps {
  readonly calcRepo: CalculationRepository;
  readonly memoRepo: MemoRepository;
}

function resolveRuntimeEnvironment(nodeEnv?: string): string | undefined {
  return nodeEnv ?? process.env.NODE_ENV;
}

function resolveDeploymentEnvironment(appEnv?: string): string | undefined {
  return appEnv ?? process.env.APP_ENV ?? process.env.VERCEL_ENV;
}

/**
 * Enforces ADR-017 and environment safety:
 * - Production AI generation remains disabled until a provider is evaluated and explicitly approved.
 * - FakeLlmAdapter is strictly restricted to explicitly allowed development/test environments
 *   with explicit opt-in (`allowDevFakeAdapter: true` or `LLM_PROVIDER=fake`).
 * - Staging, preview, and unknown environments fail closed and never silently receive FakeLlmAdapter.
 */
export function resolveAiPortForGeneration(deps: {
  readonly llmPort?: LlmPort;
  readonly nodeEnv?: string;
  readonly appEnv?: string;
  readonly allowDevFakeAdapter?: boolean;
}): LlmPort {
  const nodeEnv = resolveRuntimeEnvironment(deps.nodeEnv);
  const appEnv = resolveDeploymentEnvironment(deps.appEnv);

  if (nodeEnv === 'production' || appEnv === 'production') {
    throw new ApiProblemError(
      'ERR-AI-001',
      'Production AI generation is disabled pending provider evaluation and approval (ADR-017).',
    );
  }

  if (deps.llmPort) {
    return deps.llmPort;
  }

  const isAllowedNodeEnv = nodeEnv === 'development' || nodeEnv === 'test';
  const isAllowedAppEnv =
    appEnv === undefined || appEnv === '' || appEnv === 'development' || appEnv === 'test';
  const hasExplicitFakeOptIn =
    deps.allowDevFakeAdapter === true ||
    (deps.allowDevFakeAdapter === undefined && process.env.LLM_PROVIDER === 'fake');

  if (!isAllowedNodeEnv || !isAllowedAppEnv || !hasExplicitFakeOptIn) {
    throw new ApiProblemError('ERR-AI-001', 'AI provider is not configured for this environment.');
  }

  return new FakeLlmAdapter({ behavior: { mode: 'deterministic' } });
}

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Invalid persisted ${label}`);
  }
  return value as Record<string, unknown>;
}

function asMoneyInputDto(value: unknown, label: string): MoneyInputDto {
  const rec = asRecord(value, label);
  if (typeof rec.amountMinor !== 'number' || typeof rec.currency !== 'string') {
    throw new Error(`Invalid MoneyDto in ${label}`);
  }
  return {
    amountMinor: rec.amountMinor,
    currency: rec.currency as CurrencyCode,
  };
}

function extractScenarioInput(raw: unknown, scenarioName: ScenarioName): ContextScenarioInput {
  const rec = asRecord(raw, `scenarios.${scenarioName}`);
  if (typeof rec.units !== 'number') {
    throw new Error(`Invalid units in scenarios.${scenarioName}`);
  }
  return {
    scenarioName,
    units: rec.units,
    listPrice: asMoneyInputDto(rec.listPrice, `scenarios.${scenarioName}.listPrice`),
    revenue: asMoneyInputDto(rec.revenue, `scenarios.${scenarioName}.revenue`),
    grossRoyalty: asMoneyInputDto(rec.grossRoyalty, `scenarios.${scenarioName}.grossRoyalty`),
    applicableCost: asMoneyInputDto(rec.applicableCost, `scenarios.${scenarioName}.applicableCost`),
    netContribution: asMoneyInputDto(
      rec.netContribution,
      `scenarios.${scenarioName}.netContribution`,
    ),
  };
}

function extractBreakEvenInput(raw: unknown, currency: CurrencyCode): ContextBreakEvenInput {
  const rec = asRecord(raw, 'breakEven');
  const fixedCost = asMoneyInputDto(rec.fixedCost, 'breakEven.fixedCost');

  // STEP-013 nullability: preserve unitContributionMinor: null without fabricating zero.
  let unitContribution: MoneyInputDto | null;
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
      revenue: asMoneyInputDto(rec.revenue, 'breakEven.revenue'),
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

function extractSensitivityDrivers(raw: unknown): readonly ContextSensitivityDriverInput[] {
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
      baselineNetContribution: asMoneyInputDto(
        rec.baselineNetContribution,
        `sensitivity.rankedDrivers[${idx}].baselineNetContribution`,
      ),
      lowerNetContribution: asMoneyInputDto(
        rec.lowerNetContribution,
        `sensitivity.rankedDrivers[${idx}].lowerNetContribution`,
      ),
      upperNetContribution: asMoneyInputDto(
        rec.upperNetContribution,
        `sensitivity.rankedDrivers[${idx}].upperNetContribution`,
      ),
      deltaLower: asMoneyInputDto(rec.deltaLower, `sensitivity.rankedDrivers[${idx}].deltaLower`),
      deltaUpper: asMoneyInputDto(rec.deltaUpper, `sensitivity.rankedDrivers[${idx}].deltaUpper`),
      impactScore: asMoneyInputDto(
        rec.impactScore,
        `sensitivity.rankedDrivers[${idx}].impactScore`,
      ),
    };
  });
}

function extractProvenanceMap(inputs: Record<string, unknown>): Record<string, Provenance> {
  const map: Record<string, Provenance> = {};
  const listPrice = inputs.listPrice as { provenance?: unknown } | undefined;
  if (listPrice && isProvenance(listPrice.provenance)) {
    map.listPrice = listPrice.provenance;
  }
  const unitProdCost = inputs.unitProductionCost as { provenance?: unknown } | undefined;
  if (unitProdCost && isProvenance(unitProdCost.provenance)) {
    map.unitProductionCost = unitProdCost.provenance;
  }
  const platformCostOverride = inputs.platformCostOverride as { provenance?: unknown } | undefined;
  if (platformCostOverride && isProvenance(platformCostOverride.provenance)) {
    map.platformCostOverride = platformCostOverride.provenance;
  }
  if (Array.isArray(inputs.additionalUnitCosts)) {
    inputs.additionalUnitCosts.forEach((entry, idx) => {
      const item = entry as { provenance?: unknown } | undefined;
      if (item && isProvenance(item.provenance)) {
        map[`additionalUnitCosts[${idx}]`] = item.provenance;
      }
    });
  }
  if (Array.isArray(inputs.fixedCosts)) {
    inputs.fixedCosts.forEach((entry, idx) => {
      const item = entry as { provenance?: unknown } | undefined;
      if (item && isProvenance(item.provenance)) {
        map[`fixedCosts[${idx}]`] = item.provenance;
      }
    });
  }
  if (Object.keys(map).length === 0) {
    map.listPrice = 'user_input';
  }
  return map;
}

function mapEvidenceItemsForContext(
  items: readonly EvidenceItemRecord[],
): readonly ContextEvidenceItemInput[] {
  return items
    .filter(
      (item): item is EvidenceItemRecord & { readonly fieldPath: string } =>
        typeof item.fieldPath === 'string' && item.fieldPath.trim().length > 0,
    )
    .map((item) => ({
      kind: item.kind,
      fieldPath: item.fieldPath,
      provenance: item.provenance,
      summary: item.summary,
    }));
}

function buildMemoContextInput(
  runWithPack: CalculationRunWithRulePack,
  revisionInputs: Record<string, unknown>,
  evidenceItems: readonly EvidenceItemRecord[],
): ModelContextInput {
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
    asOf,
    ruleRef: {
      packKey: ruleRef.packKey,
      version: ruleRef.version,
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
    provenanceMap: extractProvenanceMap(revisionInputs),
    missingEvidence,
    evidenceItems: mapEvidenceItemsForContext(evidenceItems),
  };
}

function toMemoDto(record: MemoRecord): MemoDto {
  return {
    id: record.id,
    runId: record.runId,
    promptVersion: record.promptVersion,
    modelId: record.modelId,
    validationStatus: record.validationStatus,
    content: record.content as unknown as MemoDraftOutput,
    isIllustrative: true,
    disclaimer: SCENARIO_DISCLAIMER_TEXT,
    createdAt: record.createdAt.toISOString(),
  };
}

export interface SynthesizedMemoPayload {
  readonly runId: RunId;
  readonly content: Record<string, unknown>;
  readonly promptVersion: string;
  readonly modelId: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly latencyMs: number;
}

export async function prepareMemoGenerationInput(
  deps: {
    readonly calcRepo: CalculationRepository;
    readonly caseRepo: CaseRepository;
    readonly telemetryMemoRepo: MemoRepository;
    readonly llmPort?: LlmPort;
    readonly nodeEnv?: string;
    readonly appEnv?: string;
    readonly allowDevFakeAdapter?: boolean;
    readonly maxOutputTokens?: number;
    readonly timeoutMs?: number;
  },
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly correlationId: string;
    readonly promptVersion?: string;
  },
) {
  const promptTemplate = input.promptVersion
    ? DEFAULT_PROMPT_REGISTRY.get(MEMO_DRAFT_V1_TEMPLATE.id, input.promptVersion)
    : DEFAULT_PROMPT_REGISTRY.get(MEMO_DRAFT_V1_TEMPLATE.id);

  // 1. ADR-017 & environment safety: fail closed before acquiring locks or idempotency keys
  let llmPort: LlmPort;
  try {
    llmPort = resolveAiPortForGeneration(deps);
  } catch (err) {
    await deps.telemetryMemoRepo.recordAiInvocation({
      userId: input.userId,
      modelId: ADR_017_DISABLED_MODEL_ID,
      promptVersion: promptTemplate.version,
      outcome: 'error',
    });
    throw err;
  }

  // 2. Ownership-isolated calculation run lookup
  const runWithPack = await deps.calcRepo.getRunByIdForUser({
    runId: input.runId,
    userId: input.userId,
  });
  if (!runWithPack) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  // 3. Load revision inputs & evidence items
  const revResult = deps.caseRepo.getRevisionByIdForUser
    ? await deps.caseRepo.getRevisionByIdForUser({
        userId: input.userId,
        revisionId: runWithPack.run.revisionId,
      })
    : null;
  if (!revResult) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation revision not found');
  }

  const contextInput = buildMemoContextInput(
    runWithPack,
    revResult.revision.inputs,
    revResult.evidenceItems,
  );
  const builtContext = buildModelContext(contextInput);
  const maxOutputTokens = deps.maxOutputTokens ?? DEFAULT_MEMO_MAX_OUTPUT_TOKENS;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_MEMO_TIMEOUT_MS;
  const renderedPrompt = promptTemplate.render(builtContext, {
    maxOutputTokens,
    timeoutMs,
    temperature: 0,
    correlationId: input.correlationId,
  });

  return {
    promptTemplate,
    llmPort,
    builtContext,
    renderedPrompt,
  };
}

/**
 * Executes LLM synthesis and grounding validation WITHOUT holding a database transaction open.
 * Records failed, rejected, and provider-budget-blocked telemetry on `telemetryMemoRepo`
 * so `ai_invocations` rows survive even when the caller releases idempotency or aborts.
 */
export async function executeMemoSynthesisWithLlm(
  deps: {
    readonly telemetryMemoRepo: MemoRepository;
    readonly llmPort: LlmPort;
    readonly now?: () => Date;
    readonly generationTimeoutMs?: number;
  },
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly promptTemplate: ReturnType<typeof DEFAULT_PROMPT_REGISTRY.get>;
    readonly builtContext: ReturnType<typeof buildModelContext>;
    readonly renderedPrompt: ReturnType<ReturnType<typeof DEFAULT_PROMPT_REGISTRY.get>['render']>;
  },
): Promise<SynthesizedMemoPayload> {
  const startedAtMs = (deps.now ? deps.now() : new Date()).getTime();
  let lastModelId = FAKE_LLM_DEFAULT_MODEL_ID;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let timedOut = false;
  let settled = false;
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  const markSettledAndClearTimeout = (): void => {
    settled = true;
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
      timeoutHandle = undefined;
    }
  };

  const runSynthesis = async (): Promise<SynthesizedMemoPayload> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (timedOut) {
        throw new ApiProblemError('ERR-AI-001', 'AI provider unavailable');
      }

      const baseReq = input.renderedPrompt.toLlmRequest();
      const attemptReq =
        attempt === 0
          ? baseReq
          : {
              ...baseReq,
              user: `${baseReq.user}\n\nPrevious attempt failed validation. Fix all grounding, coverage, and prohibited-language issues.`,
            };

      let response;
      try {
        response = await deps.llmPort.generateStructured<unknown>(attemptReq);
      } catch (err) {
        if (timedOut) {
          throw new ApiProblemError('ERR-AI-001', 'AI provider unavailable');
        }
        if (err instanceof AiBudgetExceededError) {
          markSettledAndClearTimeout();
          await deps.telemetryMemoRepo.recordAiInvocation({
            userId: input.userId,
            modelId: lastModelId,
            promptVersion: input.promptTemplate.version,
            outcome: 'budget_blocked',
          });
          throw new ApiProblemError('ERR-AI-003', err.message);
        }
        if (err instanceof AiOutputRejectedError) {
          if (attempt === 0) {
            continue;
          }
          markSettledAndClearTimeout();
          await deps.telemetryMemoRepo.recordAiInvocation({
            userId: input.userId,
            modelId: lastModelId,
            promptVersion: input.promptTemplate.version,
            outcome: 'rejected',
          });
          throw new ApiProblemError('ERR-AI-002', 'AI output rejected by schema validation');
        }
        markSettledAndClearTimeout();
        await deps.telemetryMemoRepo.recordAiInvocation({
          userId: input.userId,
          modelId: lastModelId,
          promptVersion: input.promptTemplate.version,
          outcome: 'error',
        });
        throw new ApiProblemError('ERR-AI-001', 'AI provider unavailable');
      }

      if (timedOut) {
        throw new ApiProblemError('ERR-AI-001', 'AI provider unavailable');
      }

      lastModelId = response.modelId;
      totalInputTokens += response.usage.inputTokens;
      totalOutputTokens += response.usage.outputTokens;

      const validation = validateMemoDraftResult({
        rawOutput: response.output,
        context: input.builtContext.context,
        tokenRegistry: input.builtContext.tokenRegistry,
        promptId: input.promptTemplate.id,
        promptVersion: input.promptTemplate.version,
      });

      if (validation.ok) {
        markSettledAndClearTimeout();
        const finishedAtMs = (deps.now ? deps.now() : new Date()).getTime();
        return {
          runId: input.runId,
          content: validation.value.draft as unknown as Record<string, unknown>,
          promptVersion: input.promptTemplate.version,
          modelId: response.modelId,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          latencyMs: Math.max(0, finishedAtMs - startedAtMs),
        };
      }

      if (attempt === 1) {
        markSettledAndClearTimeout();
        await deps.telemetryMemoRepo.recordAiInvocation({
          userId: input.userId,
          modelId: response.modelId,
          promptVersion: input.promptTemplate.version,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          costMicros: 0,
          latencyMs: Math.max(0, (deps.now ? deps.now() : new Date()).getTime() - startedAtMs),
          outcome: 'rejected',
        });
        throw new ApiProblemError('ERR-AI-002', 'AI output rejected by grounding validator');
      }
    }

    markSettledAndClearTimeout();
    throw new ApiProblemError('ERR-AI-002', 'AI output rejected by grounding validator');
  };

  if (deps.generationTimeoutMs === undefined) {
    return runSynthesis();
  }

  // Note: LlmPort does not accept an AbortSignal, so Promise.race bounds handler wait time
  // rather than cancelling an in-flight provider HTTP/SDK call. Any late settlement after
  // `timedOut = true` is fenced off from retries, memo persistence, idempotency changes,
  // and additional ai_invocations telemetry.
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      if (settled) {
        return;
      }
      timedOut = true;
      settled = true;
      reject(new ApiProblemError('ERR-AI-001', 'AI provider timed out'));
    }, deps.generationTimeoutMs);
  });

  try {
    return await Promise.race([runSynthesis(), timeoutPromise]);
  } catch (err) {
    if (timedOut) {
      await deps.telemetryMemoRepo.recordAiInvocation({
        userId: input.userId,
        modelId: lastModelId,
        promptVersion: input.promptTemplate.version,
        outcome: 'error',
      });
      throw new ApiProblemError('ERR-AI-001', 'AI provider unavailable');
    }
    throw err;
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function persistSynthesizedMemo(
  txMemoRepo: MemoRepository,
  input: {
    readonly userId: UserId;
    readonly synthesized: SynthesizedMemoPayload;
  },
): Promise<MemoDto> {
  const savedMemo = await txMemoRepo.insertMemo({
    runId: input.synthesized.runId,
    content: input.synthesized.content,
    promptVersion: input.synthesized.promptVersion,
    modelId: input.synthesized.modelId,
    validationStatus: 'passed',
  });

  await txMemoRepo.recordAiInvocation({
    memoId: savedMemo.id,
    userId: input.userId,
    modelId: input.synthesized.modelId,
    promptVersion: input.synthesized.promptVersion,
    inputTokens: input.synthesized.inputTokens,
    outputTokens: input.synthesized.outputTokens,
    costMicros: 0,
    latencyMs: input.synthesized.latencyMs,
    outcome: 'ok',
  });

  return toMemoDto(savedMemo);
}

export async function generateMemoUseCase(
  deps: GenerateMemoUseCaseDeps,
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
    readonly correlationId: string;
    readonly promptVersion?: string;
  },
): Promise<MemoDto> {
  const prepared = await prepareMemoGenerationInput(
    {
      calcRepo: deps.calcRepo,
      caseRepo: deps.caseRepo,
      telemetryMemoRepo: deps.memoRepo,
      llmPort: deps.llmPort,
      nodeEnv: deps.nodeEnv,
      appEnv: deps.appEnv,
      allowDevFakeAdapter: deps.allowDevFakeAdapter,
      maxOutputTokens: deps.maxOutputTokens,
      timeoutMs: deps.timeoutMs,
    },
    input,
  );

  const now = deps.now ? deps.now() : new Date();
  const dailyCap = deps.dailyInvocationCap ?? DEFAULT_DAILY_AI_INVOCATION_CAP;
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const recentCount = await deps.memoRepo.countUserAiInvocationsSince({
    userId: input.userId,
    since,
  });
  if (recentCount >= dailyCap) {
    await deps.memoRepo.recordAiInvocation({
      userId: input.userId,
      modelId: FAKE_LLM_DEFAULT_MODEL_ID,
      promptVersion: prepared.promptTemplate.version,
      outcome: 'budget_blocked',
    });
    throw new ApiProblemError('ERR-AI-003', 'Daily AI memo generation limit reached');
  }

  const synthesized = await executeMemoSynthesisWithLlm(
    {
      telemetryMemoRepo: deps.memoRepo,
      llmPort: prepared.llmPort,
      now: deps.now,
    },
    {
      userId: input.userId,
      runId: input.runId,
      promptTemplate: prepared.promptTemplate,
      builtContext: prepared.builtContext,
      renderedPrompt: prepared.renderedPrompt,
    },
  );

  return persistSynthesizedMemo(deps.memoRepo, {
    userId: input.userId,
    synthesized,
  });
}

/**
 * EP-012: Fail-closed paid-content boundary until server-side entitlement verification
 * (ADR-018 / OQ-007) is implemented. Preserves 404 ERR-RES-001 for non-owners/missing memos
 * and returns 402 ERR-PAY-001 for authenticated owners.
 */
export async function getMemoUseCase(
  deps: GetMemoUseCaseDeps,
  input: {
    readonly userId: UserId;
    readonly memoId: MemoId;
  },
): Promise<MemoDto> {
  const found = await deps.memoRepo.getMemoByIdForUser({
    memoId: input.memoId,
    userId: input.userId,
  });
  if (!found) {
    throw new ApiProblemError('ERR-RES-001', 'Memo not found');
  }
  throw new ApiProblemError(
    'ERR-PAY-001',
    'Entitlement verification is required to access memo content',
  );
}

/**
 * GET /api/v1/runs/{runId}/memos: Fail-closed paid-content boundary until server-side
 * entitlement verification (ADR-018 / OQ-007) is implemented. Preserves 404 ERR-RES-001
 * for non-owners/missing runs and returns 402 ERR-PAY-001 for authenticated owners.
 */
export async function getLatestMemoForRunUseCase(
  deps: GetLatestMemoForRunDeps,
  input: {
    readonly userId: UserId;
    readonly runId: RunId;
  },
): Promise<MemoDto | null> {
  const runWithPack = await deps.calcRepo.getRunByIdForUser({
    runId: input.runId,
    userId: input.userId,
  });
  if (!runWithPack) {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }

  throw new ApiProblemError(
    'ERR-PAY-001',
    'Entitlement verification is required to access memo content',
  );
}
