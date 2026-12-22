import type { DossierFreePreview } from '@nimphy/documents';
import type { BillingInterval, PlanTier, QuotaPolicyStatus } from '@nimphy/payments';
import Link from 'next/link';
import type { DossierPreviewSnapshotDto } from '../../lib/dossiers/use-cases';
import { Badge } from '../ui/badge';
import { Callout } from '../ui/callout';
import { DisclaimerBanner } from './disclaimer-banner';
import { SubscriptionPlanStatusPanel } from './subscription-plan-status-panel';

export interface DossierSubscriptionSummary {
  readonly effectivePlanTier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly subscriptionStatus: string | null;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
  readonly calculationUsed: number | null;
  readonly calculationLifetimeUsed?: number | null;
  readonly calculationLimit: number | null;
  readonly canExportDossier: boolean;
  readonly hasHistoricalCaseEntitlement: boolean;
}

export interface DossierPreviewViewProps {
  readonly snapshot: DossierPreviewSnapshotDto;
  readonly preview: DossierFreePreview;
  readonly subscription?: DossierSubscriptionSummary;
}

export function DossierPreviewView({ snapshot, preview, subscription }: DossierPreviewViewProps) {
  const { identity, executiveSummary, headlineMetrics, breakEven, missingEvidenceWarnings } =
    preview;

  return (
    <article className="mx-auto max-w-4xl space-y-6" aria-labelledby="dossier-preview-heading">
      <header className="space-y-3 border-b border-border pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              Dossier Free Preview
            </p>
            <h1
              id="dossier-preview-heading"
              className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl"
            >
              {identity.caseTitle}
            </h1>
          </div>
          <Link
            href={`/cases/${identity.caseId}/runs/${identity.runId}`}
            className="inline-flex items-center rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Back to Calculation Results
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <Badge variant="neutral">Snapshot v{snapshot.version}</Badge>
          <Badge variant="neutral">Format: {snapshot.format}</Badge>
          <Badge variant="neutral">
            Rule Pack: {identity.rulePackKey}@{identity.rulePackVersion}
          </Badge>
          <Badge variant="neutral">
            {identity.marketplace} · {identity.format} · {identity.currency}
          </Badge>
          <Badge variant="neutral">As of {identity.asOf}</Badge>
        </div>
      </header>

      <DisclaimerBanner />

      <Callout variant="info" role="note" title="Free Deterministic Preview Scope">
        <p>{preview.disclaimers.previewNotice}</p>
      </Callout>

      <section
        aria-labelledby="executive-summary-heading"
        className="rounded-lg border border-border bg-surface p-5 shadow-sm"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="executive-summary-heading" className="text-lg font-semibold text-ink">
            Executive Summary
          </h2>
          <Badge variant="neutral">Deterministic (Non-AI)</Badge>
        </div>
        <p className="mb-2 text-sm font-medium text-ink">{executiveSummary.headline}</p>
        <p className="text-sm leading-relaxed text-ink-muted">{executiveSummary.summaryText}</p>
      </section>

      <section aria-labelledby="headline-metrics-heading" className="space-y-3">
        <h2 id="headline-metrics-heading" className="text-lg font-semibold text-ink">
          Headline Financial Metrics (Base Scenario)
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs font-medium text-ink-muted">Base Units</p>
            <p className="mt-1 text-xl font-semibold text-ink">{headlineMetrics.baseUnits}</p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs font-medium text-ink-muted">Base List Price</p>
            <p className="mt-1 text-xl font-semibold text-ink">
              {headlineMetrics.baseListPrice.formatted}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs font-medium text-ink-muted">Base Revenue</p>
            <p className="mt-1 text-xl font-semibold text-ink">
              {headlineMetrics.baseRevenue.formatted}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs font-medium text-ink-muted">Base Net Contribution</p>
            <p className="mt-1 text-xl font-semibold text-ink">
              {headlineMetrics.baseNetContribution.formatted}
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="break-even-heading"
        className="rounded-lg border border-border bg-surface p-5 shadow-sm"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="break-even-heading" className="text-lg font-semibold text-ink">
            High-Level Break-Even Summary
          </h2>
          <Badge variant={breakEven.reachable ? 'success' : 'warning'}>
            {breakEven.statusLabel}
          </Badge>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-medium text-ink-muted">Fixed Costs</dt>
            <dd className="mt-1 text-base font-semibold text-ink">
              {breakEven.fixedCost.formatted}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">Unit Contribution</dt>
            <dd className="mt-1 text-base font-semibold text-ink">
              {breakEven.unitContributionDisplay}
            </dd>
          </div>
          {breakEven.reachable ? (
            <>
              <div>
                <dt className="text-xs font-medium text-ink-muted">Break-Even Units</dt>
                <dd className="mt-1 text-base font-semibold text-ink">{breakEven.units}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-ink-muted">Break-Even Revenue</dt>
                <dd className="mt-1 text-base font-semibold text-ink">
                  {breakEven.revenue.formatted}
                </dd>
              </div>
            </>
          ) : (
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-ink-muted">Unreachable Reason</dt>
              <dd className="mt-1 text-base font-semibold text-ink">
                {breakEven.unreachableReason === 'ZERO_CONTRIBUTION'
                  ? 'Zero unit contribution'
                  : 'Negative unit contribution'}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section aria-labelledby="missing-evidence-heading" className="space-y-3">
        <h2 id="missing-evidence-heading" className="text-lg font-semibold text-ink">
          Missing-Evidence Warnings
        </h2>
        {missingEvidenceWarnings.hasWarnings ? (
          <Callout
            variant="warning"
            role="status"
            title={`${missingEvidenceWarnings.count} input field${missingEvidenceWarnings.count === 1 ? '' : 's'} missing evidence`}
          >
            <p>{missingEvidenceWarnings.warningMessage}</p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {missingEvidenceWarnings.fields.map((field) => (
                <li key={field}>{field}</li>
              ))}
            </ul>
          </Callout>
        ) : (
          <Callout variant="success" role="status" title="All tracked inputs have evidence">
            <p>No missing-evidence warnings for this calculation run.</p>
          </Callout>
        )}
      </section>

      <section
        aria-labelledby="locked-sections-heading"
        className="rounded-lg border border-dashed border-border bg-surface-muted p-5"
      >
        <div className="mb-3 space-y-1">
          <h2 id="locked-sections-heading" className="text-lg font-semibold text-ink">
            Full Dossier Sections (Excluded from Free Preview)
          </h2>
          <p className="text-sm text-ink-muted">
            Per the free-preview boundary (OQ-004), the following paid dossier sections are not
            included in this preview and are withheld server-side.
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {preview.lockedSections.map((section) => (
            <li key={section.id} className="rounded-md border border-border bg-surface p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-medium text-ink">{section.title}</h3>
                <Badge variant="neutral">Locked</Badge>
              </div>
              <p className="mt-1 text-xs text-ink-muted">{section.description}</p>
            </li>
          ))}
        </ul>
      </section>

      {subscription && (
        <SubscriptionPlanStatusPanel
          effectivePlanTier={subscription.effectivePlanTier}
          billingInterval={subscription.billingInterval}
          subscriptionStatus={subscription.subscriptionStatus}
          quotaPolicyStatus={subscription.quotaPolicyStatus}
          calculationUsed={subscription.calculationUsed}
          calculationLifetimeUsed={subscription.calculationLifetimeUsed}
          calculationLimit={subscription.calculationLimit}
          canExportDossier={subscription.canExportDossier}
          hasHistoricalCaseEntitlement={subscription.hasHistoricalCaseEntitlement}
        />
      )}
    </article>
  );
}
