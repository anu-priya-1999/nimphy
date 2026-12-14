import { evaluateOrderTransition } from './order-state-machine';
import type {
  OrderSnapshot,
  OrderStatus,
  SettlementConfig,
  SettlementDecision,
  SettlementEvidence,
} from './types';

function reject(
  reason: Extract<SettlementDecision, { readonly outcome: 'REJECTED' }>['reason'],
  reviewFlag: string = reason,
): SettlementDecision {
  return {
    outcome: 'REJECTED',
    reason,
    reviewFlag,
    entitlementAction: { kind: 'none' },
  };
}

function isAlreadyAtOrPastCaptureCompletion(status: OrderStatus): boolean {
  return status === 'COMPLETED' || status === 'REFUNDED' || status === 'REVERSED';
}

function isValidCaptureStatusForKind(
  kind: SettlementEvidence['kind'],
  captureStatus: string,
): boolean {
  switch (kind) {
    case 'capture_completed':
      return captureStatus === 'COMPLETED';
    case 'capture_pending':
      return captureStatus === 'PENDING';
    case 'capture_denied':
      return captureStatus === 'DECLINED' || captureStatus === 'FAILED';
    case 'refunded':
      return captureStatus === 'REFUNDED';
    case 'reversed':
      return captureStatus === 'REVERSED';
  }
}

/**
 * Pure settlement decision function (doc 08 §4, §6, ADR-018).
 *
 * `settleCapture` is the sole decision path that can grant a `dossier_export`
 * entitlement (on `CAPTURE_REQUESTED -> COMPLETED`) or revoke one on verified
 * refund/reversal (`COMPLETED -> REFUNDED | REVERSED`).
 */
export function settleCapture(
  order: OrderSnapshot,
  evidence: SettlementEvidence,
  config: SettlementConfig,
): SettlementDecision {
  // 0. Validate completeness and internal consistency of evidence & config.
  if (
    evidence.paypalOrderId.trim().length === 0 ||
    evidence.paypalCaptureId.trim().length === 0 ||
    evidence.payeeMerchantId.trim().length === 0 ||
    config.expectedPayeeMerchantId.trim().length === 0 ||
    !Number.isSafeInteger(evidence.amountMinor) ||
    evidence.amountMinor <= 0 ||
    !isValidCaptureStatusForKind(evidence.kind, evidence.captureStatus)
  ) {
    return reject('INVALID_EVIDENCE');
  }
  // 1. Validate PayPal order binding, amount, currency, and payee against order snapshot.
  if (order.paypalOrderId === null || order.paypalOrderId !== evidence.paypalOrderId) {
    return reject('PAYPAL_ORDER_MISMATCH');
  }

  if (order.amountMinor !== evidence.amountMinor) {
    return reject('AMOUNT_MISMATCH');
  }

  if (order.currency !== evidence.currency) {
    return reject('CURRENCY_MISMATCH');
  }

  if (config.expectedPayeeMerchantId !== evidence.payeeMerchantId) {
    return reject('PAYEE_MISMATCH');
  }

  // 2. Validate capture identity consistency.
  if (order.paypalCaptureId !== null && order.paypalCaptureId !== evidence.paypalCaptureId) {
    return reject('CAPTURE_ID_MISMATCH');
  }

  // 3. Handle non-final PENDING capture notification without granting entitlement.
  if (evidence.kind === 'capture_pending') {
    if (isAlreadyAtOrPastCaptureCompletion(order.status)) {
      return {
        outcome: 'ALREADY_APPLIED',
        currentStatus: order.status,
        outcomeReason: 'ALREADY_APPLIED',
      };
    }

    if (order.status !== 'CAPTURE_REQUESTED') {
      return reject('UNEXPECTED_CAPTURE');
    }

    return {
      outcome: 'PENDING',
      currentStatus: order.status,
      captureStatus: evidence.captureStatus,
      entitlementAction: { kind: 'none' },
    };
  }

  // 4. Determine target status and check idempotency for already-applied states.
  if (evidence.kind === 'capture_completed') {
    if (isAlreadyAtOrPastCaptureCompletion(order.status)) {
      return {
        outcome: 'ALREADY_APPLIED',
        currentStatus: order.status,
        outcomeReason: 'ALREADY_APPLIED',
      };
    }

    const transition = evaluateOrderTransition(order.status, 'COMPLETED', evidence.source);
    if (!transition.allowed) {
      return reject('UNEXPECTED_CAPTURE');
    }

    if (order.caseId === null) {
      return reject('CASE_PURGED_BEFORE_GRANT', 'CASE_PURGED_BEFORE_GRANT');
    }

    return {
      outcome: 'APPLIED',
      fromStatus: order.status,
      toStatus: 'COMPLETED',
      paypalCaptureId: evidence.paypalCaptureId,
      captureStatus: evidence.captureStatus,
      entitlementAction: {
        kind: 'grant',
        scope: 'dossier_export',
        caseId: order.caseId,
      },
    };
  }

  if (evidence.kind === 'capture_denied') {
    if (order.status === 'FAILED') {
      return {
        outcome: 'ALREADY_APPLIED',
        currentStatus: order.status,
        outcomeReason: 'ALREADY_APPLIED',
      };
    }

    const transition = evaluateOrderTransition(order.status, 'FAILED', evidence.source);
    if (!transition.allowed) {
      return reject('INVALID_TRANSITION');
    }

    return {
      outcome: 'APPLIED',
      fromStatus: order.status,
      toStatus: 'FAILED',
      paypalCaptureId: evidence.paypalCaptureId,
      captureStatus: evidence.captureStatus,
      entitlementAction: { kind: 'none' },
    };
  }

  const targetStatus: OrderStatus = evidence.kind === 'refunded' ? 'REFUNDED' : 'REVERSED';

  if (order.status === targetStatus) {
    return {
      outcome: 'ALREADY_APPLIED',
      currentStatus: order.status,
      outcomeReason: 'ALREADY_APPLIED',
    };
  }

  const transition = evaluateOrderTransition(order.status, targetStatus, evidence.source);
  if (!transition.allowed) {
    return reject('INVALID_TRANSITION');
  }

  return {
    outcome: 'APPLIED',
    fromStatus: order.status,
    toStatus: targetStatus,
    paypalCaptureId: evidence.paypalCaptureId,
    captureStatus: evidence.captureStatus,
    entitlementAction: {
      kind: 'revoke',
      revokeReason: evidence.kind === 'refunded' ? 'refund' : 'reversal',
    },
  };
}
