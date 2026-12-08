'use client';

import { useState } from 'react';
import { ApiClientError, getRulePackApi } from '@/lib/api/client';
import {
  mapCalculationApiErrorMessage,
  type CalculationRunRuleRefClientDto,
  type RulePackClientDto,
} from '@/lib/calculations/shared-validation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ErrorBanner } from '@/components/states/error-banner';

export interface RulePackChipProps {
  readonly ruleRef: CalculationRunRuleRefClientDto;
  readonly onLoadDetails?: (packId: string) => Promise<RulePackClientDto>;
  readonly className?: string;
}

export function RulePackChip({
  ruleRef,
  onLoadDetails = (packId) => getRulePackApi(packId),
  className = '',
}: RulePackChipProps) {
  const [details, setDetails] = useState<RulePackClientDto | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  const isSyntheticTestPack = ruleRef.packKey.startsWith('TEST_');

  async function handleToggleDetails() {
    if (isExpanded) {
      setIsExpanded(false);
      return;
    }

    setIsExpanded(true);
    if (details || isLoading) {
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const loaded = await onLoadDetails(ruleRef.id);
      setDetails(loaded);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError({
          message: mapCalculationApiErrorMessage(err.code, err.message),
          correlationId: err.correlationId,
        });
      } else {
        setError({
          message: 'Unable to load Rule Pack metadata. Please try again.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <section
      aria-labelledby="rule-pack-chip-heading"
      className={['rounded-lg border border-border bg-surface p-4 shadow-sm', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="rule-pack-chip-heading" className="text-sm font-semibold text-foreground">
              Applied Rule Pack
            </h2>
            <Badge variant="info">
              {ruleRef.packKey} v{ruleRef.version}
            </Badge>
            {isSyntheticTestPack ? <Badge variant="warning">Synthetic TEST_* pack</Badge> : null}
            <Badge variant="neutral">Immutable for this run</Badge>
          </div>
          <p className="text-xs text-foreground-muted">
            Marketplace: <span className="font-medium text-foreground">{ruleRef.marketplace}</span>{' '}
            · Format: <span className="font-medium text-foreground">{ruleRef.format}</span> ·
            Currency: <span className="font-medium text-foreground">{ruleRef.currency}</span>
          </p>
          <p className="text-xs text-foreground-subtle">
            This run is permanently pinned to Rule Pack{' '}
            <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[11px]">
              {ruleRef.packKey}@{ruleRef.version}
            </code>{' '}
            and will not change if newer Rule Packs are published later.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={handleToggleDetails}
          aria-expanded={isExpanded}
        >
          {isExpanded ? 'Hide Rule Pack details' : 'View Rule Pack details'}
        </Button>
      </div>

      {isExpanded ? (
        <div className="mt-4 border-t border-border pt-4">
          {isLoading ? (
            <p role="status" className="text-xs text-foreground-muted">
              Loading Rule Pack metadata...
            </p>
          ) : null}

          {error ? (
            <ErrorBanner message={error.message} correlationId={error.correlationId} />
          ) : null}

          {details ? (
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-foreground-muted">Status at retrieval</dt>
                <dd className="mt-0.5 font-medium text-foreground">{details.status}</dd>
              </div>
              <div>
                <dt className="text-foreground-muted">Effective window</dt>
                <dd className="mt-0.5 font-medium text-foreground">
                  {details.effectiveFrom} → {details.effectiveTo ?? 'Open'}
                </dd>
              </div>
              <div>
                <dt className="text-foreground-muted">Source reference</dt>
                <dd className="mt-0.5 font-medium text-foreground">{details.sourceRef}</dd>
              </div>
              <div>
                <dt className="text-foreground-muted">Source retrieved</dt>
                <dd className="mt-0.5 font-medium text-foreground">{details.sourceRetrievedAt}</dd>
              </div>
              <div className="sm:col-span-2 lg:col-span-4">
                <dt className="text-foreground-muted">Content hash</dt>
                <dd className="mt-0.5 break-all font-mono text-[11px] text-foreground">
                  {details.contentHash}
                </dd>
              </div>
            </dl>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
