'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ApiClientError,
  listCasesApi,
  updateCaseApi,
  type BusinessCaseClientDto,
} from '@/lib/api/client';
import type { UpdatableCaseStatus } from '@/lib/cases/shared-validation';
import { EmptyState, ErrorBanner, LoadingState, UnauthorizedState } from '@/components/states';
import {
  Badge,
  Button,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui';

export type CaseStatusFilter = 'all' | UpdatableCaseStatus;

export interface CaseListViewProps {
  readonly initialItems: readonly BusinessCaseClientDto[];
  readonly initialNextCursor: string | null;
  readonly initialStatus?: CaseStatusFilter;
  readonly initialError?: { readonly message: string; readonly correlationId?: string } | null;
  readonly initialUnauthorized?: boolean;
}

function formatDate(isoString: string): string {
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

function statusBadgeVariant(status: BusinessCaseClientDto['status']) {
  switch (status) {
    case 'active':
      return 'success' as const;
    case 'archived':
      return 'neutral' as const;
    default:
      return 'warning' as const;
  }
}

export function CaseListView({
  initialItems,
  initialNextCursor,
  initialStatus = 'all',
  initialError = null,
  initialUnauthorized = false,
}: CaseListViewProps) {
  const [items, setItems] = useState<readonly BusinessCaseClientDto[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);
  const [statusFilter, setStatusFilter] = useState<CaseStatusFilter>(initialStatus);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [unauthorized, setUnauthorized] = useState(initialUnauthorized);
  const [error, setError] = useState<{
    readonly message: string;
    readonly correlationId?: string;
  } | null>(initialError);

  async function loadCases(filter: CaseStatusFilter, cursor?: string | null, append = false) {
    if (append) {
      setIsLoadingMore(true);
    } else {
      setIsLoading(true);
    }
    setError(null);
    setUnauthorized(false);

    try {
      const response = await listCasesApi({
        status: filter === 'all' ? undefined : filter,
        cursor: cursor ?? undefined,
      });

      setItems((prev) => (append ? [...prev, ...response.items] : response.items));
      setNextCursor(response.nextCursor);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 || err.code === 'ERR-AUTH-001') {
          setUnauthorized(true);
          return;
        }
        setError({ message: err.message, correlationId: err.correlationId });
      } else {
        setError({ message: 'Unable to load cases. Please try again.' });
      }
    } finally {
      setIsLoading(false);
      setIsLoadingMore(false);
    }
  }

  function handleFilterChange(nextFilter: CaseStatusFilter) {
    setStatusFilter(nextFilter);
    void loadCases(nextFilter, null, false);
  }

  async function handleToggleArchive(item: BusinessCaseClientDto) {
    if (updatingId !== null) return;
    const nextStatus: UpdatableCaseStatus = item.status === 'active' ? 'archived' : 'active';
    setUpdatingId(item.id);
    setError(null);

    try {
      const updated = await updateCaseApi(item.id, { status: nextStatus });
      setItems((prev) => {
        if (statusFilter !== 'all' && updated.status !== statusFilter) {
          return prev.filter((c) => c.id !== updated.id);
        }
        return prev.map((c) => (c.id === updated.id ? updated : c));
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 || err.code === 'ERR-AUTH-001') {
          setUnauthorized(true);
          return;
        }
        setError({ message: err.message, correlationId: err.correlationId });
      } else {
        setError({ message: 'Unable to update case status. Please try again.' });
      }
    } finally {
      setUpdatingId(null);
    }
  }

  if (unauthorized) {
    return <UnauthorizedState />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Business Cases
          </h1>
          <p className="mt-1 text-sm text-foreground-muted">
            Create and manage book royalty estimation cases.
          </p>
        </div>

        <Link
          href="/cases/new"
          className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
        >
          New case
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by status">
        {(['all', 'active', 'archived'] as const).map((filter) => {
          const active = statusFilter === filter;
          const label = filter === 'all' ? 'All' : filter === 'active' ? 'Active' : 'Archived';
          return (
            <Button
              key={filter}
              variant={active ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={active}
              disabled={isLoading}
              onClick={() => handleFilterChange(filter)}
            >
              {label}
            </Button>
          );
        })}
      </div>

      {error ? (
        <ErrorBanner
          message={error.message}
          correlationId={error.correlationId}
          onRetry={() => void loadCases(statusFilter, null, false)}
        />
      ) : null}

      {isLoading ? (
        <LoadingState label="Loading cases..." />
      ) : items.length === 0 ? (
        <EmptyState
          title={
            statusFilter === 'archived'
              ? 'No archived cases'
              : statusFilter === 'active'
                ? 'No active cases yet'
                : 'No cases yet'
          }
          description={
            statusFilter === 'archived'
              ? 'Archived cases will appear here when you archive an active case.'
              : 'Create your first business case to enter book pricing, costs, and scenario assumptions.'
          }
          action={
            statusFilter === 'archived' ? (
              <Button variant="secondary" size="sm" onClick={() => handleFilterChange('all')}>
                View all cases
              </Button>
            ) : (
              <Link
                href="/cases/new"
                className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover"
              >
                Create case
              </Link>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <Table>
            <TableCaption>Your business cases</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const isUpdating = updatingId === item.id;
                return (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/cases/${item.id}/inputs`}
                        className="text-foreground underline-offset-4 hover:text-accent hover:underline"
                      >
                        {item.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusBadgeVariant(item.status)}>{item.status}</Badge>
                    </TableCell>
                    <TableCell className="text-foreground-muted">
                      {formatDate(item.createdAt)}
                    </TableCell>
                    <TableCell className="text-foreground-muted">
                      {formatDate(item.updatedAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <Link
                          href={`/cases/${item.id}/inputs`}
                          className="inline-flex h-8 items-center justify-center rounded-sm border border-border-strong bg-surface px-3 text-xs font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
                        >
                          Edit inputs
                        </Link>
                        <Link
                          href={`/cases/${item.id}/evidence`}
                          className="inline-flex h-8 items-center justify-center rounded-sm border border-border-strong bg-surface px-3 text-xs font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary-hover"
                        >
                          Evidence
                        </Link>
                        {item.status === 'active' || item.status === 'archived' ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={isUpdating}
                            disabled={updatingId !== null && !isUpdating}
                            onClick={() => void handleToggleArchive(item)}
                          >
                            {item.status === 'active' ? 'Archive' : 'Restore'}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {nextCursor ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                loading={isLoadingMore}
                onClick={() => void loadCases(statusFilter, nextCursor, true)}
              >
                Load more cases
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
