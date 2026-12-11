import { parseCaseId, parseRunId, type CaseId, type RunId } from '@nimphy/domain';
import { createPgCalculationRepository, createPgCaseRepository } from '@nimphy/persistence';
import { notFound } from 'next/navigation';
import { MemoView } from '@/components/domain/memo-view';
import { AppShell } from '@/components/shell';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import { getCaseUseCase } from '@/lib/cases/use-cases';
import { getServerDatabasePool } from '@/lib/db/server-db';

export const dynamic = 'force-dynamic';

interface CaseRunMemoPageProps {
  readonly params: Promise<{ readonly id: string; readonly runId: string }>;
}

export default async function CaseRunMemoPage({ params }: CaseRunMemoPageProps) {
  const { id, runId: rawRunId } = await params;
  const user = await requirePageUser({ redirectTo: `/cases/${id}/runs/${rawRunId}/memo` });

  let caseId: CaseId;
  let runId: RunId;
  try {
    caseId = parseCaseId(id);
    runId = parseRunId(rawRunId);
  } catch {
    notFound();
  }

  const pool = getServerDatabasePool();
  const caseRepo = createPgCaseRepository(pool);
  const calcRepo = createPgCalculationRepository(pool);

  let caseData;
  try {
    caseData = await getCaseUseCase({ caseRepo }, { userId: user.id, caseId });
  } catch (error) {
    if (error instanceof ApiProblemError && error.code === 'ERR-RES-001') {
      notFound();
    }
    throw error;
  }

  const runWithPack = await calcRepo.getRunByIdForUser({ runId, userId: user.id });
  if (!runWithPack) {
    notFound();
  }

  // Verify the persisted run's revision actually belongs to the requested case [id]
  const revRow = await caseRepo.getRevisionByIdForUser?.({
    userId: user.id,
    revisionId: runWithPack.run.revisionId,
  });
  if (!revRow || revRow.revision.caseId !== caseData.id) {
    notFound();
  }

  const productionAiDisabled = process.env.NODE_ENV === 'production';

  return (
    <AppShell>
      <MemoView
        caseId={caseId}
        caseTitle={caseData.title}
        runId={runId}
        initialMemo={null}
        productionAiDisabled={productionAiDisabled}
        entitlementRequired={true}
      />
    </AppShell>
  );
}
