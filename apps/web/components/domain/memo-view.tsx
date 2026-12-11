'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { MemoDraftOutput } from '@nimphy/ai';
import { DisclaimerBanner } from '@/components/domain/disclaimer-banner';
import { ErrorBanner } from '@/components/states/error-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { ApiClientError, generateMemoApi } from '@/lib/api/client';
import type { MemoDto } from '@/lib/memos/use-cases';

export interface MemoViewProps {
  readonly caseId: string;
  readonly caseTitle: string;
  readonly runId: string;
  readonly initialMemo: MemoDto | null;
  readonly productionAiDisabled: boolean;
  readonly entitlementRequired?: boolean;
}

const SECTION_HEADING_LABELS: Readonly<Record<string, string>> = {
  executive_summary: 'Executive Summary',
  scenario_comparison: 'Scenario Comparison',
  break_even_analysis: 'Break-Even Analysis',
  sensitivity_drivers: 'Sensitivity Drivers',
  evidence_and_assumptions: 'Evidence and Assumptions',
};

function getHeadingLabel(heading: string): string {
  return Object.hasOwn(SECTION_HEADING_LABELS, heading)
    ? SECTION_HEADING_LABELS[heading]!
    : heading;
}

export function MemoView({
  caseId,
  caseTitle,
  runId,
  initialMemo,
  productionAiDisabled,
  entitlementRequired = false,
}: MemoViewProps) {
  const [memo, setMemo] = useState<MemoDto | null>(initialMemo);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [correlationId, setCorrelationId] = useState<string | null>(null);

  async function handleGenerate() {
    setIsGenerating(true);
    setErrorMessage(null);
    setCorrelationId(null);

    try {
      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `memo-${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const created = await generateMemoApi<MemoDto>(runId, {
        idempotencyKey,
      });
      setMemo(created);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
        setCorrelationId(err.correlationId ?? null);
      } else {
        setErrorMessage('Failed to generate memo.');
      }
    } finally {
      setIsGenerating(false);
    }
  }

  const content: MemoDraftOutput | null = memo ? memo.content : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">
            Business Case Memo
          </p>
          <h1 className="text-2xl font-bold text-foreground">{caseTitle}</h1>
          <p className="text-sm text-foreground-muted">
            Run ID: <code className="font-mono text-xs">{runId}</code>
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href={`/cases/${caseId}/runs/${runId}`}
            className="text-sm font-medium text-accent underline-offset-4 hover:underline"
          >
            Back to calculation results
          </Link>
          <Button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || productionAiDisabled || entitlementRequired}
          >
            {isGenerating ? 'Generating Memo…' : memo ? 'Regenerate Memo' : 'Generate Memo'}
          </Button>
        </div>
      </div>

      <DisclaimerBanner />

      {productionAiDisabled ? (
        <Callout variant="warning" title="AI Memo Generation Disabled in Production (ADR-017)">
          <p className="text-sm">
            Production AI provider selection is currently deferred pending evaluation and explicit
            approval. Memo generation is restricted to development and automated test environments.
          </p>
        </Callout>
      ) : null}

      {entitlementRequired ? (
        <Callout variant="warning" title="Entitlement Required for Memo Content (ERR-PAY-001)">
          <p className="text-sm">
            Memo content is gated behind server-side entitlement verification (ADR-018 / OQ-007) and
            is not available until entitlement verification is enabled.
          </p>
        </Callout>
      ) : null}

      {errorMessage ? (
        <ErrorBanner
          title="Memo Generation Error"
          message={errorMessage}
          correlationId={correlationId ?? undefined}
        />
      ) : null}

      {!entitlementRequired && memo && content ? (
        <article className="space-y-6 rounded-lg border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={memo.validationStatus === 'passed' ? 'success' : 'warning'}>
                {memo.validationStatus === 'passed' ? 'Grounded & Validated' : 'Validation Failed'}
              </Badge>
              <span className="text-xs text-foreground-muted">
                Prompt v{memo.promptVersion} · Model {memo.modelId}
              </span>
            </div>
            <span className="text-xs text-foreground-muted">
              Generated {new Date(memo.createdAt).toLocaleString('en-US')}
            </span>
          </div>

          <section className="space-y-2">
            <h2 className="text-lg font-semibold text-foreground">Summary</h2>
            <p className="text-sm leading-relaxed text-foreground">{content.summary}</p>
          </section>

          {content.sections.map((section, idx) => (
            <section key={`${section.heading}-${idx}`} className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">
                {getHeadingLabel(section.heading)}
              </h2>
              {section.paragraphs.map((p, pIdx) => (
                <p key={pIdx} className="text-sm leading-relaxed text-foreground">
                  {p.text}
                </p>
              ))}
            </section>
          ))}

          {content.uncertainties.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">
                Uncertainties and Assumptions
              </h2>
              <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                {content.uncertainties.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {content.missingEvidenceNotes.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Missing Evidence Notes</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                {content.missingEvidenceNotes.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {content.questionsToInvestigate.length > 0 ? (
            <section className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">Questions to Investigate</h2>
              <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
                {content.questionsToInvestigate.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </article>
      ) : (
        <div className="rounded-lg border border-dashed border-border bg-surface-subtle p-8 text-center">
          <p className="text-sm text-foreground-muted">
            No memo has been generated for this calculation run yet.
          </p>
        </div>
      )}
    </div>
  );
}
