import type { SensitivityDriver } from '@nimphy/calc-engine';
import type { CurrencyCode } from '@nimphy/domain';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type {
  SensitivityRankedDriverClientDto,
  SensitivityResultClientDto,
} from '@/lib/calculations/shared-validation';
import { formatMoneyDisplay } from '@/lib/forms/money';

export interface SensitivityChartProps {
  readonly sensitivity: SensitivityResultClientDto;
  readonly className?: string;
}

const DRIVER_LABELS: Readonly<Record<SensitivityDriver, string>> = {
  units: 'Units sold',
  listPriceMinor: 'List price',
  costVariancePercent: 'Cost variance %',
};

function formatDriverValue(
  driver: SensitivityDriver,
  value: number | string,
  currency: CurrencyCode,
): string {
  if (driver === 'units') {
    return typeof value === 'number' ? `${value.toLocaleString('en-US')} units` : `${value} units`;
  }
  if (driver === 'listPriceMinor') {
    return typeof value === 'number' ? formatMoneyDisplay(value, currency) : String(value);
  }
  return `${value}%`;
}

function formatPerturbation(
  driver: SensitivityDriver,
  perturbation: number | string,
  currency: CurrencyCode,
): string {
  if (driver === 'units') {
    return typeof perturbation === 'number'
      ? `±${perturbation.toLocaleString('en-US')} units`
      : `±${perturbation} units`;
  }
  if (driver === 'listPriceMinor') {
    return typeof perturbation === 'number'
      ? `±${formatMoneyDisplay(perturbation, currency)}`
      : `±${perturbation}`;
  }
  return `±${perturbation} pp`;
}

function formatSignedMoney(amountMinor: number, currency: CurrencyCode): string {
  const formatted = formatMoneyDisplay(amountMinor, currency);
  return amountMinor > 0 ? `+${formatted}` : formatted;
}

function computeBarWidthPercent(deltaMinor: number, maxAbsMinor: number): number {
  if (maxAbsMinor <= 0) {
    return 0;
  }
  const ratio = Math.min(1, Math.abs(deltaMinor) / maxAbsMinor);
  return Math.round(ratio * 100);
}

