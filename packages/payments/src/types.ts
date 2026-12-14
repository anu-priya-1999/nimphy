import type { CaseId, CurrencyCode, OrderId, PricePointId, UserId } from '@nimphy/domain';

export const ORDER_STATUSES = [
  'CREATED',
  'APPROVAL_PENDING',
  'APPROVED',
  'CAPTURE_REQUESTED',
  'COMPLETED',
  'FAILED',
  'EXPIRED',
  'REFUNDED',
  'REVERSED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const OPEN_ORDER_STATUSES = [
  'CREATED',
  'APPROVAL_PENDING',
  'APPROVED',
  'CAPTURE_REQUESTED',
] as const;

export type OpenOrderStatus = (typeof OPEN_ORDER_STATUSES)[number];

export const UNPAID_EXPIRABLE_ORDER_STATUSES = ['CREATED', 'APPROVAL_PENDING', 'APPROVED'] as const;

export type UnpaidExpirableOrderStatus = (typeof UNPAID_EXPIRABLE_ORDER_STATUSES)[number];

export const PAYMENT_EVENT_PROCESSING_STATUSES = [
  'RECEIVED',
  'FAILED_RETRYABLE',
  'PROCESSED',
  'IGNORED',
  'REJECTED',
  'FAILED_TERMINAL',
] as const;

export type PaymentEventProcessingStatus = (typeof PAYMENT_EVENT_PROCESSING_STATUSES)[number];

export const FINAL_PAYMENT_EVENT_PROCESSING_STATUSES = [
  'PROCESSED',
  'IGNORED',
  'REJECTED',
  'FAILED_TERMINAL',
] as const;

export type FinalPaymentEventProcessingStatus =
  (typeof FINAL_PAYMENT_EVENT_PROCESSING_STATUSES)[number];

export const ENTITLEMENT_SCOPES = ['dossier_export'] as const;
export type EntitlementScope = (typeof ENTITLEMENT_SCOPES)[number];

export const ENTITLEMENT_STATUSES = ['active', 'revoked'] as const;
export type EntitlementStatus = (typeof ENTITLEMENT_STATUSES)[number];

export const ENTITLEMENT_REVOKE_REASONS = [
  'refund',
  'reversal',
  'case_deleted',
  'account_deleted',
  'operator',
] as const;
export type EntitlementRevokeReason = (typeof ENTITLEMENT_REVOKE_REASONS)[number];

export const SETTLEMENT_EVIDENCE_SOURCES = [
  'capture_response',
  'webhook',
  'reconciliation',
] as const;

export type SettlementEvidenceSource = (typeof SETTLEMENT_EVIDENCE_SOURCES)[number];

export type OrderTransitionEvidence =
  | SettlementEvidenceSource
  | 'create_response'
  | 'create_error'
  | 'capture_cas'
  | 'capture_cas_stale_lease'
  | 'ttl_expiry'
  | 'reconciliation_expiry'
  | 'case_deletion';

export type EntitlementTransitionEffect = 'none' | 'grant' | 'revoke';

export interface OrderSnapshot {
  readonly id: OrderId;
  readonly userId: UserId;
  readonly caseId: CaseId | null;
  readonly pricePointId: PricePointId;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly status: OrderStatus;
  readonly paypalOrderId: string | null;
  readonly paypalCaptureId: string | null;
  readonly captureStatus: string | null;
}

export type SettlementEvidenceKind =
  | 'capture_completed'
  | 'capture_pending'
  | 'capture_denied'
  | 'refunded'
  | 'reversed';

export interface SettlementEvidence {
  readonly source: SettlementEvidenceSource;
  readonly kind: SettlementEvidenceKind;
  readonly paypalOrderId: string;
  readonly paypalCaptureId: string;
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
  readonly payeeMerchantId: string;
  readonly captureStatus: string;
}

export interface SettlementConfig {
  readonly expectedPayeeMerchantId: string;
}

export type SettlementEntitlementAction =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'grant';
      readonly scope: EntitlementScope;
      readonly caseId: CaseId | null;
    }
  | {
      readonly kind: 'revoke';
      readonly revokeReason: 'refund' | 'reversal';
    };

export type SettlementRejectionReason =
  | 'INVALID_EVIDENCE'
  | 'PAYPAL_ORDER_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'PAYEE_MISMATCH'
  | 'CAPTURE_ID_MISMATCH'
  | 'UNEXPECTED_CAPTURE'
  | 'INVALID_TRANSITION'
  | 'CASE_PURGED_BEFORE_GRANT';

export type SettlementDecision =
  | {
      readonly outcome: 'APPLIED';
      readonly fromStatus: OrderStatus;
      readonly toStatus: OrderStatus;
      readonly paypalCaptureId: string;
      readonly captureStatus: string;
      readonly entitlementAction: SettlementEntitlementAction;
    }
  | {
      readonly outcome: 'ALREADY_APPLIED';
      readonly currentStatus: OrderStatus;
      readonly outcomeReason: 'ALREADY_APPLIED';
    }
  | {
      readonly outcome: 'PENDING';
      readonly currentStatus: OrderStatus;
      readonly captureStatus: string;
      readonly entitlementAction: { readonly kind: 'none' };
    }
  | {
      readonly outcome: 'REJECTED';
      readonly reason: SettlementRejectionReason;
      readonly reviewFlag: string;
      readonly entitlementAction: { readonly kind: 'none' };
    };
