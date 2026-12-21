import { parseCaseId, type CaseId } from '@nimphy/domain';
import { createPgCaseRepository } from '@nimphy/persistence';
import { notFound } from 'next/navigation';
import {
  CaseEvidenceView,
  type CaseEvidenceRevisionData,
} from '@/components/cases/case-evidence-view';
import { AppShell } from '@/components/shell';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import { getCaseUseCase, getRevisionUseCase } from '@/lib/cases/use-cases';
import { getServerDatabasePool } from '@/lib/db/server-db';

export const dynamic = 'force-dynamic';

interface CaseEvidencePageProps {
  readonly params: Promise<{ readonly id: string }>;
}

export default async function CaseEvidencePage({ params }: CaseEvidencePageProps) {
  const { id } = await params;
  const user = await requirePageUser({ redirectTo: `/cases/${id}/evidence` });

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

  let initialRevision: CaseEvidenceRevisionData | null = null;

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
        revisionId: revision.revisionId,
        revisionNo: revision.revisionNo,
        inputsSchemaVersion: revision.inputsSchemaVersion,
        inputsHash: revision.inputsHash,
        createdAt: revision.createdAt,
        inputs: revision.inputs,
        evidenceItems: revision.evidenceItems,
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
        <CaseEvidenceView
          caseId={caseData.id}
          caseTitle={caseData.title}
          caseStatus={caseData.status}
          initialRevision={initialRevision}
        />
      </section>
    </AppShell>
  );
}
