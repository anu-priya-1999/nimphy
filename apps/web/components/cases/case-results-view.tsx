'use client';

import Link from 'next/link';
import {
  BreakEvenCard,
  DisclaimerBanner,
  RulePackChip,
  ScenarioTable,
  SensitivityChart,
  TraceViewer,
} from '@/components/domain';
import { Badge, Callout } from '@/components/ui';
import type { CalculationRunClientDto } from '@/lib/calculations/shared-validation';

export interface CaseResultsViewProps {
  readonly caseId: string;
  readonly caseTitle: string;
  readonly caseStatus: 'active' | 'archived' | 'pending_deletion';
  readonly revisionNo: number;
  readonly run: CalculationRunClientDto;
}

export function CaseResultsView({
  caseId,
  caseTitle,
  caseStatus,
  revisionNo,
  run,
}: CaseResultsViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/cases"
              className="text-xs font-medium text-foreground-muted hover:text-foreground hover:underline"
            >
              ← Back to cases
            </Link>
            <span aria-hidden="true" className="text-xs text-foreground-subtle">
              /
            </span>
            <Link
              href={`/cases/${caseId}/inputs`}
              className="text-xs font-medium text-foreground-muted hover:text-foreground hover:underline"
            >
              Inputs
            </Link>
            <span aria-hidden="true" className="text-xs text-foreground-subtle">
              /
            </span>
            <Link
              href={`/cases/${caseId}/evidence`}
              className="text-xs font-medium text-foreground-muted hover:text-foreground hover:underline"
            >
              Evidence
            </Link>
            <Badge variant={caseStatus === 'active' ? 'success' : 'neutral'}>{caseStatus}</Badge>
            <Badge variant="info">Revision #{revisionNo}</Badge>
            {run.isIllustrative ? <Badge variant="warning">Illustrative</Badge> : null}
          </div>

          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {caseTitle} — Calculation Results
          </h1>
          <p className="mt-1 text-xs text-foreground-muted">
            Run <code className="font-mono">{run.runId}</code> · As-of{' '}
            <span className="font-medium text-foreground">{run.asOf}</span> · Engine{' '}
            <code className="font-mono">{run.engineVersion}</code> · Hash{' '}
            <code className="font-mono">{run.resultsHash.slice(0, 18)}…</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/cases/${caseId}/inputs`}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
          >
            Edit inputs
          </Link>
          <Link
            href={`/cases/${caseId}/evidence`}
            className="inline-flex h-9 items-center justify-center rounded-md border border-border-strong bg-surface px-3 text-xs font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
          >
            Review evidence
          </Link>
          <Link
            href={`/cases/${caseId}/runs/${run.runId}/dossier`}
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            View Dossier
          </Link>
        </div>
      </div>

      <DisclaimerBanner />

      {run.missingEvidence.length > 0 ? (
        <Callout
          variant="warning"
          title={`${run.missingEvidence.length} input ${
            run.missingEvidence.length === 1 ? 'field lacks' : 'fields lack'
          } supporting evidence`}
        >
          <p className="text-xs">
            Missing evidence for:{' '}
            <span className="font-mono font-medium">{run.missingEvidence.join(', ')}</span>.{' '}
            <Link
              href={`/cases/${caseId}/evidence`}
              className="font-medium underline underline-offset-2 hover:opacity-80"
            >
              Attach evidence
            </Link>
          </p>
        </Callout>
      ) : null}

      <RulePackChip ruleRef={run.ruleRef} />

      <ScenarioTable scenarios={run.scenarios} />

      <BreakEvenCard breakEven={run.breakEven} />

      <SensitivityChart sensitivity={run.sensitivity} />

      <TraceViewer runId={run.runId} initialTrace={run.trace ?? null} />
    </div>
  );
}
