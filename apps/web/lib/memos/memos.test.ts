import { describe, expect, it } from 'vitest';
import { AiBudgetExceededError, FakeLlmAdapter, type LlmStructuredRequest } from '@nimphy/ai';
import {
  parseCaseId,
  parseMemoId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  parseUserId,
  type MemoId,
  type RunId,
  type UserId,
} from '@nimphy/domain';
import {
  IdempotencyClaimLostError,
  type AiInvocationRecord,
  type CalculationRepository,
  type CalculationRunWithRulePack,
  type CaseRepository,
  type GetRevisionResult,
  type IdempotencyClaimResult,
  type IdempotencyRepository,
  type MemoRecord,
  type MemoRepository,
  type RecordAiInvocationInput,
} from '@nimphy/persistence';
import type { AuthenticatedUser } from '../auth/identity';
import {
  handleGenerateMemo,
  handleGetLatestMemoForRun,
  handleGetMemo,
  type MemoRouteDeps,
} from './handlers';

const OWNER_ID = parseUserId('01937280-0000-7000-8000-000000000001');
const OTHER_USER_ID = parseUserId('01937280-0000-7000-8000-000000000002');
const CASE_ID = parseCaseId('01937281-0000-7000-8000-000000000001');
const REVISION_ID = parseRevisionId('01937290-0000-7000-8000-000000000001');
const RULE_PACK_ID = parseRulePackId('550e8400-e29b-41d4-a716-446655440001');
const RUN_ID = parseRunId('019372a0-0000-7000-8000-000000000001');
const MEMO_ID = parseMemoId('019372b0-0000-7000-8000-000000000001');

function makeUser(id: UserId): AuthenticatedUser {
  return {
    id,
    idpSubject: `clerk|${id}`,
    email: 'author@example.com',
  };
}

function makeRunWithPack(options?: {
  readonly unitContributionNull?: boolean;
}): CalculationRunWithRulePack {
  const unitContributionMinor = options?.unitContributionNull ? null : 334;
  return {
    run: {
      id: RUN_ID,
      revisionId: REVISION_ID,
      rulePackId: RULE_PACK_ID,
      engineVersion: '0.1.0',
      requestParamsHash: `sha256:${'a'.repeat(64)}`,
      scenarioParams: { asOf: '2026-12-10' },
      results: {
        scenarios: {
          low: {
            scenarioName: 'low',
            units: 100,
            listPrice: { amountMinor: 299, currency: 'USD' },
            revenue: { amountMinor: 29900, currency: 'USD' },
            grossRoyalty: { amountMinor: 20900, currency: 'USD' },
            applicableCost: { amountMinor: 1700, currency: 'USD' },
            netContribution: { amountMinor: 19200, currency: 'USD' },
          },
          base: {
            scenarioName: 'base',
            units: 400,
            listPrice: { amountMinor: 499, currency: 'USD' },
            revenue: { amountMinor: 199600, currency: 'USD' },
            grossRoyalty: { amountMinor: 139600, currency: 'USD' },
            applicableCost: { amountMinor: 6000, currency: 'USD' },
            netContribution: { amountMinor: 133600, currency: 'USD' },
          },
          high: {
            scenarioName: 'high',
            units: 1200,
            listPrice: { amountMinor: 999, currency: 'USD' },
            revenue: { amountMinor: 1198800, currency: 'USD' },
            grossRoyalty: { amountMinor: 838800, currency: 'USD' },
            applicableCost: { amountMinor: 14400, currency: 'USD' },
            netContribution: { amountMinor: 824400, currency: 'USD' },
          },
          ordering: {
            areInputsMonotonicallyOrdered: true,
            areTotalsMonotonicallyOrdered: true,
            netContributionOrderingSatisfied: true,
            revenueOrderingSatisfied: true,
          },
        },
        breakEven: options?.unitContributionNull
          ? {
              reachable: false,
              unreachableReason: 'ZERO_CONTRIBUTION',
              fixedCost: { amountMinor: 90000, currency: 'USD' },
              unitContributionMinor: null,
            }
          : {
              reachable: true,
              units: 270,
              revenue: { amountMinor: 134730, currency: 'USD' },
              fixedCost: { amountMinor: 90000, currency: 'USD' },
              unitContributionMinor,
            },
        sensitivity: {
          rankingMetric: 'total_net_contribution',
          rankedDrivers: [
            {
              rank: 1,
              driver: 'listPriceMinor',
              perturbation: 100,
              baselineNetContribution: { amountMinor: 133600, currency: 'USD' },
              lowerNetContribution: { amountMinor: 98600, currency: 'USD' },
              upperNetContribution: { amountMinor: 168600, currency: 'USD' },
              deltaLower: { amountMinor: -35000, currency: 'USD' },
              deltaUpper: { amountMinor: 35000, currency: 'USD' },
              impactScore: { amountMinor: 35000, currency: 'USD' },
            },
          ],
        },
      },
      trace: {},
      resultsHash: `sha256:${'b'.repeat(64)}`,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    },
    ruleRef: {
      id: RULE_PACK_ID,
      packKey: 'TEST_EBOOK_STANDARD',
      version: '1.0.0',
      contentHash: `sha256:${'c'.repeat(64)}`,
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      currency: 'USD',
    },
  };
}

