import {
  parseCaseId,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  parseUserId,
  type CaseId,
  type RevisionId,
  type RunId,
  type UserId,
} from '@nimphy/domain';
import type {
  BusinessCaseRecord,
  CalculationRepository,
  CalculationRunWithRulePack,
  CaseRepository,
  CaseRevisionRecord,
  DossierRecord,
  DossierRepository,
} from '@nimphy/persistence';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CaseRunDossierPreviewPage from './page';

const USER_A: UserId = parseUserId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
const USER_B: UserId = parseUserId('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

const CASE_A: CaseId = parseCaseId('11111111-1111-4111-8111-111111111111');
const CASE_B: CaseId = parseCaseId('22222222-2222-4222-8222-222222222222');

const REV_A: RevisionId = parseRevisionId('33333333-3333-4333-8333-333333333333');
const REV_B: RevisionId = parseRevisionId('44444444-4444-4444-8444-444444444444');

const RUN_A: RunId = parseRunId('55555555-5555-4555-8555-555555555555');
const RUN_B: RunId = parseRunId('66666666-6666-4666-8666-666666666666');

const PACK_ID = parseRulePackId('77777777-7777-4777-8777-777777777777');

const mockState = vi.hoisted(() => ({
  activeUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' as UserId,
  cases: new Map<CaseId, BusinessCaseRecord>(),
  revisions: new Map<RevisionId, CaseRevisionRecord>(),
  runs: new Map<RunId, CalculationRunWithRulePack>(),
  dossiers: [] as DossierRecord[],
}));

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

vi.mock('@/lib/auth/guards', () => ({
  requirePageUser: async () => ({
    id: mockState.activeUserId,
    idpSubject: `user_${mockState.activeUserId}`,
    email: 'user@example.com',
  }),
}));

vi.mock('@/lib/db/server-db', () => ({
  getServerDatabasePool: () => ({}),
}));

vi.mock('@/components/shell', () => ({
  AppShell: ({ children }: { children: unknown }) => children,
}));

vi.mock('@/components/domain/dossier-preview-view', () => ({
  DossierPreviewView: () => null,
}));

vi.mock('@nimphy/persistence', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nimphy/persistence')>();
  return {
    ...actual,
    createPgCaseRepository: (): CaseRepository => ({
      createCase: vi.fn(),
      listCases: vi.fn(),
      getCaseWithLatestRevision: vi.fn(async ({ userId, caseId }) => {
        const c = mockState.cases.get(caseId);
        if (!c || c.userId !== userId || c.status === 'pending_deletion') {
          return null;
        }
        return { businessCase: c, latestRevision: null };
      }),
      updateCase: vi.fn(),
      requestCaseDeletion: vi.fn(),
      saveRevision: vi.fn(),
      getRevision: vi.fn(),
      getRevisionByIdForUser: vi.fn(async ({ userId, revisionId }) => {
        const rev = mockState.revisions.get(revisionId);
        if (!rev) return null;
        const c = mockState.cases.get(rev.caseId);
        if (!c || c.userId !== userId || c.status === 'pending_deletion') {
          return null;
        }
        return { revision: rev, evidenceItems: [] };
      }),
      attachEvidence: vi.fn(),
    }),
    createPgCalculationRepository: (): CalculationRepository => ({
      findRunByRequestIdentity: vi.fn(),
      getPinnedRulePackId: vi.fn(),
      pinRulePackSelection: vi.fn(),
      insertCalculationRunIfAbsent: vi.fn(),
      getRunByIdForUser: vi.fn(async ({ userId, runId }) => {
        const entry = mockState.runs.get(runId);
        if (!entry) return null;
        const rev = mockState.revisions.get(entry.run.revisionId);
        if (!rev) return null;
        const c = mockState.cases.get(rev.caseId);
        if (!c || c.userId !== userId || c.status === 'pending_deletion') {
          return null;
        }
        return entry;
      }),
    }),
    createPgDossierRepository: (): DossierRepository => ({
      createDossierSnapshot: vi.fn(),
      createOrReuseDossierSnapshotForUser: vi.fn(async (input) => {
        const entry = mockState.runs.get(input.runId);
        if (!entry) return null;
        const rev = mockState.revisions.get(entry.run.revisionId);
        if (!rev) return null;
        const c = mockState.cases.get(rev.caseId);
        if (!c || c.userId !== input.userId || c.status === 'pending_deletion') {
          return null;
        }
        const dossier: DossierRecord = {
          id: '88888888-8888-4888-8888-000000000001' as DossierRecord['id'],
          runId: input.runId,
          memoId: null,
          version: 1,
          format: input.format,
          contentHash: input.contentHash,
          storageKey: null,
          createdAt: new Date('2026-12-10T11:00:00.000Z'),
        };
        mockState.dossiers.push(dossier);
        return { dossier, created: true };
      }),
      getDossierByIdForUser: vi.fn(),
      listDossiersForRunForUser: vi.fn(),
      getLatestDossierForRunForUser: vi.fn(),
    }),
    createPgHistoricalCaseEntitlementRepository: () => ({
      hasActiveEntitlementForCaseForUser: vi.fn(async () => false),
    }),
    createPgSubscriptionRepository: () => ({
      listActivePlans: vi.fn(async () => []),
      getPlanByTierAndInterval: vi.fn(async () => null),
      getCurrentSubscriptionForUser: vi.fn(async () => null),
      getActiveEntitlementForUser: vi.fn(async () => null),
      countUserCalculationsInPeriod: vi.fn(async () => 0),
      createPendingSubscription: vi.fn(),
    }),
  };
});

