'use client';

import { useState } from 'react';
import { SCENARIO_NAMES, type ScenarioName } from '@nimphy/domain';
import { Badge } from '@/components/ui/badge';
import { Callout } from '@/components/ui/callout';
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
  ScenarioResultClientDto,
  ScenariosResultClientDto,
} from '@/lib/calculations/shared-validation';
import { formatMoneyDisplay } from '@/lib/forms/money';

export interface ScenarioTableProps {
  readonly scenarios: ScenariosResultClientDto;
  readonly className?: string;
}

const SCENARIO_LABELS: Readonly<Record<ScenarioName, string>> = {
  low: 'Low',
  base: 'Base',
  high: 'High',
};

function formatScenarioMoney(money: {
  readonly amountMinor: number;
  readonly currency: ScenarioResultClientDto['revenue']['currency'];
}): string {
  return formatMoneyDisplay(money.amountMinor, money.currency);
}

export function ScenarioTable({ scenarios, className = '' }: ScenarioTableProps) {
  const [activeTab, setActiveTab] = useState<ScenarioName>('base');
  const rows: readonly ScenarioResultClientDto[] = [scenarios.low, scenarios.base, scenarios.high];
  const activeScenario = scenarios[activeTab];

  const { ordering } = scenarios;
  const allMonotonic =
    ordering.areInputsMonotonicallyOrdered &&
    ordering.areTotalsMonotonicallyOrdered &&
    ordering.netContributionOrderingSatisfied &&
    ordering.revenueOrderingSatisfied;

  return (
    <section
      aria-labelledby="scenario-results-heading"
      className={['space-y-4', className].filter(Boolean).join(' ')}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="scenario-results-heading" className="text-lg font-semibold text-foreground">
            Scenario Results
          </h2>
          <p className="text-xs text-foreground-muted">
            Persisted Low, Base, and High totals computed by the deterministic calculation engine.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={allMonotonic ? 'success' : 'warning'}>
            {allMonotonic ? 'Monotonic ordering verified' : 'Non-monotonic ordering'}
          </Badge>
        </div>
      </div>

      {!allMonotonic ? (
        <Callout variant="warning" title="Scenario ordering note">
          <ul className="list-disc space-y-1 pl-4 text-xs">
            {!ordering.areInputsMonotonicallyOrdered ? (
              <li>Scenario inputs are not monotonically ordered from Low to High.</li>
            ) : null}
            {!ordering.revenueOrderingSatisfied ? (
              <li>Total revenue does not increase monotonically from Low to High.</li>
            ) : null}
            {!ordering.netContributionOrderingSatisfied ? (
              <li>Net contribution does not increase monotonically from Low to High.</li>
            ) : null}
          </ul>
        </Callout>
      ) : null}

      {/* Mobile responsive tab view (< md) */}
      <div className="space-y-3 md:hidden">
        <div
          role="tablist"
          aria-label="Scenario selector"
          className="grid grid-cols-3 gap-1 rounded-md border border-border bg-surface-subtle p-1"
        >
          {SCENARIO_NAMES.map((name) => {
            const isSelected = activeTab === name;
            return (
              <button
                key={name}
                type="button"
                role="tab"
                id={`scenario-tab-${name}`}
                aria-selected={isSelected}
                aria-controls={`scenario-panel-${name}`}
                onClick={() => setActiveTab(name)}
                className={[
                  'rounded-sm px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isSelected
                    ? 'bg-surface text-foreground shadow-sm'
                    : 'text-foreground-muted hover:text-foreground',
                ].join(' ')}
              >
                {SCENARIO_LABELS[name]}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`scenario-panel-${activeTab}`}
          aria-labelledby={`scenario-tab-${activeTab}`}
          className="rounded-lg border border-border bg-surface p-4 shadow-sm"
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">
              {SCENARIO_LABELS[activeTab]} scenario
            </h3>
            <Badge variant={activeTab === 'base' ? 'info' : 'neutral'}>
              {SCENARIO_LABELS[activeTab]}
            </Badge>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-foreground-muted">Units</dt>
              <dd className="font-medium text-foreground">
                {activeScenario.units.toLocaleString('en-US')}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-foreground-muted">List price</dt>
              <dd className="font-medium text-foreground">
                {formatScenarioMoney(activeScenario.listPrice)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-foreground-muted">Revenue</dt>
              <dd className="font-medium text-foreground">
                {formatScenarioMoney(activeScenario.revenue)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-foreground-muted">Gross royalty</dt>
              <dd className="font-medium text-foreground">
                {formatScenarioMoney(activeScenario.grossRoyalty)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-foreground-muted">Applicable cost</dt>
              <dd className="font-medium text-foreground">
                {formatScenarioMoney(activeScenario.applicableCost)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-foreground-muted">Net contribution</dt>
              <dd className="font-semibold text-foreground">
                {formatScenarioMoney(activeScenario.netContribution)}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Desktop accessible table (>= md) */}
      <div className="hidden md:block">
        <Table>
          <TableCaption>
            Low, Base, and High scenario totals including units, list price, revenue, gross royalty,
            applicable cost, and net contribution.
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Scenario</TableHead>
              <TableHead className="text-right">Units</TableHead>
              <TableHead className="text-right">List price</TableHead>
              <TableHead className="text-right">Revenue</TableHead>
              <TableHead className="text-right">Gross royalty</TableHead>
              <TableHead className="text-right">Applicable cost</TableHead>
              <TableHead className="text-right">Net contribution</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.scenarioName}>
                <TableHead scope="row" className="font-semibold text-foreground">
                  <span className="inline-flex items-center gap-2">
                    <span>{SCENARIO_LABELS[row.scenarioName]}</span>
                    {row.scenarioName === 'base' ? <Badge variant="info">Base</Badge> : null}
                  </span>
                </TableHead>
                <TableCell className="text-right tabular-nums">
                  {row.units.toLocaleString('en-US')}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatScenarioMoney(row.listPrice)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatScenarioMoney(row.revenue)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatScenarioMoney(row.grossRoyalty)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatScenarioMoney(row.applicableCost)}
                </TableCell>
                <TableCell className="text-right font-semibold tabular-nums">
                  {formatScenarioMoney(row.netContribution)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
