'use client';

import Link from 'next/link';
import { useReducer, useRef, useState, type FormEvent } from 'react';
import {
  BOOK_FORMATS,
  CURRENCY_METADATA,
  PROVENANCE_DESCRIPTIONS,
  PROVENANCE_VALUES,
  SCENARIO_NAMES,
  SUPPORTED_CURRENCIES,
  type BookFormat,
  type CurrencyCode,
  type Provenance,
  type ScenarioName,
} from '@nimphy/domain';
import {
  ApiClientError,
  IdempotencyIntentManager,
  saveRevisionApi,
  type RevisionWarningClientDto,
} from '@/lib/api/client';
import type { FieldValidationIssue } from '@/lib/cases/shared-validation';
import { DisclaimerBanner, ProvenanceBadge } from '@/components/domain';
import { ErrorBanner } from '@/components/states';
import { Badge, Button, Callout, Field, MoneyInput, PercentInput, Select } from '@/components/ui';
import {
  buildAndValidateSaveRevisionPayload,
  caseInputsReducer,
  createInitialCaseInputsState,
  isCaseInputsDirty,
  PROVENANCE_LABELS,
} from './case-inputs-state';
import { RunCalculationPanel } from './run-calculation-panel';

export interface CaseInputsFormProps {
  readonly caseId: string;
  readonly caseTitle: string;
  readonly caseStatus: 'active' | 'archived' | 'pending_deletion';
  readonly initialRevision: {
    readonly revisionNo: number;
    readonly inputsSchemaVersion?: number;
    readonly inputsHash: string;
    readonly createdAt: string;
    readonly inputs: Record<string, unknown>;
  } | null;
}

const FORMAT_LABELS: Readonly<Record<BookFormat, string>> = {
  ebook: 'eBook',
  paperback: 'Paperback',
  hardcover: 'Hardcover',
};

const SCENARIO_LABELS: Readonly<Record<ScenarioName, string>> = {
  low: 'Low scenario',
  base: 'Base scenario',
  high: 'High scenario',
};

const PROVENANCE_OPTIONS = PROVENANCE_VALUES.map((value) => ({
  value,
  label: PROVENANCE_LABELS[value],
}));

const CURRENCY_OPTIONS = SUPPORTED_CURRENCIES.map((code) => ({
  value: code,
  label: `${code} — ${CURRENCY_METADATA[code].name}`,
}));

const FORMAT_OPTIONS = BOOK_FORMATS.map((fmt) => ({
  value: fmt,
  label: FORMAT_LABELS[fmt],
}));

