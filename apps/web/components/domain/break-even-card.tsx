import type { BreakEvenUnreachableReason } from '@nimphy/calc-engine';
import { Badge } from '@/components/ui/badge';
import { Callout } from '@/components/ui/callout';
import type { BreakEvenResultClientDto } from '@/lib/calculations/shared-validation';
import { formatMoneyDisplay } from '@/lib/forms/money';

export interface BreakEvenCardProps {
  readonly breakEven: BreakEvenResultClientDto;
  readonly className?: string;
}

const UNREACHABLE_EXPLANATIONS: Readonly<
  Record<BreakEvenUnreachableReason, { readonly label: string; readonly detail: string }>
> = {
  ZERO_CONTRIBUTION: {
    label: 'Zero unit contribution',
    detail:
      'Each unit sold yields zero net contribution after royalties and applicable costs, so fixed costs cannot be recovered at any sales volume.',
  },
  NEGATIVE_CONTRIBUTION: {
    label: 'Negative unit contribution',
    detail:
      'Each unit sold produces a negative net contribution, meaning additional sales increase the net loss rather than recovering fixed costs.',
  },
};

export function BreakEvenCard({ breakEven, className = '' }: BreakEvenCardProps) {
  const currency = breakEven.fixedCost.currency;
  const formattedFixedCost = formatMoneyDisplay(breakEven.fixedCost.amountMinor, currency);
  const formattedUnitContribution =
    breakEven.unitContributionMinor !== null
      ? formatMoneyDisplay(breakEven.unitContributionMinor, currency)
      : '—';

  return (
    <section
      aria-labelledby="break-even-heading"
      className={['space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="break-even-heading" className="text-lg font-semibold text-foreground">
            Break-Even Analysis
          </h2>
          <p className="text-xs text-foreground-muted">
            Whole-unit sales threshold required to recover declared fixed costs.
          </p>
        </div>
        <Badge variant={breakEven.reachable ? 'success' : 'warning'}>
          {breakEven.reachable ? 'Reachable' : 'Unreachable'}
        </Badge>
      </div>

      {breakEven.reachable ? (
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-md border border-border bg-surface-subtle p-4">
            <dt className="text-xs font-medium text-foreground-muted">Break-even units</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
              {breakEven.units.toLocaleString('en-US')}
            </dd>
          </div>
          <div className="rounded-md border border-border bg-surface-subtle p-4">
            <dt className="text-xs font-medium text-foreground-muted">Break-even revenue</dt>
            <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
              {formatMoneyDisplay(breakEven.revenue.amountMinor, breakEven.revenue.currency)}
            </dd>
          </div>
          <div className="rounded-md border border-border bg-surface-subtle p-4">
            <dt className="text-xs font-medium text-foreground-muted">Fixed cost</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {formattedFixedCost}
            </dd>
          </div>
          <div className="rounded-md border border-border bg-surface-subtle p-4">
            <dt className="text-xs font-medium text-foreground-muted">Unit contribution</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
              {formattedUnitContribution}
            </dd>
          </div>
        </dl>
      ) : (
        <div className="space-y-4">
          <Callout
            variant="warning"
            title={`Break-even unavailable (${breakEven.unreachableReason})`}
          >
            <p className="text-sm font-medium">
              {UNREACHABLE_EXPLANATIONS[breakEven.unreachableReason].label}
            </p>
            <p className="mt-1 text-xs">
              {UNREACHABLE_EXPLANATIONS[breakEven.unreachableReason].detail}
            </p>
          </Callout>

          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-md border border-border bg-surface-subtle p-4">
              <dt className="text-xs font-medium text-foreground-muted">Fixed cost</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {formattedFixedCost}
              </dd>
            </div>
            <div className="rounded-md border border-border bg-surface-subtle p-4">
              <dt className="text-xs font-medium text-foreground-muted">Unit contribution</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-foreground">
                {formattedUnitContribution}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </section>
  );
}
