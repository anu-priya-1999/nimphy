import { isSupportedPaymentCurrency } from '@nimphy/domain';
import {
  TERMINAL_RECURRING_PAYMENT_STATUSES,
  type RecurringPaymentEventEvidence,
  type RecurringPaymentSnapshot,
  type RecurringPaymentStatus,
  type RecurringPaymentTransitionEvent,
  type TerminalRecurringPaymentStatus,
} from './types';

export type RecurringPaymentTransitionResult =
  | {
      readonly allowed: true;
      readonly nextStatus: RecurringPaymentStatus;
      readonly isTerminal: boolean;
      readonly eligibleForSettlement: boolean;
    }
  | {
      readonly allowed: false;
      readonly reason: string;
    };

export type RecurringPaymentApplyResult =
  | {
      readonly outcome: 'APPLIED';
      readonly fromStatus: RecurringPaymentStatus;
      readonly toStatus: RecurringPaymentStatus;
      readonly isTerminal: boolean;
      readonly eligibleForSettlement: boolean;
      readonly providerKey: string;
      readonly providerPaymentRef: string;
      readonly failureCode: string | null;
    }
  | {
      readonly outcome: 'ALREADY_APPLIED';
      readonly currentStatus: RecurringPaymentStatus;
      readonly outcomeReason: 'ALREADY_APPLIED';
    }
  | {
      readonly outcome: 'REJECTED';
      readonly reason:
        | 'INVALID_EVIDENCE'
        | 'INVALID_CURRENCY'
        | 'PROVIDER_MISMATCH'
        | 'PAYMENT_REF_MISMATCH'
        | 'AMOUNT_MISMATCH'
        | 'CURRENCY_MISMATCH'
        | 'INVALID_TRANSITION';
      readonly detail: string;
    };

const TRANSITION_TABLE: Readonly<
  Record<
    RecurringPaymentStatus,
    Partial<Readonly<Record<RecurringPaymentTransitionEvent, RecurringPaymentStatus>>>
  >
> = {
  INITIATED: {
    SUBMITTED_TO_PSP: 'PENDING',
    DEBIT_FAILED: 'FAILED',
  },
  PENDING: {
    PAYMENT_SUCCEEDED: 'SUCCESSFUL',
    DEBIT_FAILED: 'FAILED',
  },
  SUCCESSFUL: {
    REFUND_VERIFIED: 'REFUNDED',
    REVERSAL_VERIFIED: 'REVERSED',
  },
  FAILED: {},
  REFUNDED: {},
  REVERSED: {},
};

const EVENT_TARGET_STATUS: Readonly<
  Record<RecurringPaymentTransitionEvent, RecurringPaymentStatus>
> = {
  SUBMITTED_TO_PSP: 'PENDING',
  PAYMENT_SUCCEEDED: 'SUCCESSFUL',
  DEBIT_FAILED: 'FAILED',
  REFUND_VERIFIED: 'REFUNDED',
  REVERSAL_VERIFIED: 'REVERSED',
};

const TERMINAL_STATUS_SET: ReadonlySet<RecurringPaymentStatus> = new Set(
  TERMINAL_RECURRING_PAYMENT_STATUSES,
);

/**
 * Returns true if the recurring-payment status is terminal (FAILED, REFUNDED, REVERSED).
 */
export function isTerminalRecurringPaymentStatus(
  status: RecurringPaymentStatus,
): status is TerminalRecurringPaymentStatus {
  return TERMINAL_STATUS_SET.has(status);
}

/**
 * Pure state-transition evaluator for the Recurring Payment lifecycle (doc 08 §15.3).
 * Zero I/O; depends only on domain/subscription types.
 */
export function evaluateRecurringPaymentTransition(
  currentStatus: RecurringPaymentStatus,
  event: RecurringPaymentTransitionEvent,
): RecurringPaymentTransitionResult {
  const transitions = Object.prototype.hasOwnProperty.call(TRANSITION_TABLE, currentStatus)
    ? TRANSITION_TABLE[currentStatus]
    : undefined;
  if (!transitions) {
    return {
      allowed: false,
      reason: `Unsupported recurring payment status "${String(currentStatus)}"`,
    };
  }

  const nextStatus = Object.prototype.hasOwnProperty.call(transitions, event)
    ? transitions[event]
    : undefined;
  if (!nextStatus) {
    return {
      allowed: false,
      reason: `Transition "${event}" is not permitted from recurring payment status "${currentStatus}"`,
    };
  }

  return {
    allowed: true,
    nextStatus,
    isTerminal: TERMINAL_STATUS_SET.has(nextStatus),
    eligibleForSettlement: nextStatus === 'SUCCESSFUL',
  };
}

