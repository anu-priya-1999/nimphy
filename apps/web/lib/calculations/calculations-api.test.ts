import { CALC_ENGINE_MODULE_VERSION } from '@nimphy/calc-engine';
import {
  SCENARIO_DISCLAIMER_TEXT,
  hashCanonicalJson,
  parseCaseId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  parseUserId,
  type CaseId,
  type RevisionId,
  type RulePackId,
  type RunId,
  type UserId,
} from '@nimphy/domain';
import type {
  CalculationRepository,
  CalculationRunRecord,
  CalculationRunWithRulePack,
  CaseRepository,
  CaseRevisionRecord,
  RulePackRecord,
  RulePackRepository,
} from '@nimphy/persistence';
import {
  TEST_EBOOK_STANDARD_1_0_0,
  computeRulePackContentHash,
  parseRulePack,
} from '@nimphy/rules';
import { describe, expect, it, vi } from 'vitest';
import { requireApiUser } from '../auth/guards';
import { UnauthenticatedError } from '../auth/identity';
import {
  createCsrfToken,
  CSRF_COOKIE_NAME_DEV,
  CSRF_HEADER_NAME,
  type CsrfConfig,
} from '../security/csrf';
import {
  handleGetCalculationRun,
  handleGetRulePack,
  handleRunCalculation,
  type CalculationRouteDeps,
} from './handlers';
import { resolveCalculationCostInputs, runCalculationUseCase } from './use-cases';
import * as sharedValidation from '../cases/shared-validation';
import { validateSaveRevisionBodyResult } from '../cases/shared-validation';
import { normalizeCanonicalDecimalString, validateRunCalculationBody } from './validation';

const USER_ID: UserId = parseUserId('00000000-0000-4000-8000-000000000001');
const OTHER_USER_ID: UserId = parseUserId('00000000-0000-4000-8000-000000000099');
const CASE_ID: CaseId = parseCaseId('00000000-0000-4000-8000-000000000010');
const REVISION_ID: RevisionId = parseRevisionId('00000000-0000-4000-8000-000000000020');
const PACK_ID: RulePackId = parseRulePackId(TEST_EBOOK_STANDARD_1_0_0.id);

