import type {
  SubscriptionSnapshot,
  SubscriptionStatus,
  SubscriptionTransitionEvent,
} from './types';

export type SubscriptionTransitionResult =
  | {
      readonly allowed: true;
      readonly nextStatus: SubscriptionStatus;
      readonly grantsPaidAccess: boolean;
    }
  | {
      readonly allowed: false;
      readonly reason: string;
    };

const TRANSITION_TABLE: Readonly<
  Record<
    SubscriptionStatus,
    Partial<Readonly<Record<SubscriptionTransitionEvent, SubscriptionStatus>>>
  >
> = {
  CREATED: {
    PSP_SESSION_CREATED: 'AUTHORIZATION_PENDING',
    AUTHORIZATION_EXPIRED: 'EXPIRED',
  },
  AUTHORIZATION_PENDING: {
    MANDATE_AUTHORIZED: 'ACTIVE',
    AUTHORIZATION_EXPIRED: 'EXPIRED',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  ACTIVE: {
    PERIOD_BOUNDARY_REACHED: 'RENEWAL_DUE',
    CANCEL_AT_PERIOD_END: 'CANCELLED_AT_PERIOD_END',
    CANCEL_IMMEDIATELY: 'CANCELLED_IMMEDIATELY',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  RENEWAL_DUE: {
    RENEWAL_SUCCEEDED: 'ACTIVE',
    DEBIT_FAILED: 'PAST_DUE',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  PAST_DUE: {
    RETRY_SCHEDULED: 'RETRY_PENDING',
    RENEWAL_SUCCEEDED: 'ACTIVE',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  RETRY_PENDING: {
    RENEWAL_SUCCEEDED: 'ACTIVE',
    RETRIES_EXHAUSTED: 'GRACE_PERIOD',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  GRACE_PERIOD: {
    RENEWAL_SUCCEEDED: 'ACTIVE',
    GRACE_EXPIRED: 'EXPIRED',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  CANCELLED_AT_PERIOD_END: {
    PERIOD_ENDED: 'EXPIRED',
    MANDATE_REVOKED: 'SUSPENDED_OR_REVOKED',
  },
  CANCELLED_IMMEDIATELY: {},
  EXPIRED: {},
  SUSPENDED_OR_REVOKED: {},
};

const PAID_ACCESS_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'ACTIVE',
  'RENEWAL_DUE',
  'PAST_DUE',
  'RETRY_PENDING',
  'GRACE_PERIOD',
  'CANCELLED_AT_PERIOD_END',
]);

/**
 * Pure state-transition evaluator for the Subscription lifecycle (doc 08 §15.2).
 */
export function evaluateSubscriptionTransition(
  currentStatus: SubscriptionStatus,
  event: SubscriptionTransitionEvent,
): SubscriptionTransitionResult {
  const transitions = Object.prototype.hasOwnProperty.call(TRANSITION_TABLE, currentStatus)
    ? TRANSITION_TABLE[currentStatus]
    : undefined;
  if (!transitions) {
    return {
      allowed: false,
      reason: `Unsupported subscription status "${String(currentStatus)}"`,
    };
  }

  const nextStatus = Object.prototype.hasOwnProperty.call(transitions, event)
    ? transitions[event]
    : undefined;
  if (!nextStatus) {
    return {
      allowed: false,
      reason: `Transition "${event}" is not permitted from subscription status "${currentStatus}"`,
    };
  }

  return {
    allowed: true,
    nextStatus,
    grantsPaidAccess: PAID_ACCESS_STATUSES.has(nextStatus),
  };
}

/**
 * Pure, deterministic check of whether a persisted subscription snapshot
 * currently grants paid access at `nowIso` (no `Date.now()`).
 */
export function isSubscriptionAccessEligible(
  subscription: Pick<
    SubscriptionSnapshot,
    'status' | 'planTier' | 'billingPeriod' | 'gracePeriodEndsAtIso'
  >,
  nowIso: string,
): boolean {
  if (subscription.planTier === 'free') {
    return false;
  }

  if (!PAID_ACCESS_STATUSES.has(subscription.status)) {
    return false;
  }

  const nowMs = Date.parse(nowIso);
  if (!Number.isFinite(nowMs)) {
    return false;
  }

  if (subscription.status === 'CANCELLED_AT_PERIOD_END') {
    if (!subscription.billingPeriod.periodEndIso) {
      return false;
    }
    const periodEndMs = Date.parse(subscription.billingPeriod.periodEndIso);
    return Number.isFinite(periodEndMs) && nowMs < periodEndMs;
  }

  if (subscription.status === 'GRACE_PERIOD') {
    if (!subscription.gracePeriodEndsAtIso) {
      return false;
    }
    const graceEndMs = Date.parse(subscription.gracePeriodEndsAtIso);
    return Number.isFinite(graceEndMs) && nowMs < graceEndMs;
  }

  return true;
}
