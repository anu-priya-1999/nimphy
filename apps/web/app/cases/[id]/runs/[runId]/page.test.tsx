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
} from '@nimphy/persistence';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CaseRunResultsPage from './page';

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

vi.mock('@/components/cases/case-results-view', () => ({
  CaseResultsView: () => null,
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
  };
});

function seedCaseAndRun(params: {
  userId: UserId;
  caseId: CaseId;
  revisionId: RevisionId;
  runId: RunId;
}) {
  const now = new Date('2026-11-30T12:00:00.000Z');
  mockState.cases.set(params.caseId, {
    id: params.caseId,
    userId: params.userId,
    title: `Case ${params.caseId}`,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  mockState.revisions.set(params.revisionId, {
    id: params.revisionId,
    caseId: params.caseId,
    revisionNo: 1,
    inputsSchemaVersion: 1,
    inputsHash: 'sha256:inputs',
    inputs: {
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      listPrice: { value: { amountMinor: 499, currency: 'USD' }, provenance: 'user_input' },
      fixedCosts: [],
      scenarios: {
        low: { units: 100, listPriceMinor: 299 },
        base: { units: 500, listPriceMinor: 499 },
        high: { units: 1000, listPriceMinor: 999 },
      },
    },
    createdAt: now,
  });
  mockState.runs.set(params.runId, {
    run: {
      id: params.runId,
      revisionId: params.revisionId,
      rulePackId: PACK_ID,
      engineVersion: '1.0.0',
      requestParamsHash: 'sha256:params',
      scenarioParams: { asOf: '2026-11-30', sensitivityDrivers: [] },
      results: { scenarios: {}, breakEven: {}, sensitivity: {} },
      trace: {},
      resultsHash: 'sha256:results',
      createdAt: now,
    },
    ruleRef: {
      id: PACK_ID,
      packKey: 'TEST_EBOOK',
      version: '1.0.0',
      contentHash: 'sha256:pack',
      marketplace: 'TEST_MARKETPLACE',
      format: 'ebook',
      currency: 'USD',
    },
  });
}

describe('CaseRunResultsPage authorization & ownership regression (STEP-018)', () => {
  beforeEach(() => {
    mockState.activeUserId = USER_A;
    mockState.cases.clear();
    mockState.revisions.clear();
    mockState.runs.clear();
  });

  it('allows owner when run belongs to the requested case', async () => {
    seedCaseAndRun({ userId: USER_A, caseId: CASE_A, revisionId: REV_A, runId: RUN_A });

    const element = await CaseRunResultsPage({
      params: Promise.resolve({ id: CASE_A, runId: RUN_A }),
    });
    expect(element).toBeTruthy();
  });

  it('calls notFound() for non-owner case access', async () => {
    seedCaseAndRun({ userId: USER_A, caseId: CASE_A, revisionId: REV_A, runId: RUN_A });
    mockState.activeUserId = USER_B;

    await expect(
      CaseRunResultsPage({
        params: Promise.resolve({ id: CASE_A, runId: RUN_A }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('calls notFound() for non-owner calculation-run access even when user owns the URL case', async () => {
    seedCaseAndRun({ userId: USER_A, caseId: CASE_A, revisionId: REV_A, runId: RUN_A });
    seedCaseAndRun({ userId: USER_B, caseId: CASE_B, revisionId: REV_B, runId: RUN_B });

    await expect(
      CaseRunResultsPage({
        params: Promise.resolve({ id: CASE_A, runId: RUN_B }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('calls notFound() when owner accesses a run belonging to a different owned case (case/run mismatch)', async () => {
    seedCaseAndRun({ userId: USER_A, caseId: CASE_A, revisionId: REV_A, runId: RUN_A });
    seedCaseAndRun({ userId: USER_A, caseId: CASE_B, revisionId: REV_B, runId: RUN_B });

    await expect(
      CaseRunResultsPage({
        params: Promise.resolve({ id: CASE_A, runId: RUN_B }),
      }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
