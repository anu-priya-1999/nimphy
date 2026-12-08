'use client';

import { useState } from 'react';
import type {
  BreakEvenCalculationTrace,
  ScenarioCalculationTrace,
  SensitivityCalculationTrace,
} from '@nimphy/calc-engine';
import { ApiClientError, getCalculationRunApi } from '@/lib/api/client';
import {
  mapCalculationApiErrorMessage,
  type CalculationTraceClientDto,
} from '@/lib/calculations/shared-validation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorBanner } from '@/components/states/error-banner';
import { LoadingState } from '@/components/states/loading-state';

export interface TraceViewerProps {
  readonly runId: string;
  readonly initialTrace?: CalculationTraceClientDto | null;
  readonly onLoadTrace?: (runId: string) => Promise<CalculationTraceClientDto | undefined>;
  readonly className?: string;
}

type TraceTabId = 'low' | 'base' | 'high' | 'breakEven' | 'sensitivity';

const TRACE_TABS: readonly { readonly id: TraceTabId; readonly label: string }[] = [
  { id: 'low', label: 'Low scenario' },
  { id: 'base', label: 'Base scenario' },
  { id: 'high', label: 'High scenario' },
  { id: 'breakEven', label: 'Break-even' },
  { id: 'sensitivity', label: 'Sensitivity' },
];

function ScenarioTracePanel({ trace }: { readonly trace: ScenarioCalculationTrace }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Inputs
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Units</dt>
              <dd className="font-mono text-foreground">{trace.input.units}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">List price (minor)</dt>
              <dd className="font-mono text-foreground">
                {trace.input.listPriceMinor} {trace.input.currency}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Cost variance %</dt>
              <dd className="font-mono text-foreground">{trace.input.costVariancePercent}%</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Format</dt>
              <dd className="font-mono text-foreground">{trace.input.format}</dd>
            </div>
            {trace.input.pages !== undefined ? (
              <div className="flex justify-between gap-2">
                <dt className="text-foreground-muted">Pages</dt>
                <dd className="font-mono text-foreground">{trace.input.pages}</dd>
              </div>
            ) : null}
            {trace.input.fileSizeMb !== undefined ? (
              <div className="flex justify-between gap-2">
                <dt className="text-foreground-muted">File size (MB)</dt>
                <dd className="font-mono text-foreground">{trace.input.fileSizeMb}</dd>
              </div>
            ) : null}
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Intermediate Facts
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact gross royalty / unit</dt>
              <dd className="font-mono text-foreground">
                {trace.perUnitSummary.exactGrossRoyalty.decimalString}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact base cost / unit</dt>
              <dd className="font-mono text-foreground">
                {trace.perUnitSummary.exactApplicableCost.decimalString}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact varied cost / unit</dt>
              <dd className="font-mono text-foreground">
                {trace.perUnitSummary.exactApplicableCostVaried.decimalString}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Rounding</dt>
              <dd className="font-mono text-foreground">
                {trace.aggregation.roundingPoint} / {trace.aggregation.roundingMode}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact total royalty</dt>
              <dd className="font-mono text-foreground">
                {trace.aggregation.exactTotalRoyalty.decimalString}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact total cost</dt>
              <dd className="font-mono text-foreground">
                {trace.aggregation.exactTotalCost.decimalString}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Outputs (Minor Units)
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Total revenue</dt>
              <dd className="font-mono font-semibold text-foreground">
                {trace.aggregation.totalRevenueMinor}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Total royalty</dt>
              <dd className="font-mono font-semibold text-foreground">
                {trace.aggregation.totalRoyaltyMinor}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Total cost</dt>
              <dd className="font-mono font-semibold text-foreground">
                {trace.aggregation.totalCostMinor}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Total net contribution</dt>
              <dd className="font-mono font-semibold text-foreground">
                {trace.aggregation.totalContributionMinor}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      <details className="rounded-md border border-border bg-surface p-3">
        <summary className="cursor-pointer text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Calculation steps ({trace.steps.length})
        </summary>
        <pre className="mt-3 max-h-72 overflow-auto rounded bg-surface-subtle p-3 font-mono text-[11px] text-foreground">
          {JSON.stringify(trace.steps, null, 2)}
        </pre>
      </details>
    </div>
  );
}