export function SensitivityChart({ sensitivity, className = '' }: SensitivityChartProps) {
  const { rankedDrivers, rankingMetric } = sensitivity;

  let maxAbsDeltaMinor = 0;
  for (const item of rankedDrivers) {
    const absLower = Math.abs(item.deltaLower.amountMinor);
    const absUpper = Math.abs(item.deltaUpper.amountMinor);
    if (absLower > maxAbsDeltaMinor) maxAbsDeltaMinor = absLower;
    if (absUpper > maxAbsDeltaMinor) maxAbsDeltaMinor = absUpper;
  }

  return (
    <section
      aria-labelledby="sensitivity-heading"
      className={['space-y-5 rounded-lg border border-border bg-surface p-6 shadow-sm', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="sensitivity-heading" className="text-lg font-semibold text-foreground">
            Sensitivity Analysis
          </h2>
          <p className="text-xs text-foreground-muted">
            Ranked by impact on{' '}
            <span className="font-medium text-foreground">
              {rankingMetric === 'total_net_contribution'
                ? 'Total net contribution'
                : rankingMetric}
            </span>{' '}
            relative to the Base scenario.
          </p>
        </div>
        <Badge variant="info">{rankedDrivers.length} declared drivers</Badge>
      </div>

      {/* Diverging impact bars (lightweight SVG/CSS visualization) */}
      <div
        role="img"
        aria-label={`Sensitivity impact chart ranking ${rankedDrivers
          .map((d) => `#${d.rank} ${DRIVER_LABELS[d.driver]}`)
          .join(', ')}`}
        className="space-y-4 rounded-md border border-border bg-surface-subtle p-4"
      >
        {rankedDrivers.map((item: SensitivityRankedDriverClientDto) => {
          const currency = item.baselineNetContribution.currency;
          const lowerWidth = computeBarWidthPercent(item.deltaLower.amountMinor, maxAbsDeltaMinor);
          const upperWidth = computeBarWidthPercent(item.deltaUpper.amountMinor, maxAbsDeltaMinor);

          const lowerIsNegative = item.deltaLower.amountMinor < 0;
          const upperIsNegative = item.deltaUpper.amountMinor < 0;

          return (
            <div key={item.driver} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="neutral">#{item.rank}</Badge>
                  <span className="font-semibold text-foreground">
                    {DRIVER_LABELS[item.driver]}
                  </span>
                  <span className="text-foreground-muted">
                    ({formatPerturbation(item.driver, item.perturbation, currency)})
                  </span>
                </div>
                <span className="font-medium tabular-nums text-foreground">
                  Impact score: {formatMoneyDisplay(item.impactScore.amountMinor, currency)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-foreground-muted">
                    <span>Lower ({formatDriverValue(item.driver, item.lowerValue, currency)})</span>
                    <span className="tabular-nums font-medium text-foreground">
                      {formatSignedMoney(item.deltaLower.amountMinor, item.deltaLower.currency)}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 8"
                    className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted"
                    aria-hidden="true"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={lowerWidth}
                      height="8"
                      rx="4"
                      className={lowerIsNegative ? 'fill-danger-solid' : 'fill-success-solid'}
                    />
                  </svg>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-foreground-muted">
                    <span>Upper ({formatDriverValue(item.driver, item.upperValue, currency)})</span>
                    <span className="tabular-nums font-medium text-foreground">
                      {formatSignedMoney(item.deltaUpper.amountMinor, item.deltaUpper.currency)}
                    </span>
                  </div>
                  <svg
                    viewBox="0 0 100 8"
                    className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted"
                    aria-hidden="true"
                  >
                    <rect
                      x="0"
                      y="0"
                      width={upperWidth}
                      height="8"
                      rx="4"
                      className={upperIsNegative ? 'fill-danger-solid' : 'fill-success-solid'}
                    />
                  </svg>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Accessible table alternative */}
      <Table>
        <TableCaption>
          Sensitivity analysis table showing server-ranked drivers, perturbations,
          baseline/lower/upper values, net contribution deltas, and impact scores.
        </TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Rank</TableHead>
            <TableHead>Driver</TableHead>
            <TableHead>Perturbation</TableHead>
            <TableHead>Baseline</TableHead>
            <TableHead>Lower net contribution (Δ)</TableHead>
            <TableHead>Upper net contribution (Δ)</TableHead>
            <TableHead className="text-right">Impact score</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rankedDrivers.map((item) => {
            const currency = item.baselineNetContribution.currency;
            return (
              <TableRow key={item.driver}>
                <TableCell className="font-semibold tabular-nums">#{item.rank}</TableCell>
                <TableHead scope="row" className="font-semibold text-foreground">
                  {DRIVER_LABELS[item.driver]}
                </TableHead>
                <TableCell className="tabular-nums">
                  {formatPerturbation(item.driver, item.perturbation, currency)}
                </TableCell>
                <TableCell className="tabular-nums">
                  <div>{formatDriverValue(item.driver, item.baselineValue, currency)}</div>
                  <div className="text-xs text-foreground-muted">
                    Net: {formatMoneyDisplay(item.baselineNetContribution.amountMinor, currency)}
                  </div>
                </TableCell>
                <TableCell className="tabular-nums">
                  <div>
                    {formatMoneyDisplay(
                      item.lowerNetContribution.amountMinor,
                      item.lowerNetContribution.currency,
                    )}
                  </div>
                  <div className="text-xs text-foreground-muted">
                    {formatDriverValue(item.driver, item.lowerValue, currency)} (
                    {formatSignedMoney(item.deltaLower.amountMinor, item.deltaLower.currency)})
                  </div>
                </TableCell>
                <TableCell className="tabular-nums">
                  <div>
                    {formatMoneyDisplay(
                      item.upperNetContribution.amountMinor,
                      item.upperNetContribution.currency,
                    )}
                  </div>
                  <div className="text-xs text-foreground-muted">
                    {formatDriverValue(item.driver, item.upperValue, currency)} (
                    {formatSignedMoney(item.deltaUpper.amountMinor, item.deltaUpper.currency)})
                  </div>
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {formatMoneyDisplay(item.impactScore.amountMinor, item.impactScore.currency)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </section>
  );
}
