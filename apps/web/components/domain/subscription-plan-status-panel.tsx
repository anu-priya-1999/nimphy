'use client';

import type { BillingInterval, PlanTier, QuotaPolicyStatus } from '@nimphy/payments';
import { Badge } from '../ui/badge';

export interface SubscriptionPlanStatusPanelProps {
  readonly effectivePlanTier: PlanTier;
  readonly billingInterval: BillingInterval;
  readonly subscriptionStatus: string | null;
  readonly quotaPolicyStatus: QuotaPolicyStatus;
  readonly calculationUsed: number | null;
  readonly calculationLifetimeUsed?: number | null;
  readonly calculationLimit: number | null;
  readonly canExportDossier: boolean;
  readonly hasHistoricalCaseEntitlement: boolean;
}

const TIER_LABELS: Readonly<Record<PlanTier, string>> = {
  free: 'Free',
  creator: 'Creator',
  publisher: 'Publisher',
};

export function SubscriptionPlanStatusPanel({
  effectivePlanTier,
  billingInterval,
  subscriptionStatus,
  quotaPolicyStatus,
  calculationUsed,
  calculationLifetimeUsed,
  calculationLimit,
  canExportDossier,
  hasHistoricalCaseEntitlement,
}: SubscriptionPlanStatusPanelProps) {
  const tierLabel = TIER_LABELS[effectivePlanTier];

  return (
    <section
      aria-labelledby="subscription-plan-heading"
      className="rounded-lg border border-border bg-surface p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="subscription-plan-heading" className="text-lg font-semibold text-ink">
              Subscription &amp; Dossier Access
            </h2>
            <Badge variant={effectivePlanTier === 'free' ? 'neutral' : 'info'}>
              {tierLabel} ({billingInterval})
            </Badge>
          </div>
          <p className="text-sm text-ink-muted">
            Nimphy operates on a subscription-only model with three plans: Free, Creator, and
            Publisher. One-time per-dossier purchases are not offered.
          </p>
        </div>
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-md border border-border bg-surface-muted/40 p-3">
          <dt className="text-xs font-medium text-ink-muted">Active Plan</dt>
          <dd className="mt-1 font-medium text-ink">
            {tierLabel}
            {subscriptionStatus ? ` (${subscriptionStatus})` : ''}
          </dd>
        </div>

        <div className="rounded-md border border-border bg-surface-muted/40 p-3">
          <dt className="text-xs font-medium text-ink-muted">CALCULATE Usage</dt>
          <dd className="mt-1 font-medium text-ink">
            {calculationUsed !== null && calculationLimit !== null
              ? `${calculationUsed} / ${calculationLimit} runs`
              : calculationUsed !== null
                ? `${calculationUsed} runs in current period (quota policy ${quotaPolicyStatus})`
                : calculationLifetimeUsed !== null && calculationLifetimeUsed !== undefined
                  ? `Period usage pending policy (${calculationLifetimeUsed} lifetime runs, quota policy ${quotaPolicyStatus})`
                  : `Period usage pending policy (quota policy ${quotaPolicyStatus})`}
          </dd>
        </div>

        <div className="rounded-md border border-border bg-surface-muted/40 p-3">
          <dt className="text-xs font-medium text-ink-muted">Full Dossier Export</dt>
          <dd className="mt-1 font-medium text-ink">
            {hasHistoricalCaseEntitlement
              ? 'Unlocked (historical ADR-018 entitlement)'
              : canExportDossier
                ? 'Included in active subscription'
                : 'Requires Creator or Publisher subscription'}
          </dd>
        </div>
      </dl>

      {!canExportDossier && !hasHistoricalCaseEntitlement && (
        <p className="mt-3 text-xs text-ink-muted">
          Paid subscription checkout (Creator and Publisher, monthly or annual) is scheduled for
          STEP-032 once provider eligibility and final pricing policy are ratified.
        </p>
      )}
    </section>
  );
}
