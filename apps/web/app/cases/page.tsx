import type { UserId } from '@nimphy/domain';
import { createPgCaseRepository } from '@nimphy/persistence';
import { Suspense } from 'react';
import { CaseListView, type CaseStatusFilter } from '@/components/cases/case-list-view';
import { AppShell } from '@/components/shell';
import { LoadingState } from '@/components/states';
import { ApiProblemError } from '@/lib/api/errors';
import { requirePageUser } from '@/lib/auth/guards';
import { listCasesUseCase, type BusinessCaseDto } from '@/lib/cases/use-cases';
import { validateListCasesQuery } from '@/lib/cases/validation';
import { getServerDatabasePool } from '@/lib/db/server-db';

export const dynamic = 'force-dynamic';

interface CasesPageProps {
  readonly searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function toUrlSearchParams(
  raw: Record<string, string | string[] | undefined> | undefined,
): URLSearchParams {
  const params = new URLSearchParams();
  if (!raw) return params;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
      params.set(key, value[0]);
    }
  }
  return params;
}

async function CasesListContent({
  userId,
  resolvedParams,
}: {
  readonly userId: UserId;
  readonly resolvedParams: Record<string, string | string[] | undefined> | undefined;
}) {
  let initialItems: readonly BusinessCaseDto[] = [];
  let initialNextCursor: string | null = null;
  let initialStatus: CaseStatusFilter = 'all';
  let initialError: { readonly message: string; readonly correlationId?: string } | null = null;

  try {
    const query = validateListCasesQuery(toUrlSearchParams(resolvedParams));
    initialStatus = query.status ?? 'all';
    const caseRepo = createPgCaseRepository(getServerDatabasePool());
    const result = await listCasesUseCase(
      { caseRepo },
      {
        userId,
        limit: query.limit,
        cursor: query.cursor,
        status: query.status,
      },
    );
    initialItems = result.items;
    initialNextCursor = result.nextCursor;
  } catch (error) {
    if (error instanceof ApiProblemError) {
      initialError = { message: error.title };
    } else {
      initialError = { message: 'Unable to load cases right now. Please try again.' };
    }
  }

  return (
    <CaseListView
      initialItems={initialItems}
      initialNextCursor={initialNextCursor}
      initialStatus={initialStatus}
      initialError={initialError}
    />
  );
}

export default async function CasesPage({ searchParams }: CasesPageProps) {
  const user = await requirePageUser({ redirectTo: '/cases' });
  const resolvedParams = searchParams ? await searchParams : undefined;

  return (
    <AppShell>
      <section className="py-4 sm:py-6">
        <Suspense fallback={<LoadingState label="Loading your business cases..." />}>
          <CasesListContent userId={user.id} resolvedParams={resolvedParams} />
        </Suspense>
      </section>
    </AppShell>
  );
}