function makePackRecord(overrides: Partial<RulePackRecord> = {}): RulePackRecord {
  return {
    id: PACK_ID,
    packKey: TEST_EBOOK_STANDARD_1_0_0.packKey,
    version: TEST_EBOOK_STANDARD_1_0_0.version,
    marketplace: TEST_EBOOK_STANDARD_1_0_0.marketplace,
    format: TEST_EBOOK_STANDARD_1_0_0.format,
    currency: TEST_EBOOK_STANDARD_1_0_0.currency,
    effectiveFrom: TEST_EBOOK_STANDARD_1_0_0.effectiveFrom,
    effectiveTo: TEST_EBOOK_STANDARD_1_0_0.effectiveTo,
    content: TEST_EBOOK_STANDARD_1_0_0.content as unknown as Record<string, unknown>,
    contentHash: TEST_EBOOK_STANDARD_1_0_0.contentHash,
    sourceRef: TEST_EBOOK_STANDARD_1_0_0.sourceRef,
    sourceRetrievedAt: TEST_EBOOK_STANDARD_1_0_0.sourceRetrievedAt,
    status: 'published',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeRevisionRecord(overrides: Partial<CaseRevisionRecord> = {}): CaseRevisionRecord {
  const inputs: Record<string, unknown> = {
    marketplace: 'TEST_MARKETPLACE',
    format: 'ebook',
    fileSizeMb: '2',
    listPrice: {
      value: { amountMinor: 499, currency: 'USD' },
      provenance: 'user_input',
    },
    fixedCosts: [
      {
        label: 'Editing',
        value: { amountMinor: 90000, currency: 'USD' },
        provenance: 'user_input',
      },
    ],
    scenarios: {
      low: { units: 100, listPriceMinor: 299, costVariancePercent: '0' },
      base: { units: 500, listPriceMinor: 499, costVariancePercent: '0' },
      high: { units: 1200, listPriceMinor: 999, costVariancePercent: '0' },
    },
  };

  return {
    id: REVISION_ID,
    caseId: CASE_ID,
    revisionNo: 1,
    inputsSchemaVersion: 1,
    inputsHash: hashCanonicalJson(inputs),
    inputs,
    createdAt: new Date('2026-06-15T23:30:00.000Z'),
    ...overrides,
  };
}

function createFakeDeps(options?: {
  ownerUserId?: UserId;
  activeUserId?: UserId;
  revision?: CaseRevisionRecord | null;
  pack?: RulePackRecord | null;
  packs?: RulePackRecord[];
}) {
  const ownerUserId = options?.ownerUserId ?? USER_ID;
  let activeUserId = options?.activeUserId ?? ownerUserId;
  const revision = options?.revision === undefined ? makeRevisionRecord() : options.revision;
  const pack = options?.pack === undefined ? makePackRecord() : options.pack;
  const packs = options?.packs ?? (pack ? [pack] : []);

  const runs = new Map<string, CalculationRunWithRulePack>();
  const pinned = new Map<string, RulePackId>();
  let runSeq = 0;

  const caseRepo: CaseRepository = {
    createCase: vi.fn(),
    listCases: vi.fn(),
    getCaseWithLatestRevision: vi.fn(),
    updateCase: vi.fn(),
    requestCaseDeletion: vi.fn(),
    saveRevision: vi.fn(),
    getRevision: vi.fn(async (input) =>
      revision && input.userId === ownerUserId && input.caseId === revision.caseId
        ? { revision, evidenceItems: [] }
        : null,
    ),
    getRevisionByIdForUser: vi.fn(async (input) =>
      revision && input.userId === ownerUserId && input.revisionId === revision.id
        ? { revision, evidenceItems: [] }
        : null,
    ),
    attachEvidence: vi.fn(),
  };

  const rulePackRepo: RulePackRepository = {
    findRulePacksByCriteria: vi.fn(async (criteria) =>
      packs.filter(
        (p) =>
          p.marketplace === criteria.marketplace &&
          p.format === criteria.format &&
          p.currency === criteria.currency &&
          p.status === (criteria.status ?? 'published') &&
          p.effectiveFrom <= criteria.asOf &&
          (p.effectiveTo === null || p.effectiveTo >= criteria.asOf),
      ),
    ),
    getRulePackById: vi.fn(async (packId, opts) => {
      const found = packs.find((p) => p.id === packId) ?? null;
      if (!found) return null;
      if (opts?.allowedStatuses && !opts.allowedStatuses.includes(found.status)) {
        return null;
      }
      return found;
    }),
    publishRulePack: vi.fn(),
    findRulePacksV2ByCriteria: vi.fn(async () => []),
    publishRulePackV2: vi.fn(),
  };

  const calcRepo: CalculationRepository = {
    findRunByRequestIdentity: vi.fn(async (input) => {
      const key = `${input.revisionId}:${input.engineVersion}:${input.requestParamsHash}`;
      return runs.get(key) ?? null;
    }),
    getPinnedRulePackId: vi.fn(async (revId) => pinned.get(revId) ?? null),
    pinRulePackSelection: vi.fn(async (input) => {
      const existing = pinned.get(input.revisionId);
      if (existing) return existing;
      pinned.set(input.revisionId, input.rulePackId);
      return input.rulePackId;
    }),
    insertCalculationRunIfAbsent: vi.fn(async (input) => {
      const key = `${input.revisionId}:${input.engineVersion}:${input.requestParamsHash}`;
      if (runs.has(key)) {
        return { inserted: false as const };
      }
      runSeq += 1;
      const runId: RunId = parseRunId(
        `00000000-0000-4000-8000-${String(runSeq).padStart(12, '0')}`,
      );
      const run: CalculationRunRecord = {
        id: runId,
        revisionId: input.revisionId,
        rulePackId: input.rulePackId,
        engineVersion: input.engineVersion,
        requestParamsHash: input.requestParamsHash,
        scenarioParams: input.scenarioParams,
        results: input.results,
        trace: input.trace,
        resultsHash: input.resultsHash,
        createdAt: new Date('2026-11-28T12:00:00.000Z'),
      };
      const targetPack = packs.find((p) => p.id === input.rulePackId)!;
      runs.set(key, {
        run,
        ruleRef: {
          id: targetPack.id,
          packKey: targetPack.packKey,
          version: targetPack.version,
          contentHash: targetPack.contentHash,
          marketplace: targetPack.marketplace,
          format: targetPack.format,
          currency: targetPack.currency,
        },
      });
      return { inserted: true as const, run };
    }),
    getRunByIdForUser: vi.fn(async ({ userId, runId }) => {
      if (userId !== ownerUserId) {
        return null;
      }
      for (const entry of runs.values()) {
        if (entry.run.id === runId) {
          return entry;
        }
      }
      return null;
    }),
  };

  const deps: CalculationRouteDeps = {
    requireUser: async () => ({
      ok: true,
      user: {
        id: activeUserId,
        idpSubject: `user_${activeUserId}`,
        email: 'author@example.com',
        status: 'active',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      correlationId: 'corr-step-013',
    }),
    getCaseRepo: () => caseRepo,
    getRulePackRepo: () => rulePackRepo,
    getCalcRepo: () => calcRepo,
    runInTransaction: async (fn) => fn(calcRepo),
  };

  return {
    deps,
    runs,
    pinned,
    caseRepo,
    rulePackRepo,
    calcRepo,
    setActiveUserId: (nextUserId: UserId) => {
      activeUserId = nextUserId;
    },
  };
}

describe('STEP-013 Calculation Validation & API (EP-009, EP-010, EP-014)', () => {
  it('normalizes canonical decimal strings and orders drivers deterministically', () => {
    expect(normalizeCanonicalDecimalString('010.500')).toBe('10.5');
    expect(normalizeCanonicalDecimalString('010.00')).toBe('10');
    expect(normalizeCanonicalDecimalString('00.050')).toBe('0.05');

    const a = validateRunCalculationBody({
      sensitivityDrivers: [
        { driver: 'units', perturbation: 100 },
        { driver: 'costVariancePercent', perturbation: '010.50' },
        { driver: 'listPriceMinor', perturbation: 50 },
      ],
    });
    const b = validateRunCalculationBody({
      sensitivityDrivers: [
        { driver: 'listPriceMinor', perturbation: 50 },
        { driver: 'costVariancePercent', perturbation: '10.5' },
        { driver: 'units', perturbation: 100 },
      ],
    });

    expect(a.requestParamsHash).toBe(b.requestParamsHash);
    expect(a.normalizedSensitivityDrivers.map((d) => d.driver)).toEqual([
      'costVariancePercent',
      'listPriceMinor',
      'units',
    ]);
  });

  it('rejects unknown fields, duplicate drivers, and invalid perturbations with 422 ERR-VAL-001', async () => {
    const { deps } = createFakeDeps();
    const invalidBodies: unknown[] = [
      {},
      { sensitivityDrivers: [] },
      {
        sensitivityDrivers: [
          { driver: 'units', perturbation: 10 },
          { driver: 'units', perturbation: 20 },
        ],
      },
      {
        sensitivityDrivers: [{ driver: 'units', perturbation: 0 }],
      },
      {
        sensitivityDrivers: [{ driver: 'listPriceMinor', perturbation: 1.5 }],
      },
      {
        sensitivityDrivers: [{ driver: 'costVariancePercent', perturbation: '0.00' }],
      },
      {
        sensitivityDrivers: [{ driver: 'units', perturbation: 10 }],
        asOf: '2026-01-01',
      },
    ];

    for (const body of invalidBodies) {
      const req = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const res = await handleRunCalculation(req, { caseId: CASE_ID, revisionNo: '1' }, deps);
      expect(res.status).toBe(422);
      expect(res.headers.get('x-correlation-id')).toBe('corr-step-013');
      const json = (await res.json()) as { code: string };
      expect(json.code).toBe('ERR-VAL-001');
    }
  });

  it('enforces listPrice equality between inputs.listPrice and scenarios.base.listPriceMinor', async () => {
    const rev = makeRevisionRecord();
    (
      rev.inputs as { scenarios: { base: { listPriceMinor: number } } }
    ).scenarios.base.listPriceMinor = 599;
    const { deps } = createFakeDeps({ revision: rev });

    const req = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
      }),
    });

    const res = await handleRunCalculation(req, { caseId: CASE_ID, revisionNo: '1' }, deps);
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code: string; errors: Array<{ path: string }> };
    expect(json.code).toBe('ERR-VAL-001');
    expect(json.errors[0]?.path).toBe('inputs.scenarios.base.listPriceMinor');
  });

  it('executes EP-009 deterministically, replays idempotently, and serves EP-010 with/without trace', async () => {
    const { deps } = createFakeDeps();

    const body = {
      sensitivityDrivers: [
        { driver: 'units', perturbation: 100 },
        { driver: 'listPriceMinor', perturbation: 100 },
        { driver: 'costVariancePercent', perturbation: '10' },
      ],
    };

    const req1 = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const res1 = await handleRunCalculation(req1, { caseId: CASE_ID, revisionNo: '1' }, deps);
    expect(res1.status).toBe(200);
    expect(res1.headers.get('x-correlation-id')).toBe('corr-step-013');
    const dto1 = (await res1.json()) as Record<string, unknown>;
    expect(dto1.asOf).toBe('2026-06-15');
    expect(dto1.engineVersion).toBe(CALC_ENGINE_MODULE_VERSION);
    expect(dto1.disclaimer).toBe(SCENARIO_DISCLAIMER_TEXT);
    expect(dto1.isIllustrative).toBe(true);
    expect(dto1.trace).toBeUndefined();

    // Replay with reordered drivers & unnormalized decimal -> same runId and resultsHash
    const req2 = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sensitivityDrivers: [
          { driver: 'costVariancePercent', perturbation: '010.00' },
          { driver: 'listPriceMinor', perturbation: 100 },
          { driver: 'units', perturbation: 100 },
        ],
      }),
    });
    const res2 = await handleRunCalculation(req2, { caseId: CASE_ID, revisionNo: '1' }, deps);
    expect(res2.status).toBe(200);
    const dto2 = (await res2.json()) as Record<string, unknown>;
    expect(dto2.runId).toBe(dto1.runId);
    expect(dto2.resultsHash).toBe(dto1.resultsHash);

    // EP-010 without trace
    const runId = dto1.runId as string;
    const getRes = await handleGetCalculationRun(
      new Request(`http://localhost/api/v1/runs/${runId}`),
      { runId },
      deps,
    );
    expect(getRes.status).toBe(200);
    const getDto = (await getRes.json()) as Record<string, unknown>;
    expect(getDto.trace).toBeUndefined();
    expect(getDto.resultsHash).toBe(dto1.resultsHash);

    // EP-010 with ?include=trace
    const getTraceRes = await handleGetCalculationRun(
      new Request(`http://localhost/api/v1/runs/${runId}?include=trace`),
      { runId },
      deps,
    );
    expect(getTraceRes.status).toBe(200);
    const getTraceDto = (await getTraceRes.json()) as { trace: Record<string, unknown> };
    expect(getTraceDto.trace).toBeDefined();
    expect(getTraceDto.trace.scenarios).toBeDefined();
    expect(getTraceDto.trace.breakEven).toBeDefined();
    expect(getTraceDto.trace.sensitivity).toBeDefined();

    // EP-010 invalid query param -> 422
    const badQueryRes = await handleGetCalculationRun(
      new Request(`http://localhost/api/v1/runs/${runId}?foo=bar`),
      { runId },
      deps,
    );
    expect(badQueryRes.status).toBe(422);
  });

  it('returns 422 ERR-CALC-001 when no Rule Pack matches and leaves no pinned selection', async () => {
    const { deps, pinned } = createFakeDeps({ packs: [] });
    const req = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sensitivityDrivers: [{ driver: 'units', perturbation: 10 }] }),
    });
    const res = await handleRunCalculation(req, { caseId: CASE_ID, revisionNo: '1' }, deps);
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe('ERR-CALC-001');
    expect(pinned.size).toBe(0);
  });

  it('returns 422 ERR-CALC-002 on out-of-bounds perturbation and leaves no pinned selection', async () => {
    const { deps, pinned } = createFakeDeps();
    // Baseline units = 500; perturbation = 600 causes lower units = -100 (invalid)
    const req = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sensitivityDrivers: [{ driver: 'units', perturbation: 600 }] }),
    });
    const res = await handleRunCalculation(req, { caseId: CASE_ID, revisionNo: '1' }, deps);
    expect(res.status).toBe(422);
    const json = (await res.json()) as { code: string };
    expect(json.code).toBe('ERR-CALC-002');
    expect(pinned.size).toBe(0);
  });

  it('implements EP-014: returns 200 for published/retired packs and 404 for draft/unknown packs', async () => {
    const draftPackId = parseRulePackId('00000000-0000-4000-8000-000000000099');
    const retiredPackId = parseRulePackId('00000000-0000-4000-8000-000000000098');
    const unknownPackId = parseRulePackId('00000000-0000-4000-8000-000000000097');

    const { deps } = createFakeDeps({
      packs: [
        makePackRecord({ status: 'published' }),
        makePackRecord({ id: retiredPackId, version: '0.9.0', status: 'retired' }),
        makePackRecord({ id: draftPackId, version: '2.0.0', status: 'draft' }),
      ],
    });

    const pubRes = await handleGetRulePack(
      new Request(`http://localhost/api/v1/rule-packs/${PACK_ID}`),
      { packId: PACK_ID },
      deps,
    );
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as { status: string; contentHash: string };
    expect(pubJson.status).toBe('published');
    expect(pubJson.contentHash).toBe(TEST_EBOOK_STANDARD_1_0_0.contentHash);

    const retRes = await handleGetRulePack(
      new Request(`http://localhost/api/v1/rule-packs/${retiredPackId}`),
      { packId: retiredPackId },
      deps,
    );
    expect(retRes.status).toBe(200);

    const draftRes = await handleGetRulePack(
      new Request(`http://localhost/api/v1/rule-packs/${draftPackId}`),
      { packId: draftPackId },
      deps,
    );
    expect(draftRes.status).toBe(404);

    const unkRes = await handleGetRulePack(
      new Request(`http://localhost/api/v1/rule-packs/${unknownPackId}`),
      { packId: unknownPackId },
      deps,
    );
    expect(unkRes.status).toBe(404);
  });

  it('reloads winning Rule Pack and recalculates deterministically when two Rule Packs race on the same revision', async () => {
    const winningPackId = parseRulePackId('550e8400-e29b-41d4-a716-446655440002');
    const winningContent = {
      ...TEST_EBOOK_STANDARD_1_0_0.content,
      royalty: {
        tiers: TEST_EBOOK_STANDARD_1_0_0.content.royalty.tiers.map((t) =>
          t.name === 'standard_mid' ? { ...t, royaltyRateDecimal: '0.65' } : t,
        ),
      },
    };
    const winningPackEntity = parseRulePack({
      ...TEST_EBOOK_STANDARD_1_0_0,
      id: winningPackId,
      version: '2.0.0',
      content: winningContent,
      contentHash: computeRulePackContentHash(winningContent),
    });

    const pack1 = makePackRecord();
    const pack2 = makePackRecord({
      id: winningPackId,
      version: '2.0.0',
      content: winningPackEntity.content as unknown as Record<string, unknown>,
      contentHash: winningPackEntity.contentHash,
    });

    const activePacks: RulePackRecord[] = [pack1];
    const auditEvents: Array<{ runId: string; rulePackId: string }> = [];
    const { runs, pinned, caseRepo, rulePackRepo, calcRepo } = createFakeDeps({
      packs: activePacks,
    });

    const originalInsert = calcRepo.insertCalculationRunIfAbsent;
    calcRepo.insertCalculationRunIfAbsent = vi.fn(async (input) => {
      const res = await originalInsert(input);
      if (res.inserted) {
        auditEvents.push({ runId: res.run.id, rulePackId: input.rulePackId });
      }
      return res;
    });

    let resolveReadyToPin!: () => void;
    const readyToPin = new Promise<void>((resolve) => {
      resolveReadyToPin = resolve;
    });
    let releaseLoserTx!: () => void;
    const loserTxGate = new Promise<void>((resolve) => {
      releaseLoserTx = resolve;
    });

    let loserTxCalls = 0;
    const loserPromise = runCalculationUseCase(
      {
        caseRepo,
        rulePackRepo,
        calcRepo,
        runInTransaction: async (fn) => {
          loserTxCalls += 1;
          if (loserTxCalls === 1) {
            resolveReadyToPin();
            await loserTxGate;
          }
          return fn(calcRepo);
        },
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated: validateRunCalculationBody({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
        correlationId: 'corr-race-loser',
      },
    );

    // Wait deterministically until Request A has selected pack1, computed with pack1, and reached transaction boundary
    await readyToPin;

    // Publish pack2 and run Request B to completion, pinning pack2
    activePacks.push(pack2);
    const winnerDto = await runCalculationUseCase(
      {
        caseRepo,
        rulePackRepo,
        calcRepo,
        runInTransaction: async (fn) => fn(calcRepo),
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated: validateRunCalculationBody({
          sensitivityDrivers: [{ driver: 'units', perturbation: 200 }],
        }),
        correlationId: 'corr-race-winner',
      },
    );
    expect(winnerDto.ruleRef.id).toBe(winningPackId);
    expect(pinned.get(REVISION_ID)).toBe(winningPackId);

    // Release Request A so it loses the selection race, reloads pack2 by ID, and recalculates
    releaseLoserTx();
    const loserRetriedDto = await loserPromise;

    expect(loserTxCalls).toBe(2);
    expect(rulePackRepo.getRulePackById).toHaveBeenCalledWith(winningPackId);
    expect(pinned.get(REVISION_ID)).toBe(winningPackId);
    expect(pinned.size).toBe(1);
    expect(loserRetriedDto.ruleRef.id).toBe(winningPackId);
    expect(loserRetriedDto.ruleRef.version).toBe('2.0.0');
    expect(loserRetriedDto.runId).not.toBe(winnerDto.runId);
    expect(auditEvents).toHaveLength(2);

    const persistedRuns = Array.from(runs.values());
    expect(persistedRuns).toHaveLength(2);
    expect(persistedRuns.every((entry) => entry.run.rulePackId === winningPackId)).toBe(true);

    // Verify no stale pack1 calculation result was returned or persisted
    const baseWinnerScenario = winnerDto.scenarios.base as {
      netContribution: { amountMinor: number };
    };
    const baseLoserRetriedScenario = loserRetriedDto.scenarios.base as {
      netContribution: { amountMinor: number };
    };
    expect(baseLoserRetriedScenario.netContribution.amountMinor).toBe(
      baseWinnerScenario.netContribution.amountMinor,
    );
  });

  it('rejects unauthenticated calculation requests with 401 ERR-AUTH-001', async () => {
    const csrfConfig: CsrfConfig = {
      secret: 'test-csrf-secret-value-at-least-32-chars-long',
      allowedOrigin: 'http://localhost:3000',
      isProduction: false,
    };
    const csrfToken = createCsrfToken(csrfConfig.secret);
    const { deps } = createFakeDeps();
    const unauthDeps: CalculationRouteDeps = {
      ...deps,
      requireUser: (request) =>
        requireApiUser(request, {
          getCsrfConfig: () => csrfConfig,
          resolveUser: async () => {
            throw new UnauthenticatedError();
          },
        }),
    };

    const postRes = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: csrfConfig.allowedOrigin,
          [CSRF_HEADER_NAME]: csrfToken,
          cookie: `${CSRF_COOKIE_NAME_DEV}=${encodeURIComponent(csrfToken)}`,
        },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      unauthDeps,
    );
    expect(postRes.status).toBe(401);
    expect((await postRes.json()).code).toBe('ERR-AUTH-001');

    const getRes = await handleGetCalculationRun(
      new Request('http://localhost/api/v1/runs/00000000-0000-4000-8000-000000000001'),
      { runId: '00000000-0000-4000-8000-000000000001' },
      unauthDeps,
    );
    expect(getRes.status).toBe(401);
    expect((await getRes.json()).code).toBe('ERR-AUTH-001');
  });

  it('enforces non-owner isolation on EP-009 and EP-010 with non-disclosing 404 ERR-RES-001', async () => {
    const { deps, calcRepo, setActiveUserId } = createFakeDeps({ ownerUserId: USER_ID });

    // Owner runs a calculation
    const ownerRunRes = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      deps,
    );
    expect(ownerRunRes.status).toBe(200);
    const ownerRunJson = (await ownerRunRes.json()) as { runId: string };

    // Non-owner attempts to run calculation on owner's case/revision -> 404 ERR-RES-001
    setActiveUserId(OTHER_USER_ID);
    const insertCallsBefore = vi.mocked(calcRepo.insertCalculationRunIfAbsent).mock.calls.length;

    const nonOwnerPostRes = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 200 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      deps,
    );
    expect(nonOwnerPostRes.status).toBe(404);
    const nonOwnerPostBody = (await nonOwnerPostRes.json()) as {
      code: string;
      title: string;
      detail?: string;
    };
    expect(nonOwnerPostBody.code).toBe('ERR-RES-001');
    expect(nonOwnerPostBody.title).toBe('Resource not found');
    expect(nonOwnerPostBody.detail).toBeUndefined();
    expect(vi.mocked(calcRepo.insertCalculationRunIfAbsent).mock.calls.length).toBe(
      insertCallsBefore,
    );

    // Non-owner attempts to read owner's calculation run (with and without trace) -> 404 ERR-RES-001
    for (const url of [
      `http://localhost/api/v1/runs/${ownerRunJson.runId}`,
      `http://localhost/api/v1/runs/${ownerRunJson.runId}?include=trace`,
    ]) {
      const nonOwnerGetRes = await handleGetCalculationRun(
        new Request(url),
        { runId: ownerRunJson.runId },
        deps,
      );
      expect(nonOwnerGetRes.status).toBe(404);
      const nonOwnerGetBody = (await nonOwnerGetRes.json()) as {
        code: string;
        title: string;
        detail?: string;
        trace?: unknown;
      };
      expect(nonOwnerGetBody.code).toBe('ERR-RES-001');
      expect(nonOwnerGetBody.title).toBe('Resource not found');
      expect(nonOwnerGetBody.detail).toBeUndefined();
      expect(nonOwnerGetBody.trace).toBeUndefined();
    }
  });
});