function isAlreadyAtOrPastTarget(
  currentStatus: RecurringPaymentStatus,
  event: RecurringPaymentTransitionEvent,
): boolean {
  const target = EVENT_TARGET_STATUS[event];
  if (currentStatus === target) {
    return true;
  }
  // Delayed SUBMITTED_TO_PSP or PAYMENT_SUCCEEDED arriving after payment already reached
  // SUCCESSFUL, REFUNDED, or REVERSED is idempotently ignored as already applied.
  if (
    (event === 'SUBMITTED_TO_PSP' || event === 'PAYMENT_SUCCEEDED') &&
    (currentStatus === 'SUCCESSFUL' || currentStatus === 'REFUNDED' || currentStatus === 'REVERSED')
  ) {
    return true;
  }
  return false;
}

/**
 * Pure, deterministic recurring-payment event evaluator with monetary, currency,
 * provider-reference, and duplicate/delayed-event safety checks.
 *
 * Recurring-payment state is strictly separate from customer subscription entitlement
 * state and from merchant bank settlement state.
 */
export function applyRecurringPaymentEvent(
  payment: RecurringPaymentSnapshot,
  evidence: RecurringPaymentEventEvidence,
): RecurringPaymentApplyResult {
  if (
    evidence.providerKey.trim().length === 0 ||
    evidence.providerPaymentRef.trim().length === 0 ||
    !Number.isSafeInteger(evidence.amountMinor) ||
    evidence.amountMinor <= 0 ||
    !Object.prototype.hasOwnProperty.call(EVENT_TARGET_STATUS, evidence.event)
  ) {
    return {
      outcome: 'REJECTED',
      reason: 'INVALID_EVIDENCE',
      detail:
        'Evidence requires non-empty providerKey, providerPaymentRef, positive integer amountMinor, and valid event',
    };
  }

  if (
    !isSupportedPaymentCurrency(payment.currency) ||
    !isSupportedPaymentCurrency(evidence.currency)
  ) {
    return {
      outcome: 'REJECTED',
      reason: 'INVALID_CURRENCY',
      detail: 'Currency must be a supported payment ISO-4217 currency code',
    };
  }

  if (payment.providerKey !== null && payment.providerKey !== evidence.providerKey) {
    return {
      outcome: 'REJECTED',
      reason: 'PROVIDER_MISMATCH',
      detail: `Expected provider "${payment.providerKey}", received "${evidence.providerKey}"`,
    };
  }

  if (
    payment.providerPaymentRef !== null &&
    payment.providerPaymentRef !== evidence.providerPaymentRef
  ) {
    return {
      outcome: 'REJECTED',
      reason: 'PAYMENT_REF_MISMATCH',
      detail: `Expected providerPaymentRef "${payment.providerPaymentRef}", received "${evidence.providerPaymentRef}"`,
    };
  }

  if (payment.amountMinor !== evidence.amountMinor) {
    return {
      outcome: 'REJECTED',
      reason: 'AMOUNT_MISMATCH',
      detail: `Expected amountMinor ${payment.amountMinor}, received ${evidence.amountMinor}`,
    };
  }

  if (payment.currency !== evidence.currency) {
    return {
      outcome: 'REJECTED',
      reason: 'CURRENCY_MISMATCH',
      detail: `Expected currency "${payment.currency}", received "${evidence.currency}"`,
    };
  }

  if (isAlreadyAtOrPastTarget(payment.status, evidence.event)) {
    return {
      outcome: 'ALREADY_APPLIED',
      currentStatus: payment.status,
      outcomeReason: 'ALREADY_APPLIED',
    };
  }

  const transition = evaluateRecurringPaymentTransition(payment.status, evidence.event);
  if (!transition.allowed) {
    return {
      outcome: 'REJECTED',
      reason: 'INVALID_TRANSITION',
      detail: transition.reason,
    };
  }

  return {
    outcome: 'APPLIED',
    fromStatus: payment.status,
    toStatus: transition.nextStatus,
    isTerminal: transition.isTerminal,
    eligibleForSettlement: transition.eligibleForSettlement,
    providerKey: evidence.providerKey,
    providerPaymentRef: evidence.providerPaymentRef,
    failureCode: transition.nextStatus === 'FAILED' ? (evidence.failureCode ?? null) : null,
  };
}
