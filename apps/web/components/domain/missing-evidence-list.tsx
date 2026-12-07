import type { EvidenceItemClientDto } from '@/lib/api/client';
import type { EvidenceTargetField } from '@/lib/cases/shared-validation';
import { Badge, Button, Callout } from '@/components/ui';
import { ProvenanceBadge } from './provenance-badge';

export interface MissingEvidenceListProps {
  readonly targetFields: readonly EvidenceTargetField[];
  readonly missingFieldPaths: readonly string[];
  readonly attachedEvidence: readonly EvidenceItemClientDto[];
  readonly onSelectField?: (fieldPath: string) => void;
}

export function MissingEvidenceList({
  targetFields,
  missingFieldPaths,
  attachedEvidence,
  onSelectField,
}: MissingEvidenceListProps) {
  const missingSet = new Set(missingFieldPaths);

  return (
    <section
      aria-labelledby="missing-evidence-heading"
      className="space-y-4 rounded-lg border border-border bg-surface p-6 shadow-sm"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="missing-evidence-heading" className="text-lg font-semibold text-foreground">
            Evidence Coverage &amp; Missing Fields
          </h2>
          <p className="mt-1 text-xs text-foreground-muted">
            Tracks evidence from both immutable revision references and separately attached evidence
            items.
          </p>
        </div>
        <Badge variant={missingFieldPaths.length === 0 ? 'success' : 'warning'}>
          {missingFieldPaths.length === 0
            ? 'All fields evidenced'
            : `${missingFieldPaths.length} missing ${
                missingFieldPaths.length === 1 ? 'field' : 'fields'
              }`}
        </Badge>
      </div>

      {missingFieldPaths.length > 0 ? (
        <Callout variant="warning" role="status" title="Missing evidence detected">
          <p>
            Attach evidence to the fields marked below to strengthen provenance traceability before
            running final analyses.
          </p>
        </Callout>
      ) : (
        <Callout variant="success" role="status" title="All tracked fields have evidence">
          <p>Every tracked financial input field has at least one supporting reference or item.</p>
        </Callout>
      )}

      <ul className="divide-y divide-border rounded-md border border-border">
        {targetFields.map((field) => {
          const isMissing = missingSet.has(field.fieldPath);
          const attachedCount = attachedEvidence.filter(
            (item) => item.fieldPath === field.fieldPath,
          ).length;

          const sourceSummaryParts: string[] = [];
          if (field.hasRevisionRefs) {
            sourceSummaryParts.push('Revision reference');
          }
          if (attachedCount > 0) {
            sourceSummaryParts.push(
              `${attachedCount} attached ${attachedCount === 1 ? 'item' : 'items'}`,
            );
          }

          return (
            <li
              key={field.fieldPath}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{field.label}</span>
                  <code className="rounded-sm bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-foreground-muted">
                    {field.fieldPath}
                  </code>
                  <ProvenanceBadge provenance={field.provenance} />
                </div>
                <p className="text-xs text-foreground-muted">
                  {sourceSummaryParts.length > 0
                    ? `Covered by: ${sourceSummaryParts.join(' + ')}`
                    : 'No evidence provided on revision or attached items.'}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Badge variant={isMissing ? 'warning' : 'success'}>
                  {isMissing ? 'Missing evidence' : 'Evidenced'}
                </Badge>
                {onSelectField ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectField(field.fieldPath)}
                  >
                    {isMissing ? `Attach for ${field.label}` : `Add more for ${field.label}`}
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
