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
import CaseRunMemoPage from './page';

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
  lastMemoViewProps: null as Record<string, unknown> | null,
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

vi.mock('@/components/domain/memo-view', () => ({
  MemoView: (props: Record<string, unknown>) => {
    mockState.lastMemoViewProps = props;
    return null;
  },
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
        const runWithPack = mockState.runs.get(runId);
        if (!runWithPack) return null;
        const rev = mockState.revisions.get(runWithPack.run.revisionId);
        if (!rev) return null;
        const c = mockState.cases.get(rev.caseId);
        if (!c || c.userId !== userId || c.status === 'pending_deletion') {
          return null;
        }
        return runWithPack;
      }),
    }),
  };
});

describe('CaseRunMemoPage route consistency and paid-content boundary', () => {
  beforeEach(() => {
    mockState.activeUserId = USER_A;
    mockState.cases.clear();
    mockState.revisions.clear();
    mockState.runs.clear();
    mockState.lastMemoViewProps = null;

    const now = new Date('2026-12-10T00:00:00Z');
    mockState.cases.set(CASE_A, {
      id: CASE_A,
      userId: USER_A,
      title: 'Case A',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    mockState.cases.set(CASE_B, {
      id: CASE_B,
      userId: USER_A,
      title: 'Case B',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    mockState.revisions.set(REV_A, {
      id: REV_A,
      caseId: CASE_A,
      revisionNo: 1,
      inputsSchemaVersion: 1,
      inputs: {},
      inputsHash: `sha256:${'a'.repeat(64)}`,
      createdAt: now,
    });
    mockState.revisions.set(REV_B, {
      id: REV_B,
      caseId: CASE_B,
      revisionNo: 1,
      inputsSchemaVersion: 1,
      inputs: {},
      inputsHash: `sha256:${'b'.repeat(64)}`,
      createdAt: now,
    });

    const baseRun = (id: RunId, revisionId: RevisionId): CalculationRunWithRulePack => ({
      run: {
        id,
        revisionId,
        rulePackId: PACK_ID,
        engineVersion: '0.1.0',
        requestParamsHash: `sha256:${'c'.repeat(64)}`,
        scenarioParams: {},
        results: {},
        trace: {},
        resultsHash: `sha256:${'d'.repeat(64)}`,
        createdAt: now,
      },
      ruleRef: {
        id: PACK_ID,
        packKey: 'TEST_PACK',
        version: '1.0.0',
        contentHash: `sha256:${'e'.repeat(64)}`,
        marketplace: 'US',
        format: 'ebook',
        currency: 'USD',
      },
    });

    mockState.runs.set(RUN_A, baseRun(RUN_A, REV_A));
    mockState.runs.set(RUN_B, baseRun(RUN_B, REV_B));
  });

  it('renders MemoView with initialMemo=null and entitlementRequired=true for matching owned case and run', async () => {
    const element = await CaseRunMemoPage({
      params: Promise.resolve({ id: CASE_A, runId: RUN_A }),
    });
    expect(element).toBeDefined();
    // Render the MemoView child inside AppShell
    const child = (
      element as {
        props: {
          children: {
            type: (p: Record<string, unknown>) => unknown;
            props: Record<string, unknown>;
          };
        };
      }
    ).props.children;
    child.type(child.props);
    expect(mockState.lastMemoViewProps?.initialMemo).toBeNull();
    expect(mockState.lastMemoViewProps?.entitlementRequired).toBe(true);
    expect(mockState.lastMemoViewProps?.caseId).toBe(CASE_A);
    expect(mockState.lastMemoViewProps?.runId).toBe(RUN_A);
  });

  it('calls notFound() when runId belongs to a different case owned by the same user', async () => {
    await expect(
      CaseRunMemoPage({ params: Promise.resolve({ id: CASE_A, runId: RUN_B }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('calls notFound() when authenticated user does not own the case/run', async () => {
    mockState.activeUserId = USER_B;
    await expect(
      CaseRunMemoPage({ params: Promise.resolve({ id: CASE_A, runId: RUN_A }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('calls notFound() for malformed UUIDs', async () => {
    await expect(
      CaseRunMemoPage({ params: Promise.resolve({ id: 'not-a-uuid', runId: RUN_A }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
