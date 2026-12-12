import {
  SCENARIO_DISCLAIMER_TEXT,
  parseCaseId,
  parseDossierId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  parseUserId,
} from '@nimphy/domain';
import type {
  CalculationRepository,
  CalculationRunWithRulePack,
  CaseRepository,
  CreateOrReuseDossierSnapshotInput,
  DossierRecord,
  DossierRepository,
} from '@nimphy/persistence';
import { describe, expect, it, vi } from 'vitest';
import { ApiProblemError } from '../api/errors';
import { handleGetDossierPreview } from './handlers';
import { getDossierFreePreviewUseCase } from './use-cases';

const OWNER_ID = parseUserId('11111111-1111-4111-8111-111111111111');
const OTHER_USER_ID = parseUserId('22222222-2222-4222-8222-222222222222');
const CASE_ID = parseCaseId('33333333-3333-4333-8333-333333333333');
const REV_ID = parseRevisionId('44444444-4444-4444-8444-444444444444');
const RUN_ID = parseRunId('55555555-5555-4555-8555-555555555555');
const RULE_PACK_ID = parseRulePackId('66666666-6666-4666-8666-666666666666');

function makeRunWithPack(overrides?: {
  readonly unreachable?: boolean;
}): CalculationRunWithRulePack {
  const breakEven = overrides?.unreachable
    ? {
        reachable: false,
        unreachableReason: 'NEGATIVE_CONTRIBUTION',
        fixedCost: { amountMinor: 90000, currency: 'USD' },
        unitContributionMinor: null,
      }
    : {
        reachable: true,
        units: 270,
        revenue: { amountMinor: 134730, currency: 'USD' },
        fixedCost: { amountMinor: 90000, currency: 'USD' },
        unitContributionMinor: 334,
      };

  return {
    run: {
      id: RUN_ID,
      revisionId: REV_ID,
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
        breakEven,
        sensitivity: {
          rankingMetric: 'total_net_contribution',
          rankedDrivers: [
            {
              rank: 1,
              driver: 'listPriceMinor',
              perturbation: 100,
              baselineNetContribution: { amountMinor: 133600, currency: 'USD' },
              lowerNetContribution: { amountMinor: 93600, currency: 'USD' },
              upperNetContribution: { amountMinor: 173600, currency: 'USD' },
              deltaLower: { amountMinor: -40000, currency: 'USD' },
              deltaUpper: { amountMinor: 40000, currency: 'USD' },
              impactScore: { amountMinor: 40000, currency: 'USD' },
            },
          ],
        },
      },
      trace: { secretTraceKey: 'SECRET_TRACE_SENTINEL' },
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

function makeFakeRepos(options?: {
  readonly runWithPack?: CalculationRunWithRulePack | null;
  readonly caseDeleted?: boolean;
}) {
  const storedDossiers: DossierRecord[] = [];
  const runWithPack = options?.runWithPack === undefined ? makeRunWithPack() : options.runWithPack;
  const caseDeleted = options?.caseDeleted ?? false;

  const calcRepo = {
    getRunByIdForUser: vi.fn(async ({ runId, userId }) => {
      if (!runWithPack || runId !== RUN_ID || userId !== OWNER_ID || caseDeleted) {
        return null;
      }
      return runWithPack;
    }),
  } as unknown as CalculationRepository;

  const caseRepo = {
    getRevisionByIdForUser: vi.fn(async ({ revisionId, userId }) => {
      if (revisionId !== REV_ID || userId !== OWNER_ID || caseDeleted) {
        return null;
      }
      return {
        revision: {
          id: REV_ID,
          caseId: CASE_ID,
          revisionNo: 1,
          inputs: {
            listPrice: { value: { amountMinor: 499, currency: 'USD' }, provenance: 'user_input' },
            unitProductionCost: {
              value: { amountMinor: 150, currency: 'USD' },
              provenance: 'estimate',
            },
            fixedCosts: [],
          },
          inputsSchemaVersion: 1,
          inputsHash: `sha256:${'d'.repeat(64)}`,
          createdAt: new Date('2026-12-10T09:00:00.000Z'),
        },
        evidenceItems: [
          {
            id: '77777777-7777-4777-8777-777777777777',
            revisionId: REV_ID,
            fieldPath: 'unitProductionCost',
            provenance: 'estimate',
            kind: 'note',
            summary: 'SECRET_EVIDENCE_SUMMARY_DO_NOT_LEAK',
            sourceRef: 'https://secret.example/source',
            capturedAt: '2026-12-10',
            createdAt: new Date('2026-12-10T09:05:00.000Z'),
          },
        ],
      };
    }),
    getCaseWithLatestRevision: vi.fn(async ({ caseId, userId }) => {
      if (caseId !== CASE_ID || userId !== OWNER_ID || caseDeleted) {
        return null;
      }
      return {
        businessCase: {
          id: CASE_ID,
          userId: OWNER_ID,
          title: 'Dossier Preview Test Book',
          status: 'active',
          createdAt: new Date('2026-12-10T08:00:00.000Z'),
          updatedAt: new Date('2026-12-10T08:00:00.000Z'),
        },
        latestRevision: null,
      };
    }),
  } as unknown as CaseRepository;

  const dossierRepo = {
    createOrReuseDossierSnapshotForUser: vi.fn(async (input: CreateOrReuseDossierSnapshotInput) => {
      if (input.runId !== RUN_ID || input.userId !== OWNER_ID || caseDeleted) {
        return null;
      }
      const latest = storedDossiers[storedDossiers.length - 1];
      if (
        latest &&
        latest.contentHash === input.contentHash &&
        latest.memoId === (input.memoId ?? null) &&
        latest.storageKey === (input.storageKey ?? null)
      ) {
        return { dossier: latest, created: false };
      }
      const nextVersion = latest ? latest.version + 1 : 1;
      const created: DossierRecord = {
        id: parseDossierId(`88888888-8888-4888-8888-00000000000${nextVersion}`),
        runId: input.runId,
        memoId: input.memoId ?? null,
        version: nextVersion,
        format: input.format,
        contentHash: input.contentHash,
        storageKey: input.storageKey ?? null,
        createdAt: new Date('2026-12-10T11:00:00.000Z'),
      };
      storedDossiers.push(created);
      return { dossier: created, created: true };
    }),
  } as unknown as DossierRepository;

  return { calcRepo, caseRepo, dossierRepo, storedDossiers };
}

describe('EP-013 Dossier Free Preview API & Use-Case (STEP-022B)', () => {
  it('returns 401 ERR-AUTH-001 for unauthenticated requests', async () => {
    const req = new Request(`http://localhost/api/v1/runs/${RUN_ID}/dossier/preview`);
    const res = await handleGetDossierPreview(
      req,
      { runId: RUN_ID },
      {
        requireUser: async () => {
          throw new ApiProblemError('ERR-AUTH-001', 'Authentication required');
        },
      },
    );
    expect(res.status).toBe(401);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('ERR-AUTH-001');
  });

  it('returns 404 ERR-RES-001 for non-owned, missing, or pending_deletion runs', async () => {
    const { calcRepo, caseRepo, dossierRepo } = makeFakeRepos();

    // Non-owner
    const nonOwnerRes = await handleGetDossierPreview(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/dossier/preview`),
      { runId: RUN_ID },
      {
        requireUser: async () => ({
          ok: true as const,
          correlationId: 'corr-test-1',
          user: {
            id: OTHER_USER_ID,
            idpSubject: 'clerk|other',
            email: null,
            status: 'active' as const,
          },
        }),
        getCalcRepo: () => calcRepo,
        getCaseRepo: () => caseRepo,
        getDossierRepo: () => dossierRepo,
      },
    );
    expect(nonOwnerRes.status).toBe(404);
    expect(((await nonOwnerRes.json()) as { code: string }).code).toBe('ERR-RES-001');

    // Pending deletion
    const deletedRepos = makeFakeRepos({ caseDeleted: true });
    const deletedRes = await handleGetDossierPreview(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/dossier/preview`),
      { runId: RUN_ID },
      {
        requireUser: async () => ({
          ok: true as const,
          correlationId: 'corr-test-2',
          user: { id: OWNER_ID, idpSubject: 'clerk|owner', email: null, status: 'active' as const },
        }),
        getCalcRepo: () => deletedRepos.calcRepo,
        getCaseRepo: () => deletedRepos.caseRepo,
        getDossierRepo: () => deletedRepos.dossierRepo,
      },
    );
    expect(deletedRes.status).toBe(404);
    expect(((await deletedRes.json()) as { code: string }).code).toBe('ERR-RES-001');
  });

  it('returns 200 with free-preview DTO, reuses snapshot on repeat GET, and excludes all paid content', async () => {
    const { calcRepo, caseRepo, dossierRepo, storedDossiers } = makeFakeRepos();
    const deps = {
      requireUser: async () => ({
        ok: true as const,
        correlationId: 'corr-test-3',
        user: { id: OWNER_ID, idpSubject: 'clerk|owner', email: null, status: 'active' as const },
      }),
      getCalcRepo: () => calcRepo,
      getCaseRepo: () => caseRepo,
      getDossierRepo: () => dossierRepo,
    };

    const res1 = await handleGetDossierPreview(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/dossier/preview`),
      { runId: RUN_ID },
      deps,
    );
    expect(res1.status).toBe(200);
    expect(res1.headers.get('x-correlation-id')).toBeTruthy();
    const body1 = await res1.json();

    const res2 = await handleGetDossierPreview(
      new Request(`http://localhost/api/v1/runs/${RUN_ID}/dossier/preview`),
      { runId: RUN_ID },
      deps,
    );
    expect(res2.status).toBe(200);
    const body2 = await res2.json();

    // Snapshot reuse: no duplicate version created
    expect(storedDossiers).toHaveLength(1);
    expect(body1.snapshot.dossierId).toBe(body2.snapshot.dossierId);
    expect(body1.snapshot.version).toBe(1);
    expect(body1.snapshot.format).toBe('markdown');
    expect(body1.snapshot.storageKey).toBeNull();
    expect(body1.snapshot.memoId).toBeNull();
    expect(body1.snapshot.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);

    // Free preview assertions
    expect(body1.preview.executiveSummary.source).toBe('deterministic_non_ai');
    expect(body1.preview.disclaimers.isIllustrative).toBe(true);
    expect(body1.preview.disclaimers.scenarioDisclaimer).toContain(SCENARIO_DISCLAIMER_TEXT);
    expect(body1.preview.headlineMetrics.baseUnits).toBe(400);
    expect(body1.preview.missingEvidenceWarnings.fields).toEqual(['listPrice']);

    // Paid content exclusion assertions
    const serialized = JSON.stringify(body1);
    expect(serialized).not.toContain('SECRET_EVIDENCE_SUMMARY_DO_NOT_LEAK');
    expect(serialized).not.toContain('https://secret.example/source');
    expect(serialized).not.toContain('SECRET_TRACE_SENTINEL');
    expect(body1.markdown).toBeUndefined();
    expect(body1.preview.scenarios).toBeUndefined();
    expect(body1.preview.sensitivity).toBeUndefined();
    expect(body1.preview.trace).toBeUndefined();
    expect(body1.preview.evidenceItems).toBeUndefined();
    expect(body1.preview.memo).toBeUndefined();
  });

  it('preserves unitContribution: null and renders Unavailable in preview when break-even is unreachable', async () => {
    const { calcRepo, caseRepo, dossierRepo } = makeFakeRepos({
      runWithPack: makeRunWithPack({ unreachable: true }),
    });
    const result = await getDossierFreePreviewUseCase(
      { calcRepo, caseRepo, dossierRepo },
      { userId: OWNER_ID, runId: RUN_ID },
    );
    expect(result.preview.breakEven.reachable).toBe(false);
    expect(result.preview.breakEven.unitContribution).toBeNull();
    expect(result.preview.breakEven.unitContributionDisplay).toBe('Unavailable');
  });
});