describe('Persisted Revision Runtime Validation & v1/v2 Cost Adapter', () => {
  function makeValidV1Revision(
    overrides: Partial<CaseRevisionRecord> = {},
    inputOverrides: Record<string, unknown> = {},
  ): CaseRevisionRecord {
    const inputs: Record<string, unknown> = {
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      fileSizeMb: '2',
      listPrice: {
        value: { amountMinor: 499, currency: 'USD' },
        provenance: 'user_input',
      },
      unitProductionCost: {
        value: { amountMinor: 50, currency: 'USD' },
        provenance: 'estimate',
      },
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'user_input',
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 299, costVariancePercent: '0' },
        base: { units: 500, listPriceMinor: 499, costVariancePercent: '0' },
        high: { units: 1200, listPriceMinor: 999, costVariancePercent: '0' },
      },
      ...inputOverrides,
    };

    return makeRevisionRecord({
      inputsSchemaVersion: 1,
      inputsHash: hashCanonicalJson(inputs),
      inputs,
      ...overrides,
    });
  }

  function makeValidV2Revision(
    overrides: Partial<CaseRevisionRecord> = {},
    inputOverrides: Record<string, unknown> = {},
  ): CaseRevisionRecord {
    const inputs: Record<string, unknown> = {
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      fileSizeMb: '2',
      listPrice: {
        value: { amountMinor: 499, currency: 'USD' },
        provenance: 'user_input',
      },
      platformCostOverride: {
        value: { amountMinor: 40, currency: 'USD' },
        provenance: 'estimate',
      },
      additionalUnitCosts: [
        {
          label: 'Fulfillment',
          value: { amountMinor: 25, currency: 'USD' },
          provenance: 'user_input',
        },
      ],
      fixedCosts: [
        {
          label: 'Editing',
          value: { amountMinor: 90000, currency: 'USD' },
          provenance: 'user_input',
        },
      ],
      scenarios: {
        low: { units: 100, listPriceMinor: 299, costVariancePercent: '0' },
        base: { units: 500, listPriceMinor: 499, costVariancePercent: '0' },
        high: { units: 1200, listPriceMinor: 999, costVariancePercent: '0' },
      },
      ...inputOverrides,
    };

    return makeRevisionRecord({
      inputsSchemaVersion: 2,
      inputsHash: hashCanonicalJson(inputs),
      inputs,
      ...overrides,
    });
  }

  it('adapts validated v1 and v2 inputs strictly by inputsSchemaVersion', () => {
    const v1Rev = makeValidV1Revision();
    const v1Validated = validateSaveRevisionBodyResult({
      inputsSchemaVersion: v1Rev.inputsSchemaVersion,
      inputs: v1Rev.inputs,
    });
    expect(v1Validated.ok).toBe(true);
    if (!v1Validated.ok) return;
    expect(v1Validated.value.inputsSchemaVersion).toBe(1);
    expect(resolveCalculationCostInputs(v1Validated.value)).toEqual({
      platformCostOverrideMinor: 50,
      additionalUnitCosts: [],
    });

    const v2Rev = makeValidV2Revision();
    const v2Validated = validateSaveRevisionBodyResult({
      inputsSchemaVersion: v2Rev.inputsSchemaVersion,
      inputs: v2Rev.inputs,
    });
    expect(v2Validated.ok).toBe(true);
    if (!v2Validated.ok) return;
    expect(v2Validated.value.inputsSchemaVersion).toBe(2);
    expect(resolveCalculationCostInputs(v2Validated.value)).toEqual({
      platformCostOverrideMinor: 40,
      additionalUnitCosts: [{ label: 'Fulfillment', amountMinor: 25 }],
    });
  });

  it('calculates valid persisted v1 and v2 revisions and records expected trace/results', async () => {
    // v1 with legacy unitProductionCost: 50 cents -> maps to platformCostOverrideMinor: 50
    const { deps: v1Deps } = createFakeDeps({ revision: makeValidV1Revision() });
    const v1Res = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      v1Deps,
    );
    expect(v1Res.status).toBe(200);
    const v1Dto = (await v1Res.json()) as {
      runId: string;
      scenarios: { base: { applicableCost: { amountMinor: number } } };
    };
    // 500 units * 50 cents override = 25000 cents
    expect(v1Dto.scenarios.base.applicableCost.amountMinor).toBe(25000);

    // v2 with platformCostOverride: 40 cents + additionalUnitCosts: 25 cents = 65 cents/unit
    const { deps: v2Deps } = createFakeDeps({ revision: makeValidV2Revision() });
    const v2Res = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      v2Deps,
    );
    expect(v2Res.status).toBe(200);
    const v2Dto = (await v2Res.json()) as {
      runId: string;
      scenarios: { base: { applicableCost: { amountMinor: number } } };
    };
    // 500 units * (40 + 25) cents = 32500 cents
    expect(v2Dto.scenarios.base.applicableCost.amountMinor).toBe(32500);

    // Verify trace preserves schema-adapted cost breakdown
    const traceRes = await handleGetCalculationRun(
      new Request(`http://localhost/api/v1/runs/${v2Dto.runId}?include=trace`),
      { runId: v2Dto.runId },
      v2Deps,
    );
    expect(traceRes.status).toBe(200);
    const traceDto = (await traceRes.json()) as {
      trace: {
        scenarios: {
          base: {
            perUnitSummary: {
              effectivePlatformCostSource: string;
              additionalUnitCosts: readonly { label: string; amountMinor: number }[];
            };
          };
        };
      };
    };
    expect(traceDto.trace.scenarios.base.perUnitSummary.effectivePlatformCostSource).toBe(
      'override',
    );
    expect(traceDto.trace.scenarios.base.perUnitSummary.additionalUnitCosts).toEqual([
      { label: 'Fulfillment', amountMinor: 25 },
    ]);
  });

  it('rejects invalid persisted revisions with 500 ERR-SYS-001 before Rule Pack selection or calculation and leaks no DB values', async () => {
    const v1Base = makeValidV1Revision().inputs;
    const v2Base = makeValidV2Revision().inputs;

    const invalidCases: Array<{
      readonly name: string;
      readonly revision: CaseRevisionRecord;
      readonly secretMarker: string;
    }> = [
      {
        name: 'unsupported schema version (3)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 3,
          inputs: {
            ...v2Base,
            marketplace: 'SECRET_MARKETPLACE_V3',
          },
        }),
        secretMarker: 'SECRET_MARKETPLACE_V3',
      },
      {
        name: 'v1 revision containing v2-only fields',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 1,
          inputs: {
            ...v1Base,
            platformCostOverride: {
              value: { amountMinor: 100, currency: 'USD' },
              provenance: 'user_input',
            },
            additionalUnitCosts: [
              {
                label: 'SECRET_V2_COST_IN_V1',
                value: { amountMinor: 25, currency: 'USD' },
                provenance: 'user_input',
              },
            ],
          },
        }),
        secretMarker: 'SECRET_V2_COST_IN_V1',
      },
      {
        name: 'v2 revision containing legacy v1-only unitProductionCost',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: {
            ...v2Base,
            unitProductionCost: {
              value: { amountMinor: 100, currency: 'USD' },
              provenance: 'user_input',
            },
            marketplace: 'SECRET_V1_FIELD_IN_V2',
          },
        }),
        secretMarker: 'SECRET_V1_FIELD_IN_V2',
      },
      {
        name: 'missing mandatory properties (missing scenarios)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: {
            marketplace: 'SECRET_MISSING_SCENARIOS',
            format: 'ebook',
            listPrice: v2Base.listPrice,
            fixedCosts: [],
            additionalUnitCosts: [],
          },
        }),
        secretMarker: 'SECRET_MISSING_SCENARIOS',
      },
      {
        name: 'malformed JSON structure (null inputs)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: null as unknown as Record<string, unknown>,
        }),
        secretMarker: 'inputs',
      },
      {
        name: 'malformed JSON structure (string inputs)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 1,
          inputs: 'SECRET_RAW_STRING_PAYLOAD' as unknown as Record<string, unknown>,
        }),
        secretMarker: 'SECRET_RAW_STRING_PAYLOAD',
      },
      {
        name: 'invalid monetary value (zero listPrice)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: {
            ...v2Base,
            marketplace: 'SECRET_ZERO_PRICE',
            listPrice: {
              value: { amountMinor: 0, currency: 'USD' },
              provenance: 'user_input',
            },
          },
        }),
        secretMarker: 'SECRET_ZERO_PRICE',
      },
      {
        name: 'invalid currency and scenario data',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: {
            ...v2Base,
            marketplace: 'SECRET_BAD_CURRENCY',
            listPrice: {
              value: { amountMinor: 499, currency: 'XYZ' },
              provenance: 'user_input',
            },
            scenarios: {
              low: { units: -5, listPriceMinor: 299 },
              base: { units: 500, listPriceMinor: 499 },
              high: { units: 1200, listPriceMinor: 999 },
            },
          },
        }),
        secretMarker: 'SECRET_BAD_CURRENCY',
      },
    ];

    for (const testCase of invalidCases) {
      const { deps, rulePackRepo, calcRepo, pinned } = createFakeDeps({
        revision: testCase.revision,
      });

      const req = new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      });

      const res = await handleRunCalculation(req, { caseId: CASE_ID, revisionNo: '1' }, deps);
      expect(res.status, testCase.name).toBe(500);
      expect(res.headers.get('x-correlation-id'), testCase.name).toBe('corr-step-013');

      const rawText = await res.text();
      const body = JSON.parse(rawText) as {
        type: string;
        code: string;
        title: string;
        status: number;
        correlationId: string;
        errors?: unknown;
        detail?: unknown;
      };

      expect(body.type, testCase.name).toBe('https://nimphy.example/errors/ERR-SYS-001');
      expect(body.code, testCase.name).toBe('ERR-SYS-001');
      expect(body.title, testCase.name).toBe('Unexpected error');
      expect(body.status, testCase.name).toBe(500);
      expect(body.correlationId, testCase.name).toBe('corr-step-013');
      expect(body.errors, testCase.name).toBeUndefined();
      expect(body.detail, testCase.name).toBeUndefined();

      if (testCase.secretMarker !== 'inputs') {
        expect(rawText, testCase.name).not.toContain(testCase.secretMarker);
      }
      expect(rawText, testCase.name).not.toContain('unitProductionCost');
      expect(rawText, testCase.name).not.toContain('platformCostOverride');

      // Must fail before idempotency check, Rule Pack selection, or calculation persistence
      expect(vi.mocked(calcRepo.findRunByRequestIdentity), testCase.name).not.toHaveBeenCalled();
      expect(vi.mocked(calcRepo.getPinnedRulePackId), testCase.name).not.toHaveBeenCalled();
      expect(vi.mocked(rulePackRepo.findRulePacksByCriteria), testCase.name).not.toHaveBeenCalled();
      expect(vi.mocked(rulePackRepo.getRulePackById), testCase.name).not.toHaveBeenCalled();
      expect(
        vi.mocked(calcRepo.insertCalculationRunIfAbsent),
        testCase.name,
      ).not.toHaveBeenCalled();
      expect(pinned.size, testCase.name).toBe(0);
    }
  });

  it('rejects malformed or unsupported persisted revision inputs in getCalculationRunUseCase with 500 ERR-SYS-001 before evidence computation', async () => {
    const v1Base = makeValidV1Revision().inputs;
    const v2Base = makeValidV2Revision().inputs;

    const { deps, caseRepo } = createFakeDeps({ revision: makeValidV2Revision() });
    const runRes = await handleRunCalculation(
      new Request(`http://localhost/api/v1/cases/${CASE_ID}/revisions/1/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
        }),
      }),
      { caseId: CASE_ID, revisionNo: '1' },
      deps,
    );
    expect(runRes.status).toBe(200);
    const { runId } = (await runRes.json()) as { runId: string };

    const invalidCases: Array<{
      readonly name: string;
      readonly revision: CaseRevisionRecord;
      readonly secretMarker: string;
    }> = [
      {
        name: 'unsupported schema version (3)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 3,
          inputs: {
            ...v2Base,
            marketplace: 'SECRET_GET_RUN_V3',
          },
        }),
        secretMarker: 'SECRET_GET_RUN_V3',
      },
      {
        name: 'v1 revision containing v2-only fields',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 1,
          inputs: {
            ...v1Base,
            additionalUnitCosts: [
              {
                label: 'SECRET_GET_RUN_V2_IN_V1',
                value: { amountMinor: 25, currency: 'USD' },
                provenance: 'user_input',
              },
            ],
          },
        }),
        secretMarker: 'SECRET_GET_RUN_V2_IN_V1',
      },
      {
        name: 'malformed JSON structure (null inputs)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 2,
          inputs: null as unknown as Record<string, unknown>,
        }),
        secretMarker: 'inputs',
      },
      {
        name: 'malformed JSON structure (string inputs)',
        revision: makeRevisionRecord({
          inputsSchemaVersion: 1,
          inputs: 'SECRET_GET_RUN_RAW_STRING' as unknown as Record<string, unknown>,
        }),
        secretMarker: 'SECRET_GET_RUN_RAW_STRING',
      },
    ];

    const computeEvidenceSpy = vi.spyOn(sharedValidation, 'computeMissingEvidenceFields');
    try {
      for (const testCase of invalidCases) {
        computeEvidenceSpy.mockClear();
        vi.mocked(caseRepo.getRevisionByIdForUser!).mockResolvedValueOnce({
          revision: testCase.revision,
          evidenceItems: [],
        });

        const res = await handleGetCalculationRun(
          new Request(`http://localhost/api/v1/runs/${runId}`),
          { runId },
          deps,
        );
        expect(res.status, testCase.name).toBe(500);
        expect(res.headers.get('x-correlation-id'), testCase.name).toBe('corr-step-013');

        const rawText = await res.text();
        const body = JSON.parse(rawText) as {
          type: string;
          code: string;
          title: string;
          status: number;
          correlationId: string;
          errors?: unknown;
          detail?: unknown;
        };

        expect(body.type, testCase.name).toBe('https://nimphy.example/errors/ERR-SYS-001');
        expect(body.code, testCase.name).toBe('ERR-SYS-001');
        expect(body.title, testCase.name).toBe('Unexpected error');
        expect(body.status, testCase.name).toBe(500);
        expect(body.correlationId, testCase.name).toBe('corr-step-013');
        expect(body.errors, testCase.name).toBeUndefined();
        expect(body.detail, testCase.name).toBeUndefined();

        if (testCase.secretMarker !== 'inputs') {
          expect(rawText, testCase.name).not.toContain(testCase.secretMarker);
        }

        expect(computeEvidenceSpy, testCase.name).not.toHaveBeenCalled();
      }
    } finally {
      computeEvidenceSpy.mockRestore();
    }
  });
});