function createMemoryHarness(options?: {
  readonly activeUserId?: UserId;
  readonly unitContributionNull?: boolean;
  readonly initialInvocationCount?: number;
}) {
  const activeUserId = options?.activeUserId ?? OWNER_ID;
  const memos = new Map<MemoId, MemoRecord>();
  const invocations: AiInvocationRecord[] = [];
  const idemStore = new Map<
    string,
    {
      requestHash: string;
      status: number | null;
      body: unknown;
      claimGeneration: number;
      leaseExpiresAtMs: number | null;
    }
  >();
  let invocationCounter = 0;

  const calcRepo = {
    getRunByIdForUser: async ({ runId, userId }: { runId: RunId; userId: UserId }) => {
      if (runId !== RUN_ID || userId !== OWNER_ID) {
        return null;
      }
      return makeRunWithPack({ unitContributionNull: options?.unitContributionNull });
    },
  } as unknown as CalculationRepository;

  const caseRepo = {
    getRevisionByIdForUser: async ({
      userId,
      revisionId,
    }: {
      userId: UserId;
      revisionId: string;
    }) => {
      if (userId !== OWNER_ID || revisionId !== REVISION_ID) {
        return null;
      }
      const res: GetRevisionResult = {
        revision: {
          id: REVISION_ID,
          caseId: CASE_ID,
          revisionNo: 1,
          inputsSchemaVersion: 1,
          inputs: {
            listPrice: {
              value: { amountMinor: 499, currency: 'USD' },
              provenance: 'user_input',
            },
            unitProductionCost: {
              value: { amountMinor: 150, currency: 'USD' },
              provenance: 'estimate',
            },
            fixedCosts: [],
          },
          inputsHash: `sha256:${'d'.repeat(64)}`,
          createdAt: new Date('2026-12-10T09:00:00.000Z'),
        },
        evidenceItems: [],
      };
      return res;
    },
  } as unknown as CaseRepository;

  const memoRepo: MemoRepository = {
    insertMemo: async (input) => {
      const record: MemoRecord = {
        id: MEMO_ID,
        runId: input.runId,
        content: input.content,
        promptVersion: input.promptVersion,
        modelId: input.modelId,
        validationStatus: input.validationStatus,
        createdAt: new Date('2026-12-10T10:05:00.000Z'),
      };
      memos.set(record.id, record);
      return record;
    },
    getMemoByIdForUser: async ({ memoId, userId }) => {
      if (userId !== OWNER_ID) {
        return null;
      }
      const memo = memos.get(memoId);
      if (!memo) {
        return null;
      }
      return { memo, caseId: CASE_ID, revisionId: REVISION_ID };
    },
    getLatestMemoForRunForUser: async ({ runId, userId }) => {
      if (userId !== OWNER_ID || runId !== RUN_ID) {
        return null;
      }
      return memos.get(MEMO_ID) ?? null;
    },
    recordAiInvocation: async (input: RecordAiInvocationInput) => {
      invocationCounter += 1;
      const rec: AiInvocationRecord = {
        id: `inv-${invocationCounter}`,
        memoId: input.memoId ?? null,
        userId: input.userId ?? null,
        modelId: input.modelId,
        promptVersion: input.promptVersion,
        inputTokens: input.inputTokens ?? null,
        outputTokens: input.outputTokens ?? null,
        costMicros: input.costMicros ?? null,
        latencyMs: input.latencyMs ?? null,
        outcome: input.outcome,
        createdAt: new Date('2026-12-10T10:05:00.000Z'),
      };
      invocations.push(rec);
      return rec;
    },
    countUserAiInvocationsSince: async () => {
      return (options?.initialInvocationCount ?? 0) + invocations.length;
    },
  };

  const idempotencyRepo = {
    claim: async (input: {
      key: string;
      endpoint: string;
      requestHash: string;
      leaseDurationMs?: number;
    }): Promise<IdempotencyClaimResult> => {
      const cacheKey = `${input.endpoint}:${input.key}`;
      const existing = idemStore.get(cacheKey);
      const nowMs = Date.now();
      const leaseExpiresAtMs =
        input.leaseDurationMs !== undefined ? nowMs + input.leaseDurationMs : null;
      if (!existing) {
        idemStore.set(cacheKey, {
          requestHash: input.requestHash,
          status: null,
          body: null,
          claimGeneration: 1,
          leaseExpiresAtMs,
        });
        return input.leaseDurationMs !== undefined
          ? { status: 'claimed', claimGeneration: 1 }
          : { status: 'claimed' };
      }
      if (existing.requestHash !== input.requestHash) {
        return { status: 'conflict', reason: 'payload_mismatch' };
      }
      if (existing.status !== null) {
        return { status: 'replay', responseStatus: existing.status, responseBody: existing.body };
      }
      if (
        input.leaseDurationMs !== undefined &&
        existing.leaseExpiresAtMs !== null &&
        existing.leaseExpiresAtMs <= nowMs
      ) {
        existing.claimGeneration += 1;
        existing.leaseExpiresAtMs = leaseExpiresAtMs;
        return { status: 'claimed', claimGeneration: existing.claimGeneration };
      }
      return { status: 'conflict', reason: 'in_progress' };
    },
    complete: async (input: {
      key: string;
      endpoint: string;
      responseStatus: number;
      responseBody: unknown;
      claimGeneration?: number;
    }) => {
      const cacheKey = `${input.endpoint}:${input.key}`;
      const existing = idemStore.get(cacheKey);
      if (input.claimGeneration !== undefined) {
        const nowMs = Date.now();
        if (
          !existing ||
          existing.status !== null ||
          existing.claimGeneration !== input.claimGeneration ||
          (existing.leaseExpiresAtMs !== null && existing.leaseExpiresAtMs <= nowMs)
        ) {
          throw new IdempotencyClaimLostError();
        }
      }
      if (existing) {
        existing.status = input.responseStatus;
        existing.body = input.responseBody;
      }
    },
    release: async (input: { key: string; endpoint: string; claimGeneration?: number }) => {
      const cacheKey = `${input.endpoint}:${input.key}`;
      const existing = idemStore.get(cacheKey);
      if (!existing || existing.status !== null) {
        return;
      }
      if (
        input.claimGeneration !== undefined &&
        existing.claimGeneration !== input.claimGeneration
      ) {
        return;
      }
      idemStore.delete(cacheKey);
    },
  } as unknown as IdempotencyRepository;

  const baseDeps: MemoRouteDeps = {
    requireUser: async () => ({
      ok: true,
      user: makeUser(activeUserId),
      correlationId: '019372c0-0000-7000-8000-000000000001',
    }),
    getCalcRepo: () => calcRepo,
    getCaseRepo: () => caseRepo,
    getMemoRepo: () => memoRepo,
    getIdempotencyRepo: () => idempotencyRepo,
    runInIdempotentTransaction: async (fn) => fn(memoRepo, idempotencyRepo),
    nodeEnv: 'test',
    allowDevFakeAdapter: true,
  };

  return { baseDeps, memos, invocations, idemStore };
}

