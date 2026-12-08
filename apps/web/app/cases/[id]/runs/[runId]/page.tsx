import { parseCaseId, parseRevisionId, parseRunId, type CaseId, type RunId } from '@nimphy/domain';
import { createPgCalculationRepository, createPgCaseRepository } from '@nimphy/persistence';
import { notFound } from 'next/navigation';
import { CaseResultsView } from '@/components/cases/case-results-view';
import { AppShell } from '@/components/shell';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import type { CalculationRunClientDto } from '@/lib/calculations/shared-validation';
import { getCalculationRunUseCase } from '@/lib/calculations/use-cases';
import { getCaseUseCase } from '@/lib/cases/use-cases';
import { getServerDatabasePool } from '@/lib/db/server-db';

export const dynamic = 'force-dynamic';

interface CaseRunResultsPageProps {
  readonly params: Promise<{ readonly id: string; readonly runId: string }>;
}

export default async function CaseRunResultsPage({ params }: CaseRunResultsPageProps) {
  const { id, runId: rawRunId } = await params;
  const user = await requirePageUser({ redirectTo: `/cases/${id}/runs/${rawRunId}` });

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

  let runDto;
  try {
    runDto = await getCalculationRunUseCase(
      { calcRepo, caseRepo },
      { userId: user.id, runId, includeTrace: false },
    );
  } catch (error) {
    if (error instanceof ApiProblemError && error.code === 'ERR-RES-001') {
      notFound();
    }
    throw error;
  }

  // Verify the persisted run's revision actually belongs to the requested case [id]
  const revRow = await caseRepo.getRevisionByIdForUser?.({
    userId: user.id,
    revisionId: parseRevisionId(runDto.revisionId),
  });
  if (!revRow || revRow.revision.caseId !== caseData.id) {
    notFound();
  }

  return (
    <AppShell>
      <section className="py-4 sm:py-6">
        <CaseResultsView
          caseId={caseData.id}
          caseTitle={caseData.title}
          caseStatus={caseData.status}
          revisionNo={revRow.revision.revisionNo}
          run={runDto as unknown as CalculationRunClientDto}
        />
      </section>
    </AppShell>
  );
}
