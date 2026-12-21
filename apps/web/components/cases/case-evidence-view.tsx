'use client';

import Link from 'next/link';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  PROVENANCE_DESCRIPTIONS,
  PROVENANCE_VALUES,
  isProvenance,
  type Provenance,
} from '@nimphy/domain';
import {
  ApiClientError,
  IdempotencyIntentManager,
  attachEvidenceApi,
  type EvidenceItemClientDto,
} from '@/lib/api/client';
import {
  EVIDENCE_KINDS,
  computeMissingEvidenceFields,
  getEvidenceTargetFields,
  validateAttachEvidenceBodyResult,
  validateSaveRevisionBodyResult,
  type EvidenceKindDto,
  type FieldValidationIssue,
} from '@/lib/cases/shared-validation';
import { DisclaimerBanner, MissingEvidenceList, ProvenanceBadge } from '@/components/domain';
import { EmptyState, ErrorBanner, UnauthorizedState } from '@/components/states';
import { Badge, Button, Callout, Field, Select } from '@/components/ui';
import { PROVENANCE_LABELS } from './case-inputs-state';

export interface CaseEvidenceRevisionData {
  readonly revisionId: string;
  readonly revisionNo: number;
  readonly inputsSchemaVersion: number;
  readonly inputsHash: string;
  readonly createdAt: string;
  readonly inputs: Record<string, unknown>;
  readonly evidenceItems: readonly EvidenceItemClientDto[];
}

export interface CaseEvidenceViewProps {
  readonly caseId: string;
  readonly caseTitle: string;
  readonly caseStatus: 'active' | 'archived' | 'pending_deletion';
  readonly initialRevision: CaseEvidenceRevisionData | null;
}

const EVIDENCE_KIND_LABELS: Readonly<Record<EvidenceKindDto, string>> = {
  quote: 'Quote',
  url: 'URL reference',
  note: 'Note',
  document_ref: 'Document reference',
};

const PROVENANCE_OPTIONS = PROVENANCE_VALUES.map((value) => ({
  value,
  label: PROVENANCE_LABELS[value],
}));

const KIND_OPTIONS = EVIDENCE_KINDS.map((kind) => ({
  value: kind,
  label: EVIDENCE_KIND_LABELS[kind],
}));

function formatUtcTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function fieldIdForPath(path: string): string {
  return `evidence-field-${path.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

export function CaseEvidenceView({
  caseId,
  caseTitle,
  caseStatus,
  initialRevision,
}: CaseEvidenceViewProps) {
  const [evidenceItems, setEvidenceItems] = useState<readonly EvidenceItemClientDto[]>(
    initialRevision?.evidenceItems ?? [],
  );

  // Form state
  const [fieldPath, setFieldPath] = useState<string>('');
  const [provenance, setProvenance] = useState<Provenance>('user_input');
  const [kind, setKind] = useState<EvidenceKindDto>('quote');
  const [summary, setSummary] = useState<string>('');
  const [sourceRef, setSourceRef] = useState<string>('');
  const [capturedAt, setCapturedAt] = useState<string>('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justAttached, setJustAttached] = useState<EvidenceItemClientDto | null>(null);
  const [fieldIssues, setFieldIssues] = useState<readonly FieldValidationIssue[]>([]);
  const [unauthorized, setUnauthorized] = useState(false);
  const [serverError, setServerError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);

  const errorSummaryRef = useRef<HTMLDivElement | null>(null);
  const summaryInputRef = useRef<HTMLTextAreaElement | null>(null);
  const idempotencyRef = useRef<IdempotencyIntentManager | null>(null);

  function getIdempotencyManager(): IdempotencyIntentManager {
    if (idempotencyRef.current === null) {
      idempotencyRef.current = new IdempotencyIntentManager();
    }
    return idempotencyRef.current;
  }

  const parsedInputs = useMemo(() => {
    if (!initialRevision) return null;
    const result = validateSaveRevisionBodyResult({
      inputsSchemaVersion: initialRevision.inputsSchemaVersion,
      inputs: initialRevision.inputs,
    });
    return result.ok ? result.value.inputs : null;
  }, [initialRevision]);

  const targetFields = useMemo(
    () => (parsedInputs ? getEvidenceTargetFields(parsedInputs) : []),
    [parsedInputs],
  );

  const missingFieldPaths = useMemo(
    () => (parsedInputs ? computeMissingEvidenceFields(parsedInputs, evidenceItems) : []),
    [parsedInputs, evidenceItems],
  );

  const fieldLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const target of targetFields) {
      map.set(target.fieldPath, target.label);
    }
    return map;
  }, [targetFields]);

  const fieldOptions = useMemo(
    () => [
      { value: '', label: 'General (no specific input field)' },
      ...targetFields.map((target) => ({
        value: target.fieldPath,
        label: `${target.label} (${target.fieldPath})`,
      })),
    ],
    [targetFields],
  );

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

  function handleSelectFieldForAttachment(selectedPath: string) {
    setFieldPath(selectedPath);
    clearPathIssue('fieldPath');
    summaryInputRef.current?.focus();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || !initialRevision) return;

    setServerError(null);
    setJustAttached(null);
    setUnauthorized(false);

    const candidateBody: Record<string, unknown> = {
      fieldPath: fieldPath.trim().length > 0 ? fieldPath.trim() : null,
      provenance,
      kind,
      summary,
      sourceRef: sourceRef.trim().length > 0 ? sourceRef.trim() : null,
      capturedAt: capturedAt.trim().length > 0 ? capturedAt.trim() : null,
    };

    const validated = validateAttachEvidenceBodyResult(candidateBody);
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
      const idempotencyKey = idempotency.getKeyForPayload(validated.value);
      const created = await attachEvidenceApi(caseId, initialRevision.revisionNo, validated.value, {
        idempotencyKey,
      });
      idempotency.reset();

      setEvidenceItems((prev) => [...prev, created]);
      setJustAttached(created);
      setSummary('');
      setSourceRef('');
      setCapturedAt('');
      setFieldPath('');
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 || err.code === 'ERR-AUTH-001') {
          setUnauthorized(true);
          return;
        }
        if (err.fieldErrors.length > 0) {
          setFieldIssues(err.fieldErrors);
          requestAnimationFrame(() => {
            errorSummaryRef.current?.focus();
          });
        } else {
          setServerError({ message: err.message, correlationId: err.correlationId });
        }
      } else {
        setServerError({ message: 'Unable to attach evidence. Please try again.' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const inputClass = (hasError: boolean, disabled = false) =>
    [
      'w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
      'placeholder:text-foreground-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
      hasError ? 'border-danger-solid' : 'border-border-strong',
      disabled ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
    ]
      .filter(Boolean)
      .join(' ');

  if (unauthorized) {
    return <UnauthorizedState />;
  }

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
              Edit inputs
            </Link>
            <Badge variant={caseStatus === 'active' ? 'success' : 'neutral'}>{caseStatus}</Badge>
            {initialRevision ? (
              <Badge variant="info">Revision #{initialRevision.revisionNo}</Badge>
            ) : (
              <Badge variant="neutral">No saved revision yet</Badge>
            )}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {caseTitle} — Evidence &amp; Provenance
          </h1>
          <p className="mt-1 text-sm text-foreground-muted">
            Revisions are immutable. Evidence items attach separately to the active revision without
            altering saved inputs.
          </p>
        </div>
      </div>

      <DisclaimerBanner />

      {!initialRevision ? (
        <EmptyState
          title="No saved revision yet"
          description="Save an initial financial input revision before attaching evidence and reviewing missing-evidence status."
          action={
            <Link
              href={`/cases/${caseId}/inputs`}
              className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
            >
              Go to input form
            </Link>
          }
        />
      ) : (
        <div className="space-y-8">
          {parsedInputs ? (
            <MissingEvidenceList
              targetFields={targetFields}
              missingFieldPaths={missingFieldPaths}
              attachedEvidence={evidenceItems}
              onSelectField={handleSelectFieldForAttachment}
            />
          ) : null}

          <section
            aria-labelledby="attached-evidence-heading"
            className="space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="attached-evidence-heading" className="text-lg font-semibold text-foreground">
                Attached Evidence ({evidenceItems.length})
              </h2>
              <span className="text-xs text-foreground-muted">
                Revision #{initialRevision.revisionNo}
              </span>
            </div>

            {evidenceItems.length === 0 ? (
              <EmptyState
                title="No evidence attached yet"
                description="Use the form below to attach quotes, URL references, notes, or document references to this revision."
              />
            ) : (
              <ul className="space-y-4">
                {evidenceItems.map((item) => {
                  const targetLabel = item.fieldPath
                    ? (fieldLabelMap.get(item.fieldPath) ?? item.fieldPath)
                    : 'General (case-level)';

                  return (
                    <li key={item.id}>
                      <article className="space-y-3 rounded-md border border-border bg-surface-subtle p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {targetLabel}
                            </span>
                            {item.fieldPath ? (
                              <code className="rounded-sm bg-surface px-1.5 py-0.5 font-mono text-xs text-foreground-muted">
                                {item.fieldPath}
                              </code>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {isProvenance(item.provenance) ? (
                              <ProvenanceBadge provenance={item.provenance} showDescription />
                            ) : (
                              <Badge variant="neutral">{item.provenance}</Badge>
                            )}
                            <Badge variant="accent">
                              {EVIDENCE_KIND_LABELS[item.kind] ?? item.kind}
                            </Badge>
                          </div>
                        </div>

                        <p className="whitespace-pre-wrap break-words text-sm text-foreground">
                          {item.summary}
                        </p>

                        <dl className="grid grid-cols-1 gap-2 border-t border-border pt-3 text-xs text-foreground-muted sm:grid-cols-3">
                          <div>
                            <dt className="font-medium text-foreground">Source reference</dt>
                            <dd className="mt-0.5 break-all font-mono text-foreground-muted">
                              {item.sourceRef ?? 'None provided'}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-medium text-foreground">Captured date</dt>
                            <dd className="mt-0.5">{item.capturedAt ?? 'Not specified'}</dd>
                          </div>
                          <div>
                            <dt className="font-medium text-foreground">Recorded on</dt>
                            <dd className="mt-0.5">{formatUtcTimestamp(item.createdAt)}</dd>
                          </div>
                        </dl>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            aria-labelledby="attach-evidence-heading"
            className="space-y-5 rounded-lg border border-border bg-surface p-6 shadow-sm"
          >
            <div>
              <h2 id="attach-evidence-heading" className="text-lg font-semibold text-foreground">
                Attach New Evidence
              </h2>
              <p className="mt-1 text-xs text-foreground-muted">
                Attach supporting metadata to Revision #{initialRevision.revisionNo}. Untrusted
                references are stored as plain text and never fetched.
              </p>
            </div>

            {serverError ? (
              <ErrorBanner
                message={serverError.message}
                correlationId={serverError.correlationId}
              />
            ) : null}

            {fieldIssues.length > 0 ? (
              <div
                ref={errorSummaryRef}
                tabIndex={-1}
                role="alert"
                aria-labelledby="evidence-error-summary-title"
                className="rounded-lg border border-danger-border bg-danger-bg p-4 text-sm text-danger-fg focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <h3 id="evidence-error-summary-title" className="font-semibold">
                  Please fix {fieldIssues.length} validation{' '}
                  {fieldIssues.length === 1 ? 'issue' : 'issues'} before attaching evidence:
                </h3>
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

            {justAttached ? (
              <Callout variant="success" role="status" title="Evidence attached">
                <p>
                  Evidence item saved to Revision #{initialRevision.revisionNo}
                  {justAttached.fieldPath ? ` for ${justAttached.fieldPath}` : ''}.
                </p>
              </Callout>
            ) : null}

            <form onSubmit={handleSubmit} noValidate className="space-y-5">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                <Select
                  id={fieldIdForPath('fieldPath')}
                  label="Target input field"
                  description="Optional field this evidence supports."
                  options={fieldOptions}
                  value={fieldPath}
                  disabled={isSubmitting}
                  error={issueByPath.get('fieldPath')}
                  onChange={(e) => {
                    setFieldPath(e.target.value);
                    clearPathIssue('fieldPath');
                  }}
                />

                <Select
                  id={fieldIdForPath('provenance')}
                  label="Provenance"
                  description={PROVENANCE_DESCRIPTIONS[provenance]}
                  options={PROVENANCE_OPTIONS}
                  value={provenance}
                  required
                  disabled={isSubmitting}
                  error={issueByPath.get('provenance')}
                  onChange={(e) => {
                    setProvenance(e.target.value as Provenance);
                    clearPathIssue('provenance');
                  }}
                />

                <Select
                  id={fieldIdForPath('kind')}
                  label="Evidence kind"
                  description="Type of supporting evidence."
                  options={KIND_OPTIONS}
                  value={kind}
                  required
                  disabled={isSubmitting}
                  error={issueByPath.get('kind')}
                  onChange={(e) => {
                    setKind(e.target.value as EvidenceKindDto);
                    clearPathIssue('kind');
                  }}
                />
              </div>

              <Field
                id={fieldIdForPath('summary')}
                label="Summary"
                description="Concise description or excerpt of the supporting evidence (1–2000 characters)."
                error={issueByPath.get('summary')}
                required
              >
                {(controlProps) => (
                  <textarea
                    {...controlProps}
                    ref={summaryInputRef}
                    rows={3}
                    maxLength={2000}
                    disabled={isSubmitting}
                    value={summary}
                    placeholder="e.g., KDP US paperback printing cost calculator estimate for 320-page interior."
                    onChange={(e) => {
                      setSummary(e.target.value);
                      clearPathIssue('summary');
                    }}
                    className={inputClass(Boolean(issueByPath.get('summary')), isSubmitting)}
                  />
                )}
              </Field>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Field
                  id={fieldIdForPath('sourceRef')}
                  label="Source reference"
                  description="Optional citation, URL, or document identifier. Stored as plain text and never fetched."
                  error={issueByPath.get('sourceRef')}
                >
                  {(controlProps) => (
                    <input
                      {...controlProps}
                      type="text"
                      maxLength={2000}
                      disabled={isSubmitting}
                      value={sourceRef}
                      placeholder="e.g., https://kdp.amazon.com/en_US/help/topic/G201834340"
                      onChange={(e) => {
                        setSourceRef(e.target.value);
                        clearPathIssue('sourceRef');
                      }}
                      className={`${inputClass(Boolean(issueByPath.get('sourceRef')), isSubmitting)} h-10`}
                    />
                  )}
                </Field>

                <Field
                  id={fieldIdForPath('capturedAt')}
                  label="Captured date"
                  description="Optional YYYY-MM-DD date when the source was observed."
                  error={issueByPath.get('capturedAt')}
                >
                  {(controlProps) => (
                    <input
                      {...controlProps}
                      type="date"
                      disabled={isSubmitting}
                      value={capturedAt}
                      onChange={(e) => {
                        setCapturedAt(e.target.value);
                        clearPathIssue('capturedAt');
                      }}
                      className={`${inputClass(Boolean(issueByPath.get('capturedAt')), isSubmitting)} h-10`}
                    />
                  )}
                </Field>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button type="submit" loading={isSubmitting}>
                  Attach evidence
                </Button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
