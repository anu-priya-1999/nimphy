import type {
  CreateSubscriptionSessionRequest,
  CreateSubscriptionSessionResult,
  MandateState,
  ProviderSubscriptionStatusResult,
  SubscriptionStatus,
  UpiDebitAfaEvaluation,
} from '@nimphy/payments';

export type CashfreePlanIntervalType = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
export type CashfreePlanType = 'PERIODIC' | 'ON_DEMAND';

export interface CashfreeCreatePlanRequest {
  readonly plan_id: string;
  readonly plan_name: string;
  readonly plan_type: CashfreePlanType;
  readonly plan_currency: 'INR';
  readonly plan_recurring_amount: number;
  readonly plan_max_amount: number;
  readonly plan_max_cycles: number;
  readonly plan_intervals: number;
  readonly plan_interval_type: CashfreePlanIntervalType;
  readonly plan_note?: string;
}

export interface CashfreePlanResponse {
  readonly plan_id: string;
  readonly plan_name?: string;
  readonly plan_type?: string;
  readonly plan_currency?: string;
  readonly plan_recurring_amount?: number;
  readonly plan_max_amount?: number;
  readonly plan_status?: string;
}

export interface CashfreeCustomerDetails {
  readonly customer_name: string;
  readonly customer_email: string;
  readonly customer_phone: string;
}

export interface CashfreeCreateSubscriptionRequest {
  readonly subscription_id: string;
  readonly customer_details: CashfreeCustomerDetails;
  readonly plan_details: {
    readonly plan_id: string;
  };
  readonly authorization_details: {
    readonly authorization_amount: number;
    readonly authorization_amount_refund: boolean;
    readonly payment_methods: readonly ['upi'];
  };
  readonly subscription_meta: {
    readonly return_url: string;
    readonly notification_channel?: readonly ('EMAIL' | 'SMS')[];
  };
  readonly subscription_tags?: Readonly<Record<string, string>>;
}

export type CashfreeSubscriptionStatus =
  | 'INITIALIZED'
  | 'BANK_APPROVAL_PENDING'
  | 'ACTIVE'
  | 'ON_HOLD'
  | 'PAUSED'
  | 'CUSTOMER_PAUSED'
  | 'CANCELLED'
  | 'CUSTOMER_CANCELLED'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'LINK_EXPIRED'
  | 'FAILED';

export interface CashfreeAuthorizationDetailsResponse {
  readonly authorization_status?: string;
  readonly authorization_amount?: number;
  readonly authorization_amount_refund?: boolean;
  readonly payment_method?: {
    readonly upi?: {
      readonly upi_id?: string;
    };
  };
}

export interface CashfreeSubscriptionResponse {
  readonly subscription_id: string;
  readonly cf_subscription_id?: string;
  readonly subscription_session_id?: string | null;
  readonly auth_link?: string | null;
  readonly subscription_status: string;
  readonly subscription_expiry_time?: string | null;
  readonly next_schedule_date?: string | null;
  readonly plan_details?: CashfreePlanResponse;
  readonly authorization_details?: CashfreeAuthorizationDetailsResponse;
  readonly subscription_failure_reason?: string | null;
}

export type CashfreeManageAction = 'PAUSE' | 'ACTIVATE' | 'CANCEL';

export interface CashfreeManageSubscriptionRequest {
  readonly subscription_id: string;
  readonly action: CashfreeManageAction;
}

export interface CashfreeCreateSubscriptionSessionRequest extends CreateSubscriptionSessionRequest {
  readonly customerName?: string;
  readonly customerEmail?: string;
  readonly customerPhone?: string;
}

export interface CashfreeSubscriptionSessionResult extends CreateSubscriptionSessionResult {
  readonly subscriptionSessionId: string;
  readonly cfSubscriptionId: string | null;
  readonly planId: string;
  readonly authorizationAmountMinor: number;
  readonly authorizationAmountRefund: boolean;
  readonly checkoutMode: 'cashfree_hosted_checkout';
  readonly supportedFlows: readonly ['desktop_qr', 'mobile_upi_intent'];
  readonly afaEvaluation: UpiDebitAfaEvaluation;
}

export interface CashfreeSubscriptionStatusResult extends ProviderSubscriptionStatusResult {
  readonly mandateState: MandateState;
  readonly rawProviderStatus: string;
  readonly authorizationStatus: string | null;
  readonly cfSubscriptionId: string | null;
  readonly planId: string | null;
  readonly failureReason: string | null;
}

export const CASHFREE_WEBHOOK_EVENT_TYPES = [
  'SUBSCRIPTION_AUTH_STATUS',
  'SUBSCRIPTION_STATUS_CHANGED',
  'SUBSCRIPTION_PAYMENT_NOTIFICATION_INITIATED',
  'SUBSCRIPTION_PAYMENT_SUCCESS',
  'SUBSCRIPTION_PAYMENT_FAILED',
  'SUBSCRIPTION_PAYMENT_CANCELLED',
  'SUBSCRIPTION_REFUND_STATUS',
] as const;

export type CashfreeWebhookEventType = (typeof CASHFREE_WEBHOOK_EVENT_TYPES)[number];

export interface CashfreeErrorPayload {
  readonly message?: string;
  readonly code?: string;
  readonly type?: string;
}

export interface MappedCashfreeState {
  readonly subscriptionStatus: SubscriptionStatus;
  readonly mandateState: MandateState;
}