describe('STEP-021 — EP-011 & EP-012 Memo API Handlers', () => {
  it('generates and persists a grounded memo via FakeLlmAdapter in test/dev and replays idempotently', async () => {
    const { baseDeps, invocations } = createMemoryHarness();

    const makeReq = () =>
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-memo-001',
        },
        body: JSON.stringify({}),
      });

    const res1 = await handleGenerateMemo(makeReq(), { runId: RUN_ID }, baseDeps);
    expect(res1.status).toBe(201);
    const body1 = (await res1.json()) as { id: string; validationStatus: string; modelId: string };
    expect(body1.id).toBe(MEMO_ID);
    expect(body1.validationStatus).toBe('passed');
    expect(body1.modelId).toBe('fake-deterministic-v1');
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('ok');

    // Idempotent replay does not invoke LLM again
    const res2 = await handleGenerateMemo(makeReq(), { runId: RUN_ID }, baseDeps);
    expect(res2.status).toBe(201);
    expect(invocations).toHaveLength(1);
  });

  it('preserves unitContributionMinor: null without fabricating zero during memo context building', async () => {
    const { baseDeps, invocations } = createMemoryHarness({ unitContributionNull: true });
    const fake = new FakeLlmAdapter({ behavior: { mode: 'deterministic' } });
    let capturedUserPrompt = '';
    const spyLlm = {
      generateStructured: async <T>(req: LlmStructuredRequest<T>) => {
        capturedUserPrompt = req.user;
        return fake.generateStructured<T>(req);
      },
    };

    const req = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'idem-memo-null-uc',
      },
      body: JSON.stringify({}),
    });

    const res = await handleGenerateMemo(req, { runId: RUN_ID }, { ...baseDeps, llmPort: spyLlm });
    expect(res.status).toBe(201);
    expect(invocations[0]?.outcome).toBe('ok');
    expect(capturedUserPrompt).not.toContain('breakEven.unitContribution');
  });

  it('enforces ADR-017: disables production AI generation fail-closed with 503 ERR-AI-001', async () => {
    const { baseDeps, invocations } = createMemoryHarness();

    const req = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'idem-memo-prod',
      },
      body: JSON.stringify({}),
    });

    const res = await handleGenerateMemo(
      req,
      { runId: RUN_ID },
      { ...baseDeps, nodeEnv: 'production' },
    );
    expect(res.status).toBe(503);
    const problem = (await res.json()) as { code: string };
    expect(problem.code).toBe('ERR-AI-001');
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');
    expect(invocations[0]?.modelId).toBe('disabled-adr-017');
  });

  it('enforces daily budget cap with 429 ERR-AI-003 and records budget_blocked', async () => {
    const { baseDeps, invocations } = createMemoryHarness({ initialInvocationCount: 20 });

    const req = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'idem-memo-budget',
      },
      body: JSON.stringify({}),
    });

    const res = await handleGenerateMemo(req, { runId: RUN_ID }, baseDeps);
    expect(res.status).toBe(429);
    const problem = (await res.json()) as { code: string };
    expect(problem.code).toBe('ERR-AI-003');
    expect(invocations[0]?.outcome).toBe('budget_blocked');
  });

  it('retries once on validator rejection and fails closed with 502 ERR-AI-002', async () => {
    const { baseDeps, invocations } = createMemoryHarness();
    const badAdapter = new FakeLlmAdapter({
      behavior: {
        mode: 'fixed_response',
        response: {
          summary: 'This title is guaranteed to profit $999999.',
          sections: [
            {
              heading: 'executive_summary',
              paragraphs: [{ text: 'Guaranteed outcome.', numberRefs: [] }],
            },
          ],
          uncertainties: ['Some uncertainty'],
          missingEvidenceNotes: ['listPrice'],
          questionsToInvestigate: ['Verify printing quotes'],
          disclaimerAcknowledged: true,
        },
      },
    });

    const req = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'idem-memo-reject',
      },
      body: JSON.stringify({}),
    });

    const res = await handleGenerateMemo(
      req,
      { runId: RUN_ID },
      { ...baseDeps, llmPort: badAdapter },
    );
    expect(res.status).toBe(502);
    const problem = (await res.json()) as { code: string };
    expect(problem.code).toBe('ERR-AI-002');
    expect(badAdapter.getRecordedCalls()).toHaveLength(2);
    expect(invocations[0]?.outcome).toBe('rejected');
  });

  it('requires Idempotency-Key on EP-011 and fails closed with 402 ERR-PAY-001 on memo retrieval paths', async () => {
    const ownerHarness = createMemoryHarness({ activeUserId: OWNER_ID });

    const missingKeyReq = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    const missingKeyRes = await handleGenerateMemo(
      missingKeyReq,
      { runId: RUN_ID },
      ownerHarness.baseDeps,
    );
    expect(missingKeyRes.status).toBe(400);

    // Generate as owner
    const createReq = new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'idem-memo-owner',
      },
      body: JSON.stringify({}),
    });
    await handleGenerateMemo(createReq, { runId: RUN_ID }, ownerHarness.baseDeps);

    // Owner fails closed on EP-012 (402 ERR-PAY-001) until server-side entitlement verification exists
    const getOwnerRes = await handleGetMemo(
      new Request(`http://localhost/api/v1/memos/${MEMO_ID}`),
      { memoId: MEMO_ID },
      ownerHarness.baseDeps,
    );
    expect(getOwnerRes.status).toBe(402);
    const getOwnerBody = (await getOwnerRes.json()) as { code: string; content?: unknown };
    expect(getOwnerBody.code).toBe('ERR-PAY-001');
    expect(getOwnerBody.content).toBeUndefined();

    // Owner fails closed on GET /api/v1/runs/[runId]/memos (402 ERR-PAY-001)
    const getLatestOwnerRes = await handleGetLatestMemoForRun(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`),
      { runId: RUN_ID },
      ownerHarness.baseDeps,
    );
    expect(getLatestOwnerRes.status).toBe(402);
    const getLatestOwnerBody = (await getLatestOwnerRes.json()) as {
      code: string;
      memo?: unknown;
    };
    expect(getLatestOwnerBody.code).toBe('ERR-PAY-001');
    expect(getLatestOwnerBody.memo).toBeUndefined();

    // Non-owner gets 404 ERR-RES-001 on both retrieval paths
    const otherUserDeps: MemoRouteDeps = {
      ...ownerHarness.baseDeps,
      requireUser: async () => ({
        ok: true,
        user: makeUser(OTHER_USER_ID),
        correlationId: '019372c0-0000-7000-8000-000000000002',
      }),
    };
    const otherMemoRes = await handleGetMemo(
      new Request(`http://localhost/api/v1/memos/${MEMO_ID}`),
      { memoId: MEMO_ID },
      otherUserDeps,
    );
    expect(otherMemoRes.status).toBe(404);

    const otherLatestRes = await handleGetLatestMemoForRun(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`),
      { runId: RUN_ID },
      otherUserDeps,
    );
    expect(otherLatestRes.status).toBe(404);
  });

  it('enforces environment safety: FakeLlmAdapter requires explicit opt-in and dev/test env', async () => {
    const makeReq = (key: string) =>
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify({}),
      });

    // Staging must never receive FakeLlmAdapter even if allowDevFakeAdapter is true
    const stagingHarness = createMemoryHarness();
    const stagingRes = await handleGenerateMemo(
      makeReq('idem-env-staging'),
      { runId: RUN_ID },
      { ...stagingHarness.baseDeps, nodeEnv: 'staging', allowDevFakeAdapter: true },
    );
    expect(stagingRes.status).toBe(503);
    expect(stagingHarness.invocations[0]?.outcome).toBe('error');

    // Preview appEnv must never receive FakeLlmAdapter even if nodeEnv is development
    const previewHarness = createMemoryHarness();
    const previewRes = await handleGenerateMemo(
      makeReq('idem-env-preview'),
      { runId: RUN_ID },
      {
        ...previewHarness.baseDeps,
        nodeEnv: 'development',
        appEnv: 'preview',
        allowDevFakeAdapter: true,
      },
    );
    expect(previewRes.status).toBe(503);
    expect(previewHarness.invocations[0]?.outcome).toBe('error');

    // Development without explicit opt-in must fail closed when LLM_PROVIDER is not 'fake'
    const prevLlmProvider = process.env.LLM_PROVIDER;
    delete process.env.LLM_PROVIDER;
    try {
      const noOptInHarness = createMemoryHarness();
      const noOptInRes = await handleGenerateMemo(
        makeReq('idem-env-no-optin'),
        { runId: RUN_ID },
        {
          ...noOptInHarness.baseDeps,
          nodeEnv: 'development',
          allowDevFakeAdapter: undefined,
        },
      );
      expect(noOptInRes.status).toBe(503);
      expect(noOptInHarness.invocations[0]?.outcome).toBe('error');
    } finally {
      if (prevLlmProvider !== undefined) {
        process.env.LLM_PROVIDER = prevLlmProvider;
      }
    }
  });

  it('does not hold a transaction open during LLM call, persists failure telemetry, and handles concurrent duplicates', async () => {
    const { baseDeps, invocations } = createMemoryHarness();
    let inTransaction = false;
    let observedInTxDuringLlm: boolean | null = null;
    let releaseLlm!: () => void;
    const llmGate = new Promise<void>((resolve) => {
      releaseLlm = resolve;
    });

    const fake = new FakeLlmAdapter({ behavior: { mode: 'deterministic' } });
    const gatedLlm = {
      generateStructured: async <T>(req: LlmStructuredRequest<T>) => {
        observedInTxDuringLlm = inTransaction;
        await llmGate;
        return fake.generateStructured<T>(req);
      },
    };

    const txTrackedDeps: MemoRouteDeps = {
      ...baseDeps,
      llmPort: gatedLlm,
      runInIdempotentTransaction: async (fn) => {
        inTransaction = true;
        try {
          return await baseDeps.runInIdempotentTransaction!(fn);
        } finally {
          inTransaction = false;
        }
      },
    };

    const makeReq = (key: string, body: Record<string, unknown> = {}) =>
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify(body),
      });

    // Start first request (pauses at LLM gate)
    const p1 = handleGenerateMemo(makeReq('idem-concurrent-1'), { runId: RUN_ID }, txTrackedDeps);
    // Allow Phase 1 tx to complete
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(observedInTxDuringLlm).toBe(false);

    // Concurrent duplicate with same key gets 409 ERR-IDEM-001 (in_progress)
    const resDup = await handleGenerateMemo(
      makeReq('idem-concurrent-1'),
      { runId: RUN_ID },
      txTrackedDeps,
    );
    expect(resDup.status).toBe(409);

    // Release LLM gate -> first request completes with 201
    releaseLlm();
    const res1 = await p1;
    expect(res1.status).toBe(201);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('ok');

    // Subsequent duplicate with same key replays 201
    const resReplay = await handleGenerateMemo(
      makeReq('idem-concurrent-1'),
      { runId: RUN_ID },
      txTrackedDeps,
    );
    expect(resReplay.status).toBe(201);
    expect(invocations).toHaveLength(1);

    // Same key with different payload gets 409 ERR-IDEM-001 (payload_mismatch)
    const resMismatch = await handleGenerateMemo(
      makeReq('idem-concurrent-1', { promptVersion: '1.0.0' }),
      { runId: RUN_ID },
      txTrackedDeps,
    );
    expect(resMismatch.status).toBe(409);

    // Failed LLM call releases idempotency key and preserves error telemetry
    const failingLlm = {
      generateStructured: async () => {
        throw new Error('Provider timeout');
      },
    };
    const failRes = await handleGenerateMemo(
      makeReq('idem-fail-1'),
      { runId: RUN_ID },
      { ...txTrackedDeps, llmPort: failingLlm },
    );
    expect(failRes.status).toBe(503);
    expect(invocations).toHaveLength(2);
    expect(invocations[1]?.outcome).toBe('error');

    // Same key can be retried after failure because it was released
    const retryAfterFailRes = await handleGenerateMemo(
      makeReq('idem-fail-1'),
      { runId: RUN_ID },
      { ...txTrackedDeps, llmPort: fake },
    );
    expect(retryAfterFailRes.status).toBe(201);
  });

  it('enforces a generation timeout shorter than the lease and releases the claim cleanly', async () => {
    const { baseDeps, invocations } = createMemoryHarness();
    const hangingLlm = {
      generateStructured: async () =>
        new Promise<never>(() => {
          // Never resolves
        }),
    };

    const res = await handleGenerateMemo(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-timeout-1',
        },
        body: JSON.stringify({}),
      }),
      { runId: RUN_ID },
      {
        ...baseDeps,
        llmPort: hangingLlm,
        claimLeaseMs: 500,
        generationTimeoutMs: 25,
      },
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('ERR-AI-001');
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');

    // Claim was released so a retry with a healthy adapter succeeds
    const retryRes = await handleGenerateMemo(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-timeout-1',
        },
        body: JSON.stringify({}),
      }),
      { runId: RUN_ID },
      baseDeps,
    );
    expect(retryRes.status).toBe(201);
  });

  it('fences stale Phase 3 completion and release when claim is superseded', async () => {
    const { baseDeps } = createMemoryHarness();
    let releaseSlowLlm!: () => void;
    const slowLlm = {
      generateStructured: async <T>(req: LlmStructuredRequest<T>) => {
        await new Promise<void>((resolve) => {
          releaseSlowLlm = resolve;
        });
        return new FakeLlmAdapter({ behavior: { mode: 'deterministic' } }).generateStructured(req);
      },
    };

    const makeReq = (key: string) =>
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify({}),
      });

    // Stale request starts with a very short lease (30ms) and pauses during LLM
    const stalePromise = handleGenerateMemo(
      makeReq('idem-fenced-1'),
      { runId: RUN_ID },
      {
        ...baseDeps,
        llmPort: slowLlm,
        claimLeaseMs: 30,
        generationTimeoutMs: 5000,
      },
    );

    // Wait for lease to expire, then reclaim with a fresh request that pauses too
    await new Promise((resolve) => setTimeout(resolve, 50));

    let releaseNewerLlm!: () => void;
    const newerLlm = {
      generateStructured: async <T>(req: LlmStructuredRequest<T>) => {
        await new Promise<void>((resolve) => {
          releaseNewerLlm = resolve;
        });
        return new FakeLlmAdapter({ behavior: { mode: 'deterministic' } }).generateStructured(req);
      },
    };

    const newerPromise = handleGenerateMemo(
      makeReq('idem-fenced-1'),
      { runId: RUN_ID },
      {
        ...baseDeps,
        llmPort: newerLlm,
        claimLeaseMs: 5000,
        generationTimeoutMs: 4000,
      },
    );

    await new Promise((resolve) => setTimeout(resolve, 10));
    // Now release stale LLM: stale request either timed out (503) or hit fencing (409),
    // and in NEITHER case may it release newerPromise's claim!
    releaseSlowLlm();
    const staleRes = await stalePromise;
    expect([409, 503]).toContain(staleRes.status);

    // Newer request still owns its claim and completes cleanly with 201
    releaseNewerLlm();
    const newerRes = await newerPromise;
    expect(newerRes.status).toBe(201);
  });

  it('prevents late provider resolution after timeout from persisting memos, mutating idempotency, or writing duplicate telemetry', async () => {
    const { baseDeps, memos, invocations, idemStore } = createMemoryHarness();
    let resolveDelayed!: (value: unknown) => void;
    let capturedRequest!: LlmStructuredRequest<unknown>;

    const delayedLlm = {
      generateStructured: async <T>(req: LlmStructuredRequest<T>) => {
        capturedRequest = req as LlmStructuredRequest<unknown>;
        return new Promise<never>((resolve) => {
          resolveDelayed = resolve as (value: unknown) => void;
        });
      },
    };

    const res = await handleGenerateMemo(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-late-resolve-1',
        },
        body: JSON.stringify({}),
      }),
      { runId: RUN_ID },
      {
        ...baseDeps,
        llmPort: delayedLlm,
        claimLeaseMs: 500,
        generationTimeoutMs: 25,
      },
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('ERR-AI-001');
    expect(memos.size).toBe(0);
    expect(idemStore.size).toBe(0);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');

    // Now resolve the original in-flight provider promise with a valid response
    const validResponse = await new FakeLlmAdapter({
      behavior: { mode: 'deterministic' },
    }).generateStructured(capturedRequest);
    resolveDelayed(validResponse);

    // Flush microtask and macrotask queues to allow any late continuations to run
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(memos.size).toBe(0);
    expect(idemStore.size).toBe(0);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');
  });

  it('prevents late provider rejection after timeout from mutating idempotency or writing contradictory telemetry', async () => {
    const { baseDeps, memos, invocations, idemStore } = createMemoryHarness();
    let rejectDelayed!: (reason?: unknown) => void;

    const delayedLlm = {
      generateStructured: async () =>
        new Promise<never>((_resolve, reject) => {
          rejectDelayed = reject;
        }),
    };

    const res = await handleGenerateMemo(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-late-reject-1',
        },
        body: JSON.stringify({}),
      }),
      { runId: RUN_ID },
      {
        ...baseDeps,
        llmPort: delayedLlm,
        claimLeaseMs: 500,
        generationTimeoutMs: 25,
      },
    );

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe('ERR-AI-001');
    expect(memos.size).toBe(0);
    expect(idemStore.size).toBe(0);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');

    // Now reject the original in-flight provider promise with a different error class
    rejectDelayed(new AiBudgetExceededError('Late provider budget rejection'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(memos.size).toBe(0);
    expect(idemStore.size).toBe(0);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('error');
  });

  it('prevents duplicate telemetry when an async telemetry write outlives generationTimeoutMs', async () => {
    const { baseDeps, memos, invocations, idemStore } = createMemoryHarness();
    const baseMemoRepo = baseDeps.getMemoRepo!();
    const slowTelemetryRepo: MemoRepository = {
      ...baseMemoRepo,
      recordAiInvocation: async (input) => {
        await new Promise((resolve) => setTimeout(resolve, 40));
        return baseMemoRepo.recordAiInvocation(input);
      },
    };

    const res = await handleGenerateMemo(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/memos`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': 'idem-slow-telemetry-1',
        },
        body: JSON.stringify({}),
      }),
      { runId: RUN_ID },
      {
        ...baseDeps,
        getMemoRepo: () => slowTelemetryRepo,
        runInIdempotentTransaction: async (fn) =>
          fn(slowTelemetryRepo, baseDeps.getIdempotencyRepo!()),
        llmPort: new FakeLlmAdapter({ behavior: { mode: 'fail_budget' } }),
        claimLeaseMs: 500,
        generationTimeoutMs: 15,
      },
    );

    expect(res.status).toBe(429);
    expect(memos.size).toBe(0);
    expect(idemStore.size).toBe(0);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]?.outcome).toBe('budget_blocked');
  });
});