function fieldIdForPath(path: string): string {
  return `field-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function CaseInputsForm({
  caseId,
  caseTitle,
  caseStatus,
  initialRevision,
}: CaseInputsFormProps) {
  const [state, dispatch] = useReducer(
    caseInputsReducer,
    initialRevision,
    (rev) => createInitialCaseInputsState(rev?.inputs ?? null, undefined, rev?.inputsSchemaVersion),
  );

  const [revisionMeta, setRevisionMeta] = useState<{
    readonly revisionNo: number;
    readonly inputsHash: string;
  } | null>(
    initialRevision
      ? { revisionNo: initialRevision.revisionNo, inputsHash: initialRevision.inputsHash }
      : null,
  );
  const [warnings, setWarnings] = useState<readonly RevisionWarningClientDto[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [fieldIssues, setFieldIssues] = useState<readonly FieldValidationIssue[]>([]);
  const [serverError, setServerError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const errorSummaryRef = useRef<HTMLDivElement | null>(null);
  const idempotencyRef = useRef<IdempotencyIntentManager | null>(null);

  function getIdempotencyManager(): IdempotencyIntentManager {
    if (idempotencyRef.current === null) {
      idempotencyRef.current = new IdempotencyIntentManager();
    }
    return idempotencyRef.current;
  }

  const issueByPath = new Map<string, string>();
  for (const issue of fieldIssues) {
    if (!issueByPath.has(issue.path)) {
      issueByPath.set(issue.path, issue.message);
    }
  }

  function clearPathIssue(path: string) {
    if (issueByPath.has(path)) {
      setFieldIssues((prev) => prev.filter((item) => item.path !== path));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setServerError(null);
    setJustSaved(false);

    const validated = buildAndValidateSaveRevisionPayload(state);
    if (!validated.ok) {
      setFieldIssues(validated.issues);
      requestAnimationFrame(() => {
        errorSummaryRef.current?.focus();
      });
      return;
    }

    setFieldIssues([]);
    setIsSubmitting(true);

    try {
      const idempotency = getIdempotencyManager();
      const idempotencyKey = idempotency.getKeyForPayload(validated.payload);
      const saved = await saveRevisionApi(caseId, validated.payload, { idempotencyKey });
      idempotency.reset();
      dispatch({ type: 'SYNC_SAVED_BASELINES', savedInputs: validated.payload.inputs });
      setRevisionMeta({ revisionNo: saved.revisionNo, inputsHash: saved.inputsHash });
      setWarnings(saved.warnings);
      setJustSaved(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fieldErrors.length > 0) {
          setFieldIssues(err.fieldErrors);
          requestAnimationFrame(() => {
            errorSummaryRef.current?.focus();
          });
        }
        setServerError({
          message: err.message,
          correlationId: err.correlationId,
        });
      } else {
        setServerError({
          message: 'Unable to save revision. Please try again.',
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass = (hasError: boolean, disabled = false) =>
    [
      'h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
      'placeholder:text-foreground-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
      hasError ? 'border-danger-solid' : 'border-border-strong',
      disabled ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
    ]
      .filter(Boolean)
      .join(' ');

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
              href={`/cases/${caseId}/evidence`}
              className="text-xs font-medium text-foreground-muted hover:text-foreground hover:underline"
            >
              Evidence
            </Link>
            <Badge variant={caseStatus === 'active' ? 'success' : 'neutral'}>{caseStatus}</Badge>
            {revisionMeta ? (
              <Badge variant="info">Revision #{revisionMeta.revisionNo}</Badge>
            ) : (
              <Badge variant="neutral">No saved revision yet</Badge>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {caseTitle}
          </h1>
          <p className="mt-1 text-sm text-foreground-muted">
            Saving creates a new immutable revision. Existing revisions are never overwritten.
          </p>
        </div>
      </div>

      <DisclaimerBanner />

      {serverError ? (
        <ErrorBanner message={serverError.message} correlationId={serverError.correlationId} />
      ) : null}

      {fieldIssues.length > 0 ? (
        <div
          ref={errorSummaryRef}
          tabIndex={-1}
          role="alert"
          aria-labelledby="input-error-summary-title"
          className="rounded-lg border border-danger-border bg-danger-bg p-4 text-sm text-danger-fg focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <h2 id="input-error-summary-title" className="font-semibold">
            Please fix {fieldIssues.length} validation{' '}
            {fieldIssues.length === 1 ? 'issue' : 'issues'} before saving:
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {fieldIssues.map((issue) => (
              <li key={`${issue.path}:${issue.message}`}>
                <a
                  href={`#${fieldIdForPath(issue.path)}`}
                  className="underline underline-offset-2 hover:opacity-80"
                >
                  {issue.path}: {issue.message}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {justSaved && revisionMeta ? (
        <Callout
          variant="success"
          role="status"
          title={`Saved Revision #${revisionMeta.revisionNo}`}
        >
          <p>
            Immutable revision created (hash:{' '}
            <code className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-xs">
              {revisionMeta.inputsHash}
            </code>
            ).
          </p>
        </Callout>
      ) : null}

      {warnings.length > 0 ? (
        <Callout variant="warning" role="status" title="Missing evidence warnings">
          <ul className="list-disc space-y-1 pl-5">
            {warnings.map((warning) => (
              <li key={`${warning.code}:${warning.fieldPath}`}>
                <span className="font-medium">{warning.fieldPath}</span>: {warning.message}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        {/* Section 1: Case and concept */}
        <section
          aria-labelledby="section-case-concept"
          className="space-y-5 rounded-lg border border-border bg-surface p-6 shadow-sm"
        >
          <h2 id="section-case-concept" className="text-lg font-semibold text-foreground">
            Book &amp; Marketplace Details
          </h2>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field
              id={fieldIdForPath('inputs.marketplace')}
              label="Marketplace"
              description="Free-text marketplace identifier (max 100 characters)."
              error={issueByPath.get('inputs.marketplace')}
              required
            >
              {(controlProps) => (
                <input
                  {...controlProps}
                  type="text"
                  maxLength={100}
                  disabled={isSubmitting}
                  value={state.marketplace}
                  placeholder="e.g., Amazon KDP US"
                  onChange={(e) => {
                    dispatch({ type: 'SET_FIELD', field: 'marketplace', value: e.target.value });
                    clearPathIssue('inputs.marketplace');
                  }}
                  className={inputClass(
                    Boolean(issueByPath.get('inputs.marketplace')),
                    isSubmitting,
                  )}
                />
              )}
            </Field>

            <Select
              id={fieldIdForPath('inputs.format')}
              label="Book format"
              required
              disabled={isSubmitting}
              value={state.format}
              options={FORMAT_OPTIONS}
              error={issueByPath.get('inputs.format')}
              onChange={(e) => {
                dispatch({ type: 'SET_FORMAT', format: e.target.value as BookFormat });
                clearPathIssue('inputs.format');
                clearPathIssue('inputs.pageCount');
                clearPathIssue('inputs.fileSizeMb');
              }}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            {state.format === 'ebook' ? (
              <Field
                id={fieldIdForPath('inputs.fileSizeMb')}
                label="File size (MB)"
                description="Optional positive decimal for eBooks (e.g., 2.5)."
                error={issueByPath.get('inputs.fileSizeMb')}
              >
                {(controlProps) => (
                  <input
                    {...controlProps}
                    type="text"
                    inputMode="decimal"
                    disabled={isSubmitting}
                    value={state.fileSizeMbText}
                    placeholder="e.g., 2.5"
                    onChange={(e) => {
                      dispatch({
                        type: 'SET_FIELD',
                        field: 'fileSizeMbText',
                        value: e.target.value,
                      });
                      clearPathIssue('inputs.fileSizeMb');
                    }}
                    className={inputClass(
                      Boolean(issueByPath.get('inputs.fileSizeMb')),
                      isSubmitting,
                    )}
                  />
                )}
              </Field>
            ) : (
              <Field
                id={fieldIdForPath('inputs.pageCount')}
                label="Page count"
                description="Optional integer between 1 and 10,000 for physical books."
                error={issueByPath.get('inputs.pageCount')}
              >
                {(controlProps) => (
                  <input
                    {...controlProps}
                    type="text"
                    inputMode="numeric"
                    disabled={isSubmitting}
                    value={state.pageCountText}
                    placeholder="e.g., 320"
                    onChange={(e) => {
                      dispatch({
                        type: 'SET_FIELD',
                        field: 'pageCountText',
                        value: e.target.value,
                      });
                      clearPathIssue('inputs.pageCount');
                    }}
                    className={inputClass(
                      Boolean(issueByPath.get('inputs.pageCount')),
                      isSubmitting,
                    )}
                  />
                )}
              </Field>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <Field
              id={fieldIdForPath('inputs.concept.title')}
              label="Book title (optional)"
              error={issueByPath.get('inputs.concept.title')}
            >
              {(controlProps) => (
                <input
                  {...controlProps}
                  type="text"
                  maxLength={200}
                  disabled={isSubmitting}
                  value={state.conceptTitle}
                  onChange={(e) => {
                    dispatch({ type: 'SET_FIELD', field: 'conceptTitle', value: e.target.value });
                    clearPathIssue('inputs.concept.title');
                  }}
                  className={inputClass(
                    Boolean(issueByPath.get('inputs.concept.title')),
                    isSubmitting,
                  )}
                />
              )}
            </Field>

            <Field
              id={fieldIdForPath('inputs.concept.genre')}
              label="Genre (optional)"
              error={issueByPath.get('inputs.concept.genre')}
            >
              {(controlProps) => (
                <input
                  {...controlProps}
                  type="text"
                  maxLength={100}
                  disabled={isSubmitting}
                  value={state.conceptGenre}
                  onChange={(e) => {
                    dispatch({ type: 'SET_FIELD', field: 'conceptGenre', value: e.target.value });
                    clearPathIssue('inputs.concept.genre');
                  }}
                  className={inputClass(
                    Boolean(issueByPath.get('inputs.concept.genre')),
                    isSubmitting,
                  )}
                />
              )}
            </Field>
          </div>

          <Field
            id={fieldIdForPath('inputs.concept.notes')}
            label="Notes (optional)"
            error={issueByPath.get('inputs.concept.notes')}
          >
            {(controlProps) => (
              <textarea
                {...controlProps}
                rows={3}
                maxLength={2000}
                disabled={isSubmitting}
                value={state.conceptNotes}
                onChange={(e) => {
                  dispatch({ type: 'SET_FIELD', field: 'conceptNotes', value: e.target.value });
                  clearPathIssue('inputs.concept.notes');
                }}
                className={[
                  'w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
                  'placeholder:text-foreground-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
                  issueByPath.get('inputs.concept.notes')
                    ? 'border-danger-solid'
                    : 'border-border-strong',
                  isSubmitting ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              />
            )}
          </Field>
        </section>

        {/* Section 2: Financial inputs */}
        <section
          aria-labelledby="section-financial-inputs"
          className="space-y-6 rounded-lg border border-border bg-surface p-6 shadow-sm"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="section-financial-inputs" className="text-lg font-semibold text-foreground">
                Financial Inputs
              </h2>
              <p className="mt-1 text-xs text-foreground-muted">
                All monetary fields in a revision share one currency.
              </p>
            </div>

            <div className="w-full sm:w-64">
              <Select
                id="case-currency"
                label="Currency"
                value={state.currency}
                disabled={isSubmitting}
                options={CURRENCY_OPTIONS}
                onChange={(e) => {
                  dispatch({
                    type: 'CHANGE_CURRENCY',
                    currency: e.target.value as CurrencyCode,
                  });
                }}
              />
            </div>
          </div>

          {state.currencyNotice ? (
            <Callout variant="info" role="status" title="Monetary fields cleared">
              <p>{state.currencyNotice}</p>
            </Callout>
          ) : null}

          {/* List price */}
          <div className="grid grid-cols-1 gap-4 rounded-md border border-border bg-surface-subtle p-4 sm:grid-cols-2">
            <Field
              id={fieldIdForPath('inputs.listPrice.value.amountMinor')}
              label="List price"
              description="Required positive amount."
              error={issueByPath.get('inputs.listPrice.value.amountMinor')}
              required
            >
              {(controlProps) => (
                <MoneyInput
                  {...controlProps}
                  currencyCode={state.currency}
                  disabled={isSubmitting}
                  invalid={Boolean(issueByPath.get('inputs.listPrice.value.amountMinor'))}
                  value={state.listPrice.amountText}
                  placeholder={state.currency === 'JPY' ? '1500' : '14.99'}
                  onChange={(e) => {
                    dispatch({ type: 'SET_LIST_PRICE_AMOUNT', amountText: e.target.value });
                    clearPathIssue('inputs.listPrice.value.amountMinor');
                  }}
                />
              )}
            </Field>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground-muted">Provenance</span>
                <ProvenanceBadge provenance={state.listPrice.provenance} />
              </div>
              <Select
                id={fieldIdForPath('inputs.listPrice.provenance')}
                label="List price provenance"
                description={PROVENANCE_DESCRIPTIONS[state.listPrice.provenance]}
                value={state.listPrice.provenance}
                disabled={isSubmitting}
                options={PROVENANCE_OPTIONS}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_LIST_PRICE_PROVENANCE',
                    provenance: e.target.value as Provenance,
                  })
                }
              />
            </div>
          </div>

          {/* Platform cost override (optional) */}
          <div className="grid grid-cols-1 gap-4 rounded-md border border-border bg-surface-subtle p-4 sm:grid-cols-2">
            <Field
              id={fieldIdForPath('inputs.platformCostOverride.value.amountMinor')}
              label="Platform cost override (optional)"
              description="Replaces the Rule Pack-calculated platform cost when provided. Leave blank to use the Rule Pack rate."
              error={issueByPath.get('inputs.platformCostOverride.value.amountMinor')}
            >
              {(controlProps) => (
                <MoneyInput
                  {...controlProps}
                  currencyCode={state.currency}
                  disabled={isSubmitting}
                  invalid={Boolean(
                    issueByPath.get('inputs.platformCostOverride.value.amountMinor'),
                  )}
                  value={state.platformCostOverride.amountText}
                  placeholder={state.currency === 'JPY' ? '450' : '4.50'}
                  onChange={(e) => {
                    dispatch({
                      type: 'SET_PLATFORM_COST_OVERRIDE_AMOUNT',
                      amountText: e.target.value,
                    });
                    clearPathIssue('inputs.platformCostOverride.value.amountMinor');
                  }}
                />
              )}
            </Field>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-foreground-muted">Provenance</span>
                <ProvenanceBadge provenance={state.platformCostOverride.provenance} />
              </div>
              <Select
                id={fieldIdForPath('inputs.platformCostOverride.provenance')}
                label="Platform cost override provenance"
                description={PROVENANCE_DESCRIPTIONS[state.platformCostOverride.provenance]}
                value={state.platformCostOverride.provenance}
                disabled={isSubmitting}
                options={PROVENANCE_OPTIONS}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_PLATFORM_COST_OVERRIDE_PROVENANCE',
                    provenance: e.target.value as Provenance,
                  })
                }
              />
            </div>
          </div>

          {/* Additional per-unit expenses */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Additional per-unit expenses
                </h3>
                <p className="text-xs text-foreground-muted">
                  Per-unit variable costs (e.g., fulfillment fee, packaging, payment fee) added on
                  top of platform cost. Excluded from platform cost variance.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={isSubmitting || state.additionalUnitCosts.length >= 100}
                onClick={() => dispatch({ type: 'ADD_ADDITIONAL_UNIT_COST' })}
              >
                Add per-unit expense
              </Button>
            </div>

            {state.additionalUnitCosts.length === 0 ? (
              <p className="rounded-md border border-dashed border-border-strong p-4 text-xs text-foreground-muted">
                No additional per-unit expenses added.
              </p>
            ) : (
              <div className="space-y-3">
                {state.additionalUnitCosts.map((row, idx) => {
                  const labelPath = `inputs.additionalUnitCosts[${idx}].label`;
                  const amountPath = `inputs.additionalUnitCosts[${idx}].value.amountMinor`;
                  const provPath = `inputs.additionalUnitCosts[${idx}].provenance`;
                  return (
                    <div
                      key={row.clientId}
                      className="space-y-3 rounded-md border border-border bg-surface-subtle p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground-muted">
                          Per-unit expense #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <ProvenanceBadge provenance={row.provenance} />
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSubmitting}
                            aria-label={`Remove per-unit expense ${idx + 1}${row.label.trim() ? `: ${row.label.trim()}` : ''}`}
                            onClick={() =>
                              dispatch({
                                type: 'REMOVE_ADDITIONAL_UNIT_COST',
                                clientId: row.clientId,
                              })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Field
                          id={fieldIdForPath(labelPath)}
                          label="Label"
                          error={issueByPath.get(labelPath)}
                          required
                        >
                          {(controlProps) => (
                            <input
                              {...controlProps}
                              type="text"
                              maxLength={100}
                              disabled={isSubmitting}
                              value={row.label}
                              placeholder="e.g., Fulfillment fee"
                              onChange={(e) => {
                                dispatch({
                                  type: 'SET_ADDITIONAL_UNIT_COST_LABEL',
                                  clientId: row.clientId,
                                  label: e.target.value,
                                });
                                clearPathIssue(labelPath);
                              }}
                              className={inputClass(
                                Boolean(issueByPath.get(labelPath)),
                                isSubmitting,
                              )}
                            />
                          )}
                        </Field>

                        <Field
                          id={fieldIdForPath(amountPath)}
                          label="Amount"
                          error={issueByPath.get(amountPath)}
                          required
                        >
                          {(controlProps) => (
                            <MoneyInput
                              {...controlProps}
                              currencyCode={state.currency}
                              disabled={isSubmitting}
                              invalid={Boolean(issueByPath.get(amountPath))}
                              value={row.amountText}
                              placeholder={state.currency === 'JPY' ? '150' : '1.50'}
                              onChange={(e) => {
                                dispatch({
                                  type: 'SET_ADDITIONAL_UNIT_COST_AMOUNT',
                                  clientId: row.clientId,
                                  amountText: e.target.value,
                                });
                                clearPathIssue(amountPath);
                              }}
                            />
                          )}
                        </Field>

                        <Select
                          id={fieldIdForPath(provPath)}
                          label="Provenance"
                          value={row.provenance}
                          disabled={isSubmitting}
                          options={PROVENANCE_OPTIONS}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_ADDITIONAL_UNIT_COST_PROVENANCE',
                              clientId: row.clientId,
                              provenance: e.target.value as Provenance,
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Fixed costs */}
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Fixed costs</h3>
                <p className="text-xs text-foreground-muted">
                  One-time costs such as editing, cover design, or marketing. May be empty.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={isSubmitting || state.fixedCosts.length >= 100}
                onClick={() => dispatch({ type: 'ADD_FIXED_COST' })}
              >
                Add fixed cost
              </Button>
            </div>

            {state.fixedCosts.length === 0 ? (
              <p className="rounded-md border border-dashed border-border-strong p-4 text-xs text-foreground-muted">
                No fixed costs added.
              </p>
            ) : (
              <div className="space-y-3">
                {state.fixedCosts.map((row, idx) => {
                  const labelPath = `inputs.fixedCosts[${idx}].label`;
                  const amountPath = `inputs.fixedCosts[${idx}].value.amountMinor`;
                  const provPath = `inputs.fixedCosts[${idx}].provenance`;
                  return (
                    <div
                      key={row.clientId}
                      className="space-y-3 rounded-md border border-border bg-surface-subtle p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground-muted">
                          Fixed cost #{idx + 1}
                        </span>
                        <div className="flex items-center gap-2">
                          <ProvenanceBadge provenance={row.provenance} />
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={isSubmitting}
                            aria-label={`Remove fixed cost ${idx + 1}${row.label.trim() ? `: ${row.label.trim()}` : ''}`}
                            onClick={() =>
                              dispatch({ type: 'REMOVE_FIXED_COST', clientId: row.clientId })
                            }
                          >
                            Remove
                          </Button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Field
                          id={fieldIdForPath(labelPath)}
                          label="Label"
                          error={issueByPath.get(labelPath)}
                          required
                        >
                          {(controlProps) => (
                            <input
                              {...controlProps}
                              type="text"
                              maxLength={100}
                              disabled={isSubmitting}
                              value={row.label}
                              placeholder="e.g., Copyediting"
                              onChange={(e) => {
                                dispatch({
                                  type: 'SET_FIXED_COST_LABEL',
                                  clientId: row.clientId,
                                  label: e.target.value,
                                });
                                clearPathIssue(labelPath);
                              }}
                              className={inputClass(
                                Boolean(issueByPath.get(labelPath)),
                                isSubmitting,
                              )}
                            />
                          )}
                        </Field>

                        <Field
                          id={fieldIdForPath(amountPath)}
                          label="Amount"
                          error={issueByPath.get(amountPath)}
                          required
                        >
                          {(controlProps) => (
                            <MoneyInput
                              {...controlProps}
                              currencyCode={state.currency}
                              disabled={isSubmitting}
                              invalid={Boolean(issueByPath.get(amountPath))}
                              value={row.amountText}
                              placeholder={state.currency === 'JPY' ? '90000' : '900.00'}
                              onChange={(e) => {
                                dispatch({
                                  type: 'SET_FIXED_COST_AMOUNT',
                                  clientId: row.clientId,
                                  amountText: e.target.value,
                                });
                                clearPathIssue(amountPath);
                              }}
                            />
                          )}
                        </Field>

                        <Select
                          id={fieldIdForPath(provPath)}
                          label="Provenance"
                          value={row.provenance}
                          disabled={isSubmitting}
                          options={PROVENANCE_OPTIONS}
                          onChange={(e) =>
                            dispatch({
                              type: 'SET_FIXED_COST_PROVENANCE',
                              clientId: row.clientId,
                              provenance: e.target.value as Provenance,
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Section 3: Scenarios */}
        <section
          aria-labelledby="section-scenarios"
          className="space-y-5 rounded-lg border border-border bg-surface p-6 shadow-sm"
        >
          <div>
            <h2 id="section-scenarios" className="text-lg font-semibold text-foreground">
              Scenarios (Low / Base / High)
            </h2>
            <p className="mt-1 text-xs text-foreground-muted">
              Enter unit volume and price assumptions. Base scenario price is automatically
              synchronized with your List price.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {SCENARIO_NAMES.map((scenarioName) => {
              const scenario = state.scenarios[scenarioName];
              const isBase = scenarioName === 'base';
              const unitsPath = `inputs.scenarios.${scenarioName}.units`;
              const pricePath = `inputs.scenarios.${scenarioName}.listPriceMinor`;
              const variancePath = `inputs.scenarios.${scenarioName}.costVariancePercent`;

              return (
                <div
                  key={scenarioName}
                  className="space-y-4 rounded-md border border-border bg-surface-subtle p-4"
                >
                  <h3 className="text-sm font-semibold text-foreground">
                    {SCENARIO_LABELS[scenarioName]}
                  </h3>

                  <Field
                    id={fieldIdForPath(unitsPath)}
                    label="Units"
                    error={issueByPath.get(unitsPath)}
                    required
                  >
                    {(controlProps) => (
                      <input
                        {...controlProps}
                        type="text"
                        inputMode="numeric"
                        disabled={isSubmitting}
                        value={scenario.unitsText}
                        placeholder="e.g., 500"
                        onChange={(e) => {
                          dispatch({
                            type: 'SET_SCENARIO_FIELD',
                            scenario: scenarioName,
                            field: 'unitsText',
                            value: e.target.value,
                          });
                          clearPathIssue(unitsPath);
                        }}
                        className={inputClass(Boolean(issueByPath.get(unitsPath)), isSubmitting)}
                      />
                    )}
                  </Field>

                  <Field
                    id={fieldIdForPath(pricePath)}
                    label="Scenario list price"
                    description={isBase ? 'Automatically synchronized with List price.' : undefined}
                    error={issueByPath.get(pricePath)}
                    required
                  >
                    {(controlProps) => (
                      <MoneyInput
                        {...controlProps}
                        currencyCode={state.currency}
                        readOnly={isBase}
                        disabled={isBase || isSubmitting}
                        invalid={Boolean(issueByPath.get(pricePath))}
                        value={isBase ? state.listPrice.amountText : scenario.listPriceText}
                        placeholder={state.currency === 'JPY' ? '1500' : '14.99'}
                        onChange={
                          isBase
                            ? undefined
                            : (e) => {
                                dispatch({
                                  type: 'SET_SCENARIO_FIELD',
                                  scenario: scenarioName,
                                  field: 'listPriceText',
                                  value: e.target.value,
                                });
                                clearPathIssue(pricePath);
                              }
                        }
                      />
                    )}
                  </Field>

                  <Field
                    id={fieldIdForPath(variancePath)}
                    label="Cost variance % (optional)"
                    description="Minimum -100."
                    error={issueByPath.get(variancePath)}
                  >
                    {(controlProps) => (
                      <PercentInput
                        {...controlProps}
                        disabled={isSubmitting}
                        invalid={Boolean(issueByPath.get(variancePath))}
                        value={scenario.costVarianceText}
                        placeholder="0"
                        onChange={(e) => {
                          dispatch({
                            type: 'SET_SCENARIO_FIELD',
                            scenario: scenarioName,
                            field: 'costVarianceText',
                            value: e.target.value,
                          });
                          clearPathIssue(variancePath);
                        }}
                      />
                    )}
                  </Field>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex items-center justify-end gap-3">
          <Link
            href="/cases"
            className="inline-flex h-10 items-center justify-center rounded-md border border-border-strong bg-surface px-4 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
          >
            Back to cases
          </Link>
          <Button type="submit" loading={isSubmitting}>
            Save revision
          </Button>
        </div>
      </form>

      <RunCalculationPanel
        caseId={caseId}
        revisionNo={revisionMeta?.revisionNo ?? null}
        currency={state.currency}
        hasUnsavedChanges={isCaseInputsDirty(state)}
      />
    </div>
  );
}
