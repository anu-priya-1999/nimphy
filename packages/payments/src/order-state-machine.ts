import {
  OPEN_ORDER_STATUSES,
  UNPAID_EXPIRABLE_ORDER_STATUSES,
  type EntitlementRevokeReason,
  type EntitlementTransitionEffect,
  type OpenOrderStatus,
  type OrderStatus,
  type OrderTransitionEvidence,
  type UnpaidExpirableOrderStatus,
} from './types';

interface TransitionRule {
  readonly allowedEvidence: readonly OrderTransitionEvidence[];
  readonly entitlementEffect: EntitlementTransitionEffect;
  readonly revokeReason?: Extract<EntitlementRevokeReason, 'refund' | 'reversal'>;
}

type TransitionTable = Readonly<
  Partial<Record<OrderStatus, Readonly<Partial<Record<OrderStatus, TransitionRule>>>>>
>;

/**
 * Authoritative order state machine transition table (doc 08 §6, ADR-018).
 */
const ORDER_TRANSITION_TABLE: TransitionTable = {
  CREATED: {
    APPROVAL_PENDING: {
      allowedEvidence: ['create_response'],
      entitlementEffect: 'none',
    },
    FAILED: {
      allowedEvidence: ['create_error'],
      entitlementEffect: 'none',
    },
    EXPIRED: {
      allowedEvidence: ['ttl_expiry', 'case_deletion'],
      entitlementEffect: 'none',
    },
  },
  APPROVAL_PENDING: {
    APPROVED: {
      allowedEvidence: ['webhook', 'reconciliation'],
      entitlementEffect: 'none',
    },
    CAPTURE_REQUESTED: {
      allowedEvidence: ['capture_cas'],
      entitlementEffect: 'none',
    },
    EXPIRED: {
      allowedEvidence: ['ttl_expiry', 'case_deletion'],
      entitlementEffect: 'none',
    },
  },
  APPROVED: {
    CAPTURE_REQUESTED: {
      allowedEvidence: ['capture_cas'],
      entitlementEffect: 'none',
    },
    EXPIRED: {
      allowedEvidence: ['ttl_expiry', 'case_deletion'],
      entitlementEffect: 'none',
    },
  },
  CAPTURE_REQUESTED: {
    COMPLETED: {
      allowedEvidence: ['capture_response', 'webhook', 'reconciliation'],
      entitlementEffect: 'grant',
    },
    FAILED: {
      allowedEvidence: ['capture_response', 'webhook', 'reconciliation'],
      entitlementEffect: 'none',
    },
    CAPTURE_REQUESTED: {
      allowedEvidence: ['capture_cas_stale_lease'],
      entitlementEffect: 'none',
    },
    EXPIRED: {
      allowedEvidence: ['reconciliation_expiry'],
      entitlementEffect: 'none',
    },
  },
  COMPLETED: {
    REFUNDED: {
      allowedEvidence: ['webhook', 'reconciliation'],
      entitlementEffect: 'revoke',
      revokeReason: 'refund',
    },
    REVERSED: {
      allowedEvidence: ['webhook', 'reconciliation'],
      entitlementEffect: 'revoke',
      revokeReason: 'reversal',
    },
  },
  FAILED: {},
  EXPIRED: {},
  REFUNDED: {},
  REVERSED: {},
};

export type OrderTransitionResult =
  | {
      readonly allowed: true;
      readonly from: OrderStatus;
      readonly to: OrderStatus;
      readonly entitlementEffect: EntitlementTransitionEffect;
      readonly revokeReason?: Extract<EntitlementRevokeReason, 'refund' | 'reversal'>;
    }
  | {
      readonly allowed: false;
      readonly from: OrderStatus;
      readonly to: OrderStatus;
      readonly reason: 'INVALID_TRANSITION' | 'DISALLOWED_EVIDENCE_SOURCE';
    };

export function evaluateOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
  evidence: OrderTransitionEvidence,
): OrderTransitionResult {
  const fromRules = ORDER_TRANSITION_TABLE[from];
  const rule = fromRules?.[to];

  if (!rule) {
    return {
      allowed: false,
      from,
      to,
      reason: 'INVALID_TRANSITION',
    };
  }

  if (!rule.allowedEvidence.includes(evidence)) {
    return {
      allowed: false,
      from,
      to,
      reason: 'DISALLOWED_EVIDENCE_SOURCE',
    };
  }

  return {
    allowed: true,
    from,
    to,
    entitlementEffect: rule.entitlementEffect,
    ...(rule.revokeReason !== undefined ? { revokeReason: rule.revokeReason } : {}),
  };
}

export function isOpenOrderStatus(status: OrderStatus): status is OpenOrderStatus {
  return (OPEN_ORDER_STATUSES as readonly string[]).includes(status);
}

export function isUnpaidExpirableOrderStatus(
  status: OrderStatus,
): status is UnpaidExpirableOrderStatus {
  return (UNPAID_EXPIRABLE_ORDER_STATUSES as readonly string[]).includes(status);
}
