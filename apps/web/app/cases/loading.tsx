import { AppShell } from '@/components/shell';
import { LoadingState } from '@/components/states';

export default function CasesLoadingPage() {
  return (
    <AppShell>
      <section className="py-6">
        <LoadingState label="Loading your business cases..." />
      </section>
    </AppShell>
  );
}
