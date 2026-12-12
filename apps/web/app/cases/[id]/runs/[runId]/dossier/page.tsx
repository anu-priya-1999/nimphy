import { parseCaseId, parseRunId, type CaseId, type RunId } from '@nimphy/domain';
import {
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgDossierRepository,
} from '@nimphy/persistence';
import { notFound } from 'next/navigation';
import { DossierPreviewView } from '@/components/domain/dossier-preview-view';
import { AppShell } from '@/components/shell';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import { getServerDatabasePool } from '@/lib/db/server-db';
import { getDossierFreePreviewUseCase } from '@/lib/dossiers/use-cases';

export const dynamic = 'force-dynamic';

interface CaseRunDossierPreviewPageProps {
  readonly params: Promise<{ readonly id: string; readonly runId: string }>;
}

export default async function CaseRunDossierPreviewPage({
  params,
}: CaseRunDossierPreviewPageProps) {
  const { id, runId: rawRunId } = await params;
  const user = await requirePageUser({ redirectTo: `/cases/${id}/runs/${rawRunId}/dossier` });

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
  const dossierRepo = createPgDossierRepository(pool);

  let result;
  try {
    result = await getDossierFreePreviewUseCase(
      { calcRepo, caseRepo, dossierRepo },
      { userId: user.id, runId, expectedCaseId: caseId },
    );
  } catch (error) {
    if (error instanceof ApiProblemError && error.code === 'ERR-RES-001') {
      notFound();
    }
    throw error;
  }

  return (
    <AppShell>
      <section className="py-4 sm:py-6">
        <DossierPreviewView snapshot={result.snapshot} preview={result.preview} />
      </section>
    </AppShell>
  );
}