function makeRun(id: RunId, revisionId: RevisionId): CalculationRunWithRulePack {
  return {
    run: {
      id,
      revisionId,
      rulePackId: PACK_ID,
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
        breakEven: {
          reachable: true,
          units: 270,
          revenue: { amountMinor: 134730, currency: 'USD' },
          fixedCost: { amountMinor: 90000, currency: 'USD' },
          unitContributionMinor: 334,
        },
        sensitivity: {
          rankingMetric: 'total_net_contribution',
          rankedDrivers: [],
        },
      },
      trace: { secret: 'do-not-expose' },
      resultsHash: `sha256:${'b'.repeat(64)}`,
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
    },
    ruleRef: {
      id: PACK_ID,
      packKey: 'TEST_EBOOK_STANDARD',
      version: '1.0.0',
      contentHash: `sha256:${'c'.repeat(64)}`,
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      currency: 'USD',
    },
  };
}

describe('CaseRunDossierPreviewPage SSR Guards (STEP-022B)', () => {
  beforeEach(() => {
    mockState.activeUserId = USER_A;
    mockState.cases.clear();
    mockState.revisions.clear();
    mockState.runs.clear();
    mockState.dossiers = [];

    mockState.cases.set(CASE_A, {
      id: CASE_A,
      userId: USER_A,
      title: 'User A Case',
      status: 'active',
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
      updatedAt: new Date('2026-12-10T08:00:00.000Z'),
    });
    mockState.cases.set(CASE_B, {
      id: CASE_B,
      userId: USER_B,
      title: 'User B Case',
      status: 'active',
      createdAt: new Date('2026-12-10T08:00:00.000Z'),
      updatedAt: new Date('2026-12-10T08:00:00.000Z'),
    });

    mockState.revisions.set(REV_A, {
      id: REV_A,
      caseId: CASE_A,
      revisionNo: 1,
      inputs: {
        listPrice: { value: { amountMinor: 499, currency: 'USD' }, provenance: 'user_input' },
        fixedCosts: [],
      },
      inputsSchemaVersion: 1,
      inputsHash: `sha256:${'d'.repeat(64)}`,
      createdAt: new Date('2026-12-10T09:00:00.000Z'),
    });
    mockState.revisions.set(REV_B, {
      id: REV_B,
      caseId: CASE_B,
      revisionNo: 1,
      inputs: {
        listPrice: { value: { amountMinor: 499, currency: 'USD' }, provenance: 'user_input' },
        fixedCosts: [],
      },
      inputsSchemaVersion: 1,
      inputsHash: `sha256:${'e'.repeat(64)}`,
      createdAt: new Date('2026-12-10T09:00:00.000Z'),
    });

    mockState.runs.set(RUN_A, makeRun(RUN_A, REV_A));
    mockState.runs.set(RUN_B, makeRun(RUN_B, REV_B));
  });

  it('renders dossier preview for authorized owner with no paid fields in SSR props', async () => {
    const tree = await CaseRunDossierPreviewPage({
      params: Promise.resolve({ id: CASE_A, runId: RUN_A }),
    });
    const serialized = JSON.stringify(tree);
    expect(serialized).not.toContain('do-not-expose');
    expect(mockState.dossiers).toHaveLength(1);
  });

  it('calls notFound() for non-owner, pending_deletion, malformed IDs, or case/run mismatch', async () => {
    await expect(
      CaseRunDossierPreviewPage({ params: Promise.resolve({ id: CASE_B, runId: RUN_B }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      CaseRunDossierPreviewPage({ params: Promise.resolve({ id: CASE_A, runId: RUN_B }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    await expect(
      CaseRunDossierPreviewPage({ params: Promise.resolve({ id: 'bad-uuid', runId: RUN_A }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');

    mockState.cases.set(CASE_A, {
      ...mockState.cases.get(CASE_A)!,
      status: 'pending_deletion',
    });
    await expect(
      CaseRunDossierPreviewPage({ params: Promise.resolve({ id: CASE_A, runId: RUN_A }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
