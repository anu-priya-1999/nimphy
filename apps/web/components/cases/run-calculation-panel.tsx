'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { SensitivityDriver, SensitivityDriverConfig } from '@nimphy/calc-engine';
import type { CurrencyCode } from '@nimphy/domain';
import { ApiClientError, runCalculationApi } from '@/lib/api/client';
import {
  mapCalculationApiErrorMessage,
  validateRunCalculationRequestBody,
} from '@/lib/calculations/shared-validation';
import { parseLocalizedMoney } from '@/lib/forms/money';
import { ErrorBanner } from '@/components/states/error-banner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Callout } from '@/components/ui/callout';
import { Field } from '@/components/ui/field';
import { MoneyInput } from '@/components/ui/money-input';
import { PercentInput } from '@/components/ui/percent-input';

export interface RunCalculationPanelProps {
  readonly caseId: string;
  readonly revisionNo: number | null;
  readonly currency: CurrencyCode;
  readonly hasUnsavedChanges?: boolean;
}

interface DriverToggleState {
  readonly enabled: boolean;
  readonly valueText: string;
}

export function RunCalculationPanel({
  caseId,
  revisionNo,
  currency,
  hasUnsavedChanges = false,
}: RunCalculationPanelProps) {
  const router = useRouter();
  const [drivers, setDrivers] = useState<Record<SensitivityDriver, DriverToggleState>>({
    units: { enabled: true, valueText: '100' },
    listPriceMinor: { enabled: false, valueText: currency === 'JPY' ? '100' : '2.00' },
    costVariancePercent: { enabled: false, valueText: '5' },
  });
  const [validationError, setValidationError] = useState<string | null>(null);
  const [driverErrors, setDriverErrors] = useState<Partial<Record<SensitivityDriver, string>>>({});
  const [serverError, setServerError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  function updateDriver(driver: SensitivityDriver, patch: Partial<DriverToggleState>) {
    setDrivers((prev) => ({
      ...prev,
      [driver]: { ...prev[driver], ...patch },
    }));
    setValidationError(null);
    setDriverErrors((prev) => {
      if (!prev[driver]) return prev;
      const next = { ...prev };
      delete next[driver];
      return next;
    });
  }

  async function handleRunCalculation() {
    if (revisionNo === null || isRunning) {
      return;
    }

    setValidationError(null);
    setDriverErrors({});
    setServerError(null);

    const configs: SensitivityDriverConfig[] = [];
    const nextDriverErrors: Partial<Record<SensitivityDriver, string>> = {};

    if (drivers.units.enabled) {
      const trimmed = drivers.units.valueText.trim();
      if (!/^\d+$/.test(trimmed)) {
        nextDriverErrors.units = 'Enter a positive whole number of units.';
      } else {
        const parsed = Number(trimmed);
        if (!Number.isSafeInteger(parsed) || parsed <= 0) {
          nextDriverErrors.units = 'Units perturbation must be a positive integer.';
        } else {
          configs.push({ driver: 'units', perturbation: parsed });
        }
      }
    }

    if (drivers.listPriceMinor.enabled) {
      const parsed = parseLocalizedMoney(drivers.listPriceMinor.valueText, currency, {
        allowZero: false,
      });
      if (!parsed.ok) {
        nextDriverErrors.listPriceMinor = parsed.error;
      } else {
        configs.push({ driver: 'listPriceMinor', perturbation: parsed.amountMinor });
      }
    }

    if (drivers.costVariancePercent.enabled) {
      const trimmed = drivers.costVariancePercent.valueText.trim();
      configs.push({ driver: 'costVariancePercent', perturbation: trimmed });
    }

    if (Object.keys(nextDriverErrors).length > 0) {
      setDriverErrors(nextDriverErrors);
      return;
    }

    if (configs.length === 0) {
      setValidationError('Select between 1 and 3 sensitivity drivers before running.');
      return;
    }

    const validated = validateRunCalculationRequestBody({ sensitivityDrivers: configs });
    if (!validated.ok) {
      const first = validated.issues[0];
      if (first?.path.includes('costVariancePercent') || drivers.costVariancePercent.enabled) {
        // Map any costVariancePercent issue directly if present
        const cvIndex = configs.findIndex((c) => c.driver === 'costVariancePercent');
        const cvIssue =
          cvIndex >= 0
            ? validated.issues.find((i) => i.path.startsWith(`sensitivityDrivers[${cvIndex}]`))
            : undefined;
        if (cvIssue) {
          setDriverErrors({ costVariancePercent: cvIssue.message });
          return;
        }
      }
      setValidationError(first?.message ?? 'Invalid sensitivity driver configuration.');
      return;
    }

    setIsRunning(true);
    try {
      const run = await runCalculationApi(caseId, revisionNo, validated.data);
      router.push(`/cases/${encodeURIComponent(caseId)}/runs/${encodeURIComponent(run.runId)}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError({
          message: mapCalculationApiErrorMessage(err.code, err.message),
          correlationId: err.correlationId,
        });
      } else {
        setServerError({
          message: 'Unable to run calculation. Please try again.',
        });
      }
    } finally {
      setIsRunning(false);
    }
  }

  return (
    <section
      aria-labelledby="section-run-calculation"
      className="space-y-5 rounded-lg border border-border bg-surface p-6 shadow-sm"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="section-run-calculation" className="text-lg font-semibold text-foreground">
            Run Calculation &amp; Sensitivity
          </h2>
          <p className="mt-1 text-xs text-foreground-muted">
            Select 1 to 3 sensitivity drivers and perturbations to evaluate against your saved
            revision.
          </p>
        </div>
        {revisionNo !== null ? (
          <Badge variant="info">Target: Revision #{revisionNo}</Badge>
        ) : (
          <Badge variant="neutral">No saved revision</Badge>
        )}
      </div>

      {revisionNo === null ? (
        <Callout variant="info" title="Save a revision first">
          Save your case inputs above before running the calculation engine.
        </Callout>
      ) : null}

      {revisionNo !== null && hasUnsavedChanges ? (
        <Callout variant="warning" title="Unsaved input edits">
          You have unsaved changes in the form above. Running a calculation now will evaluate saved
          Revision #{revisionNo}; save a new revision first if you want your latest edits included.
        </Callout>
      ) : null}

      {serverError ? (
        <ErrorBanner message={serverError.message} correlationId={serverError.correlationId} />
      ) : null}

      {validationError ? (
        <div
          role="alert"
          className="rounded-md border border-danger-border bg-danger-bg px-4 py-3 text-xs text-danger-fg"
        >
          {validationError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Units driver */}
        <div className="space-y-3 rounded-md border border-border bg-surface-subtle p-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={drivers.units.enabled}
              disabled={isRunning}
              onChange={(e) => updateDriver('units', { enabled: e.target.checked })}
              className="h-4 w-4 rounded border-border-strong text-primary focus:ring-2 focus:ring-ring"
            />
            <span>Units sold perturbation</span>
          </label>
          <Field
            id="sensitivity-units-perturbation"
            label="Volume perturbation (± units)"
            description="Positive whole number of units."
            error={driverErrors.units}
          >
            {(controlProps) => (
              <input
                {...controlProps}
                type="text"
                inputMode="numeric"
                disabled={!drivers.units.enabled || isRunning}
                value={drivers.units.valueText}
                placeholder="e.g., 100"
                onChange={(e) => updateDriver('units', { valueText: e.target.value })}
                className={[
                  'h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
                  'placeholder:text-foreground-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
                  driverErrors.units ? 'border-danger-solid' : 'border-border-strong',
                  !drivers.units.enabled || isRunning
                    ? 'bg-surface-muted opacity-60 cursor-not-allowed'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
            )}
          </Field>
        </div>

        {/* List price driver */}
        <div className="space-y-3 rounded-md border border-border bg-surface-subtle p-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={drivers.listPriceMinor.enabled}
              disabled={isRunning}
              onChange={(e) => updateDriver('listPriceMinor', { enabled: e.target.checked })}
              className="h-4 w-4 rounded border-border-strong text-primary focus:ring-2 focus:ring-ring"
            />
            <span>List price perturbation</span>
          </label>
          <Field
            id="sensitivity-list-price-perturbation"
            label={`Price perturbation (± ${currency})`}
            description="Positive amount in case currency."
            error={driverErrors.listPriceMinor}
          >
            {(controlProps) => (
              <MoneyInput
                {...controlProps}
                currencyCode={currency}
                disabled={!drivers.listPriceMinor.enabled || isRunning}
                invalid={Boolean(driverErrors.listPriceMinor)}
                value={drivers.listPriceMinor.valueText}
                placeholder={currency === 'JPY' ? '100' : '2.00'}
                onChange={(e) => updateDriver('listPriceMinor', { valueText: e.target.value })}
              />
            )}
          </Field>
        </div>

        {/* Cost variance percent driver */}
        <div className="space-y-3 rounded-md border border-border bg-surface-subtle p-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={drivers.costVariancePercent.enabled}
              disabled={isRunning}
              onChange={(e) => updateDriver('costVariancePercent', { enabled: e.target.checked })}
              className="h-4 w-4 rounded border-border-strong text-primary focus:ring-2 focus:ring-ring"
            />
            <span>Cost variance % perturbation</span>
          </label>
          <Field
            id="sensitivity-cost-variance-perturbation"
            label="Cost variance perturbation (± pp)"
            description="Positive percentage points (e.g., 5 or 2.5)."
            error={driverErrors.costVariancePercent}
          >
            {(controlProps) => (
              <PercentInput
                {...controlProps}
                disabled={!drivers.costVariancePercent.enabled || isRunning}
                invalid={Boolean(driverErrors.costVariancePercent)}
                value={drivers.costVariancePercent.valueText}
                placeholder="5"
                onChange={(e) => updateDriver('costVariancePercent', { valueText: e.target.value })}
              />
            )}
          </Field>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <Button
          type="button"
          onClick={handleRunCalculation}
          disabled={revisionNo === null || isRunning}
          loading={isRunning}
        >
          {isRunning ? 'Running calculation...' : 'Run calculation'}
        </Button>
      </div>
    </section>
  );
}
