'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { ApiClientError, createCaseApi, IdempotencyIntentManager } from '@/lib/api/client';
import { validateCreateCaseBodyResult } from '@/lib/cases/shared-validation';
import { ErrorBanner } from '@/components/states';
import { Button, Field } from '@/components/ui';

export function CreateCaseForm() {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [titleError, setTitleError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const idempotencyRef = useRef<IdempotencyIntentManager | null>(null);

  function getIdempotencyManager(): IdempotencyIntentManager {
    if (idempotencyRef.current === null) {
      idempotencyRef.current = new IdempotencyIntentManager();
    }
    return idempotencyRef.current;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setTitleError(undefined);
    setFormError(null);

    const validation = validateCreateCaseBodyResult({ title });
    if (!validation.ok) {
      const titleIssue = validation.issues.find((issue) => issue.path === 'title');
      setTitleError(titleIssue?.message ?? 'Enter a valid case title (1–200 characters).');
      return;
    }

    setIsSubmitting(true);
    try {
      const idempotency = getIdempotencyManager();
      const key = idempotency.getKeyForPayload(validation.value);
      const created = await createCaseApi(validation.value, { idempotencyKey: key });
      idempotency.reset();
      router.push(`/cases/${created.id}/inputs`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        const titleIssue = err.fieldErrors.find((issue) => issue.path === 'title');
        if (titleIssue) {
          setTitleError(titleIssue.message);
        }
        setFormError({
          message: err.message,
          correlationId: err.correlationId,
        });
      } else {
        setFormError({
          message: 'Unable to create case. Please try again.',
        });
      }
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
          Create a Business Case
        </h1>
        <p className="mt-1 text-sm text-foreground-muted">
          Give your book project a clear title, then enter pricing, costs, and scenario inputs.
        </p>
      </div>

      {formError ? (
        <ErrorBanner message={formError.message} correlationId={formError.correlationId} />
      ) : null}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-6 rounded-lg border border-border bg-surface p-6 shadow-sm"
      >
        <Field
          id="case-title"
          label="Case title"
          description="1 to 200 characters. You can update this later."
          error={titleError}
          required
        >
          {(controlProps) => (
            <input
              {...controlProps}
              type="text"
              name="title"
              maxLength={200}
              value={title}
              disabled={isSubmitting}
              placeholder="e.g., Sci-Fi Paperback Launch"
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(undefined);
              }}
              className={[
                'h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
                'placeholder:text-foreground-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
                titleError ? 'border-danger-solid' : 'border-border-strong',
                isSubmitting ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
          )}
        </Field>

        <div className="flex items-center justify-end gap-3">
          <Link
            href="/cases"
            className="inline-flex h-10 items-center justify-center rounded-md border border-border-strong bg-surface px-4 text-sm font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
          >
            Cancel
          </Link>
          <Button type="submit" loading={isSubmitting}>
            Create case
          </Button>
        </div>
      </form>
    </div>
  );
}
