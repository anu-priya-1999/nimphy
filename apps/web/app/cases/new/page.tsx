import { CreateCaseForm } from '@/components/cases/create-case-form';
import { AppShell } from '@/components/shell';
import { requirePageUser } from '@/lib/auth/guards';

export const dynamic = 'force-dynamic';

export default async function NewCasePage() {
  await requirePageUser({ redirectTo: '/cases/new' });

  return (
    <AppShell>
      <section className="py-4 sm:py-6">
        <CreateCaseForm />
      </section>
    </AppShell>
  );
}
