import { parseCaseId, type CaseId } from '@nimphy/domain';
import { createPgCaseRepository } from '@nimphy/persistence';
import { notFound } from 'next/navigation';
import { CaseInputsForm } from '@/components/cases/case-inputs-form';
import { AppShell } from '@/components/shell';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import { getCaseUseCase, getRevisionUseCase } from '@/lib/cases/use-cases';
import { getServerDatabasePool } from '@/lib/db/server-db';

export const dynamic = 'force-dynamic';

interface CaseInputsPageProps {
  readonly params: Promise<{ readonly id: string }>;
}

export default async function CaseInputsPage({ params }: CaseInputsPageProps) {
  const { id } = await params;
  const user = await requirePageUser({ redirectTo: `/cases/${id}/inputs` });

  let caseId: CaseId;
  try {
    caseId = parseCaseId(id);
  } catch {
    notFound();
  }

  const caseRepo = createPgCaseRepository(getServerDatabasePool());

  let caseData;
  try {
    caseData = await getCaseUseCase({ caseRepo }, { userId: user.id, caseId });
  } catch (error) {
    if (error instanceof ApiProblemError && error.code === 'ERR-RES-001') {
      notFound();
    }
    throw error;
  }

  let initialRevision: {
    readonly revisionNo: number;
    readonly inputsSchemaVersion: number;
    readonly inputsHash: string;
    readonly createdAt: string;
    readonly inputs: Record<string, unknown>;
  } | null = null;

  if (caseData.latestRevision) {
    try {
      const revision = await getRevisionUseCase(
        { caseRepo },
        {
          userId: user.id,
          caseId,
          revisionNo: caseData.latestRevision.revisionNo,
        },
      );
      initialRevision = {
        revisionNo: revision.revisionNo,
        inputsSchemaVersion: revision.inputsSchemaVersion,
        inputsHash: revision.inputsHash,
        createdAt: revision.createdAt,
        inputs: revision.inputs,
      };
    } catch (error) {
      if (error instanceof ApiProblemError && error.code === 'ERR-RES-001') {
        notFound();
      }
      throw error;
    }
  }

  return (
    <AppShell>
      <section className="py-4 sm:py-6">
        <CaseInputsForm
          caseId={caseData.id}
          caseTitle={caseData.title}
          caseStatus={caseData.status}
          initialRevision={initialRevision}
        />
      </section>
    </AppShell>
  );
}