function BreakEvenTracePanel({ trace }: { readonly trace: BreakEvenCalculationTrace }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Inputs
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Fixed cost (minor)</dt>
              <dd className="font-mono text-foreground">
                {trace.input.fixedCostMinor} {trace.input.currency}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">List price (minor)</dt>
              <dd className="font-mono text-foreground">{trace.input.listPriceMinor}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Cost variance %</dt>
              <dd className="font-mono text-foreground">{trace.input.costVariancePercent}%</dd>
            </div>
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Intermediate Facts
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Exact unit contribution</dt>
              <dd className="font-mono text-foreground">
                {trace.unitContribution.exact.decimalString}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Rational (num / den)</dt>
              <dd className="font-mono text-foreground">
                {trace.unitContribution.exact.numerator} /{' '}
                {trace.unitContribution.exact.denominator}
              </dd>
            </div>
            {trace.division ? (
              <>
                <div className="flex justify-between gap-2">
                  <dt className="text-foreground-muted">Quotient / Remainder</dt>
                  <dd className="font-mono text-foreground">
                    {trace.division.quotient} (rem {trace.division.remainder})
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-foreground-muted">Ceiling applied</dt>
                  <dd className="font-mono text-foreground">
                    {trace.division.ceilingApplied ? 'Yes' : 'No'}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Outputs
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Reachable</dt>
              <dd className="font-mono font-semibold text-foreground">
                {trace.result.reachable ? 'true' : 'false'}
              </dd>
            </div>
            {trace.result.reachable ? (
              <>
                <div className="flex justify-between gap-2">
                  <dt className="text-foreground-muted">Break-even units</dt>
                  <dd className="font-mono font-semibold text-foreground">{trace.result.units}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-foreground-muted">Break-even revenue (minor)</dt>
                  <dd className="font-mono font-semibold text-foreground">
                    {trace.result.revenueMinor}
                  </dd>
                </div>
              </>
            ) : (
              <div className="flex justify-between gap-2">
                <dt className="text-foreground-muted">Unreachable reason</dt>
                <dd className="font-mono font-semibold text-foreground">
                  {trace.result.unreachableReason}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      <details className="rounded-md border border-border bg-surface p-3">
        <summary className="cursor-pointer text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Calculation steps ({trace.steps.length})
        </summary>
        <pre className="mt-3 max-h-72 overflow-auto rounded bg-surface-subtle p-3 font-mono text-[11px] text-foreground">
          {JSON.stringify(trace.steps, null, 2)}
        </pre>
      </details>
    </div>
  );
}

function SensitivityTracePanel({ trace }: { readonly trace: SensitivityCalculationTrace }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Baseline Inputs
          </h3>
          <dl className="mt-2 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Units</dt>
              <dd className="font-mono text-foreground">{trace.baselineInput.units}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">List price (minor)</dt>
              <dd className="font-mono text-foreground">
                {trace.baselineInput.listPriceMinor} {trace.baselineInput.currency}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-foreground-muted">Cost variance %</dt>
              <dd className="font-mono text-foreground">
                {trace.baselineInput.costVariancePercent}%
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Ranking Decisions
          </h3>
          <ul className="mt-2 space-y-1.5 text-xs">
            {trace.rankingDecisions.map((decision) => (
              <li key={decision.driver} className="flex justify-between gap-2 font-mono">
                <span>
                  #{decision.rank} {decision.driver}
                </span>
                <span>
                  {decision.impactScoreMinor}
                  {decision.tieBrokenByDriverName ? ' (tie-break)' : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-md border border-border bg-surface-subtle p-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">
            Ranked Driver Order
          </h3>
          <p className="mt-2 font-mono text-xs text-foreground">
            {trace.rankedDriverOrder.join(' → ')}
          </p>
        </div>
      </div>

      <details className="rounded-md border border-border bg-surface p-3">
        <summary className="cursor-pointer text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Driver evaluations ({trace.driverEvaluations.length})
        </summary>
        <pre className="mt-3 max-h-72 overflow-auto rounded bg-surface-subtle p-3 font-mono text-[11px] text-foreground">
          {JSON.stringify(
            trace.driverEvaluations.map((ev) => ({
              driver: ev.driver,
              perturbation: ev.perturbation,
              baselineValue: ev.baselineValue,
              lowerValue: ev.lowerValue,
              upperValue: ev.upperValue,
              baselineContributionMinor: ev.baselineContributionMinor,
              lowerContributionMinor: ev.lowerContributionMinor,
              upperContributionMinor: ev.upperContributionMinor,
              deltaLowerMinor: ev.deltaLowerMinor,
              deltaUpperMinor: ev.deltaUpperMinor,
              impactScoreMinor: ev.impactScoreMinor,
              rank: ev.rank,
            })),
            null,
            2,
          )}
        </pre>
      </details>
    </div>
  );
}

export function TraceViewer({
  runId,
  initialTrace = null,
  onLoadTrace = async (id) => {
    const run = await getCalculationRunApi(id, { includeTrace: true });
    return run.trace;
  },
  className = '',
}: TraceViewerProps) {
  const [trace, setTrace] = useState<CalculationTraceClientDto | null>(initialTrace);
  const [isLoading, setIsLoading] = useState(false);
  const [hasAttemptedLoad, setHasAttemptedLoad] = useState(Boolean(initialTrace));
  const [error, setError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<TraceTabId>('base');

  async function handleLoadTrace() {
    if (isLoading) return;
    setIsLoading(true);
    setError(null);
    setHasAttemptedLoad(true);
    try {
      const loaded = await onLoadTrace(runId);
      setTrace(loaded ?? null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({
          message: mapCalculationApiErrorMessage(err.code, err.message),
          correlationId: err.correlationId,
        });
      } else {
        setError({
          message: 'Unable to load calculation trace. Please try again.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section
      aria-labelledby="trace-viewer-heading"
      className={['space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 id="trace-viewer-heading" className="text-lg font-semibold text-foreground">
              Calculation Trace
            </h2>
            <Badge variant={trace ? 'success' : 'neutral'}>{trace ? 'Loaded' : 'On demand'}</Badge>
          </div>
          <p className="text-xs text-foreground-muted">
            Inspect the persisted inputs, exact rational intermediates, and minor-unit outputs.
          </p>
        </div>

        {!trace ? (
          <Button variant="secondary" size="sm" onClick={handleLoadTrace} loading={isLoading}>
            Load calculation trace
          </Button>
        ) : null}
      </div>

      {isLoading ? (
        <LoadingState
          label="Loading calculation trace..."
          description="Fetching persisted trace records from the server."
        />
      ) : null}

      {error ? (
        <div className="space-y-3">
          <ErrorBanner message={error.message} correlationId={error.correlationId} />
          <Button variant="secondary" size="sm" onClick={handleLoadTrace}>
            Retry loading trace
          </Button>
        </div>
      ) : null}

      {!isLoading && !error && hasAttemptedLoad && !trace ? (
        <EmptyState
          title="No trace available"
          description="This calculation run did not return trace details."
        />
      ) : null}

      {!isLoading && !error && !hasAttemptedLoad && !trace ? (
        <p className="text-xs text-foreground-muted">
          Trace data is omitted by default to keep initial results fast. Click{' '}
          <span className="font-medium text-foreground">Load calculation trace</span> to inspect the
          audit trail.
        </p>
      ) : null}

      {trace ? (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Trace sections"
            className="flex flex-wrap gap-1 rounded-md border border-border bg-surface-subtle p-1"
          >
            {TRACE_TABS.map((tab) => {
              const isSelected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`trace-tab-${tab.id}`}
                  aria-selected={isSelected}
                  aria-controls={`trace-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={[
                    'rounded-sm px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected
                      ? 'bg-surface text-foreground shadow-sm'
                      : 'text-foreground-muted hover:text-foreground',
                  ].join(' ')}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`trace-panel-${activeTab}`}
            aria-labelledby={`trace-tab-${activeTab}`}
          >
            {activeTab === 'low' ? <ScenarioTracePanel trace={trace.scenarios.low} /> : null}
            {activeTab === 'base' ? <ScenarioTracePanel trace={trace.scenarios.base} /> : null}
            {activeTab === 'high' ? <ScenarioTracePanel trace={trace.scenarios.high} /> : null}
            {activeTab === 'breakEven' ? <BreakEvenTracePanel trace={trace.breakEven} /> : null}
            {activeTab === 'sensitivity' ? (
              <SensitivityTracePanel trace={trace.sensitivity} />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
