import { DisclaimerBanner } from '@/components/domain';
import { AppShell } from '@/components/shell';

export default function HomePage() {
  return (
    <AppShell>
      <section className="py-6 sm:py-10">
        <DisclaimerBanner className="mb-8" />

        <div className="space-y-4">
          <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-5xl">
            Author Royalty Estimation &amp; Business Case Analysis
          </h1>
          <p className="max-w-2xl text-lg leading-relaxed text-foreground-muted">
            Deterministic financial calculations paired with evidence-grounded analysis. Evaluate
            royalty distributions, break-even targets, and scenario modeling across marketplaces.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <article className="rounded-lg border border-border bg-surface p-5 shadow-sm">
            <h2 className="mb-1.5 text-sm font-semibold text-foreground">Deterministic Core</h2>
            <p className="text-xs leading-relaxed text-foreground-muted">
              Pure I/O-free calculation engine with integer minor-unit money arithmetic and complete
              trace logs.
            </p>
          </article>
          <article className="rounded-lg border border-border bg-surface p-5 shadow-sm">
            <h2 className="mb-1.5 text-sm font-semibold text-foreground">
              Evidence &amp; Provenance
            </h2>
            <p className="text-xs leading-relaxed text-foreground-muted">
              Explicit data lineage tracking for all assumptions, estimates, and verified publisher
              facts.
            </p>
          </article>
          <article className="rounded-lg border border-border bg-surface p-5 shadow-sm">
            <h2 className="mb-1.5 text-sm font-semibold text-foreground">Grounded Synthesis</h2>
            <p className="text-xs leading-relaxed text-foreground-muted">
              Token-grounded AI executive memos validated against strictly verified calculation
              results.
            </p>
          </article>
        </div>
      </section>
    </AppShell>
  );
}