describe('STEP-025 Calculation Idempotency & Quota Ordering', () => {
  function makeSubRepo(calculationCount: number) {
    return {
      listActivePlans: vi.fn(async () => []),
      getPlanByTierAndInterval: vi.fn(async () => null),
      getCurrentSubscriptionForUser: vi.fn(async () => null),
      getActiveEntitlementForUser: vi.fn(async () => null),
      countUserCalculationsInPeriod: vi.fn(async () => calculationCount),
      createPendingSubscription: vi.fn(),
    };
  }

  it('allows new Free calculation when quota policy is pending_policy even if numeric env var is set', async () => {
    const fake = createFakeDeps();
    const subRepo = makeSubRepo(99);
    const validated = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });

    const result = await runCalculationUseCase(
      {
        caseRepo: fake.deps.getCaseRepo!(),
        rulePackRepo: fake.deps.getRulePackRepo!(),
        calcRepo: fake.deps.getCalcRepo!(),
        subscriptionRepo: subRepo,
        env: { NIMPHY_FREE_CALCULATION_LIMIT: '1' },
        runInTransaction: fake.deps.runInTransaction!,
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated,
        correlationId: 'corr-quota-pending',
      },
    );

    expect(result.runId).toBeDefined();
  });

  it('rejects a new calculation with 402 ERR-PAY-001 when an explicitly configured quota is exhausted', async () => {
    const fake = createFakeDeps();
    const subRepo = makeSubRepo(3);
    const validated = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });

    await expect(
      runCalculationUseCase(
        {
          caseRepo: fake.deps.getCaseRepo!(),
          rulePackRepo: fake.deps.getRulePackRepo!(),
          calcRepo: fake.deps.getCalcRepo!(),
          subscriptionRepo: subRepo,
          env: {
            NIMPHY_FREE_QUOTA_POLICY_STATUS: 'configured',
            NIMPHY_FREE_CALCULATION_LIMIT: '3',
          },
          runInTransaction: fake.deps.runInTransaction!,
        },
        {
          userId: USER_ID,
          caseId: CASE_ID,
          revisionNo: 1,
          validated,
          correlationId: 'corr-quota-exhausted',
        },
      ),
    ).rejects.toMatchObject({ code: 'ERR-PAY-001', status: 402 });
  });

  it('returns existing valid idempotent calculation even after quota is exhausted without checking quota', async () => {
    const fake = createFakeDeps();
    const subRepo = makeSubRepo(3);
    const validated = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });

    // First run succeeds while policy is pending
    const first = await runCalculationUseCase(
      {
        caseRepo: fake.deps.getCaseRepo!(),
        rulePackRepo: fake.deps.getRulePackRepo!(),
        calcRepo: fake.deps.getCalcRepo!(),
        subscriptionRepo: subRepo,
        env: {},
        runInTransaction: fake.deps.runInTransaction!,
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated,
        correlationId: 'corr-first',
      },
    );

    // Subsequent replay with identical requestParamsHash succeeds even when quota is configured & exhausted
    const replay = await runCalculationUseCase(
      {
        caseRepo: fake.deps.getCaseRepo!(),
        rulePackRepo: fake.deps.getRulePackRepo!(),
        calcRepo: fake.deps.getCalcRepo!(),
        subscriptionRepo: subRepo,
        env: {
          NIMPHY_FREE_QUOTA_POLICY_STATUS: 'configured',
          NIMPHY_FREE_CALCULATION_LIMIT: '0',
        },
        runInTransaction: fake.deps.runInTransaction!,
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated,
        correlationId: 'corr-replay',
      },
    );

    expect(replay.runId).toBe(first.runId);
    // Replay short-circuited before quota check
    expect(subRepo.getCurrentSubscriptionForUser).toHaveBeenCalledTimes(1);
  });

  it('enforces quota on a different request payload under the same revision', async () => {
    const fake = createFakeDeps();
    const subRepo = makeSubRepo(3);
    const firstPayload = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });
    const differentPayload = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'listPriceMinor', perturbation: 50 }],
    });

    await runCalculationUseCase(
      {
        caseRepo: fake.deps.getCaseRepo!(),
        rulePackRepo: fake.deps.getRulePackRepo!(),
        calcRepo: fake.deps.getCalcRepo!(),
        subscriptionRepo: subRepo,
        env: {},
        runInTransaction: fake.deps.runInTransaction!,
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated: firstPayload,
        correlationId: 'corr-first-payload',
      },
    );

    await expect(
      runCalculationUseCase(
        {
          caseRepo: fake.deps.getCaseRepo!(),
          rulePackRepo: fake.deps.getRulePackRepo!(),
          calcRepo: fake.deps.getCalcRepo!(),
          subscriptionRepo: subRepo,
          env: {
            NIMPHY_FREE_QUOTA_POLICY_STATUS: 'configured',
            NIMPHY_FREE_CALCULATION_LIMIT: '0',
          },
          runInTransaction: fake.deps.runInTransaction!,
        },
        {
          userId: USER_ID,
          caseId: CASE_ID,
          revisionNo: 1,
          validated: differentPayload,
          correlationId: 'corr-diff-payload',
        },
      ),
    ).rejects.toMatchObject({ code: 'ERR-PAY-001', status: 402 });
  });

  it('rejects cross-user replay with 404 ERR-RES-001 before idempotency lookup', async () => {
    const fake = createFakeDeps({ ownerUserId: USER_ID, activeUserId: USER_ID });
    const subRepo = makeSubRepo(0);
    const validated = validateRunCalculationBody({
      sensitivityDrivers: [{ driver: 'units', perturbation: 100 }],
    });

    await runCalculationUseCase(
      {
        caseRepo: fake.deps.getCaseRepo!(),
        rulePackRepo: fake.deps.getRulePackRepo!(),
        calcRepo: fake.deps.getCalcRepo!(),
        subscriptionRepo: subRepo,
        env: {},
        runInTransaction: fake.deps.runInTransaction!,
      },
      {
        userId: USER_ID,
        caseId: CASE_ID,
        revisionNo: 1,
        validated,
        correlationId: 'corr-owner-run',
      },
    );

    await expect(
      runCalculationUseCase(
        {
          caseRepo: fake.deps.getCaseRepo!(),
          rulePackRepo: fake.deps.getRulePackRepo!(),
          calcRepo: fake.deps.getCalcRepo!(),
          subscriptionRepo: subRepo,
          env: {},
          runInTransaction: fake.deps.runInTransaction!,
        },
        {
          userId: OTHER_USER_ID,
          caseId: CASE_ID,
          revisionNo: 1,
          validated,
          correlationId: 'corr-other-user',
        },
      ),
    ).rejects.toMatchObject({ code: 'ERR-RES-001', status: 404 });
  });
});
