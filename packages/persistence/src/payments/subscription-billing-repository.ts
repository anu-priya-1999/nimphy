import {
  parsePaymentCurrencyCode,
  parseRecurringPaymentId,
  parseSettlementRecordId,
  parseSubscriptionId,
  parseUserId,
  type RecurringPaymentId,
  type SubscriptionId,
  type UserId,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  CreateRecurringPaymentInput,
  CreateSettlementRecordInput,
  PersistedRecurringPaymentStatus,
  PersistedSettlementStatus,
  RecurringPaymentRecord,
  SettlementRecord,
  SubscriptionBillingRepository,
} from './types';

interface RecurringPaymentRow {
  id: string;
  subscription_id: string;
  user_id: string;
  billing_cycle_number: number;
  attempt_number: number;
  billing_period_start: Date | string | null;
  billing_period_end: Date | string | null;
  amount_minor: string | number;
  currency: string;
  fx_snapshot: Record<string, unknown> | null;
  status: PersistedRecurringPaymentStatus;
  provider_key: string | null;
  provider_payment_ref: string | null;
  provider_mandate_ref: string | null;
  failure_code: string | null;
  initiated_at: Date | string;
  completed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface SettlementRow {
  id: string;
  recurring_payment_id: string;
  subscription_id: string;
  user_id: string;
  provider_key: string;
  provider_payment_ref: string | null;
  provider_payout_ref: string | null;
  gross_amount_minor: string | number;
  gross_currency: string;
  provider_fee_minor: string | number;
  tax_or_deduction_minor: string | number;
  fx_rate: string | null;
  net_settlement_minor: string | number;
  settlement_currency: string;
  status: PersistedSettlementStatus;
  expected_settlement_date: Date | string | null;
  actual_settlement_date: Date | string | null;
  reconciliation_diff_minor: string | number | null;
  reconciliation_notes: string | null;
  reconciled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function toNullableDate(value: Date | string | null): Date | null {
  return value === null ? null : toDate(value);
}

function mapRecurringPaymentRow(row: RecurringPaymentRow): RecurringPaymentRecord {
  return {
    id: parseRecurringPaymentId(row.id),
    subscriptionId: parseSubscriptionId(row.subscription_id),
    userId: parseUserId(row.user_id),
    billingCycleNumber: Number(row.billing_cycle_number),
    attemptNumber: Number(row.attempt_number),
    billingPeriodStart: toNullableDate(row.billing_period_start),
    billingPeriodEnd: toNullableDate(row.billing_period_end),
    amountMinor: Number(row.amount_minor),
    currency: parsePaymentCurrencyCode(row.currency),
    fxSnapshot: row.fx_snapshot,
    status: row.status,
    providerKey: row.provider_key,
    providerPaymentRef: row.provider_payment_ref,
    providerMandateRef: row.provider_mandate_ref,
    failureCode: row.failure_code,
    initiatedAt: toDate(row.initiated_at),
    completedAt: toNullableDate(row.completed_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

function mapSettlementRow(row: SettlementRow): SettlementRecord {
  return {
    id: parseSettlementRecordId(row.id),
    recurringPaymentId: parseRecurringPaymentId(row.recurring_payment_id),
    subscriptionId: parseSubscriptionId(row.subscription_id),
    userId: parseUserId(row.user_id),
    providerKey: row.provider_key,
    providerPaymentRef: row.provider_payment_ref,
    providerPayoutRef: row.provider_payout_ref,
    grossAmountMinor: Number(row.gross_amount_minor),
    grossCurrency: parsePaymentCurrencyCode(row.gross_currency),
    providerFeeMinor: Number(row.provider_fee_minor),
    taxOrDeductionMinor: Number(row.tax_or_deduction_minor),
    fxRate: row.fx_rate,
    netSettlementMinor: Number(row.net_settlement_minor),
    settlementCurrency: parsePaymentCurrencyCode(row.settlement_currency),
    status: row.status,
    expectedSettlementDate: toNullableDate(row.expected_settlement_date),
    actualSettlementDate: toNullableDate(row.actual_settlement_date),
    reconciliationDiffMinor:
      row.reconciliation_diff_minor === null ? null : Number(row.reconciliation_diff_minor),
    reconciliationNotes: row.reconciliation_notes,
    reconciledAt: toNullableDate(row.reconciled_at),
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

const RECURRING_PAYMENT_COLUMNS = `
  id, subscription_id, user_id, billing_cycle_number, attempt_number,
  billing_period_start, billing_period_end, amount_minor, currency, fx_snapshot,
  status, provider_key, provider_payment_ref, provider_mandate_ref, failure_code,
  initiated_at, completed_at, created_at, updated_at
`;

const SETTLEMENT_COLUMNS = `
  id, recurring_payment_id, subscription_id, user_id, provider_key,
  provider_payment_ref, provider_payout_ref, gross_amount_minor, gross_currency,
  provider_fee_minor, tax_or_deduction_minor, fx_rate, net_settlement_minor,
  settlement_currency, status, expected_settlement_date, actual_settlement_date,
  reconciliation_diff_minor, reconciliation_notes, reconciled_at, created_at, updated_at
`;

export class PgSubscriptionBillingRepository implements SubscriptionBillingRepository {
  constructor(private readonly client: SqlQueryClient) {}

  async createRecurringPayment(
    input: CreateRecurringPaymentInput,
  ): Promise<RecurringPaymentRecord> {
    const currency = parsePaymentCurrencyCode(input.currency);
    const res = await this.client.query<RecurringPaymentRow>(
      `INSERT INTO recurring_payments (
         subscription_id, user_id, billing_cycle_number, attempt_number,
         billing_period_start, billing_period_end, amount_minor, currency,
         fx_snapshot, status, provider_key, provider_payment_ref, provider_mandate_ref
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'INITIATED', $10, $11, $12)
       RETURNING ${RECURRING_PAYMENT_COLUMNS}`,
      [
        input.subscriptionId,
        input.userId,
        input.billingCycleNumber,
        input.attemptNumber ?? 1,
        input.billingPeriodStart ? input.billingPeriodStart.toISOString() : null,
        input.billingPeriodEnd ? input.billingPeriodEnd.toISOString() : null,
        input.amountMinor,
        currency,
        input.fxSnapshot ? JSON.stringify(input.fxSnapshot) : null,
        input.providerKey ?? null,
        input.providerPaymentRef ?? null,
        input.providerMandateRef ?? null,
      ],
    );
    return mapRecurringPaymentRow(res.rows[0]!);
  }

  async getRecurringPaymentByIdForUser(input: {
    readonly id: RecurringPaymentId;
    readonly userId: UserId;
  }): Promise<RecurringPaymentRecord | null> {
    const res = await this.client.query<RecurringPaymentRow>(
      `SELECT ${RECURRING_PAYMENT_COLUMNS}
       FROM recurring_payments
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [input.id, input.userId],
    );
    const row = res.rows[0];
    return row ? mapRecurringPaymentRow(row) : null;
  }

  async listRecurringPaymentsForSubscription(input: {
    readonly subscriptionId: SubscriptionId;
    readonly userId: UserId;
  }): Promise<readonly RecurringPaymentRecord[]> {
    const res = await this.client.query<RecurringPaymentRow>(
      `SELECT ${RECURRING_PAYMENT_COLUMNS}
       FROM recurring_payments
       WHERE subscription_id = $1 AND user_id = $2
       ORDER BY billing_cycle_number DESC, attempt_number DESC`,
      [input.subscriptionId, input.userId],
    );
    return res.rows.map(mapRecurringPaymentRow);
  }

  async createSettlementRecord(input: CreateSettlementRecordInput): Promise<SettlementRecord> {
    const grossCurrency = parsePaymentCurrencyCode(input.grossCurrency);
    const settlementCurrency = parsePaymentCurrencyCode(input.settlementCurrency);
    const res = await this.client.query<SettlementRow>(
      `INSERT INTO settlement_records (
         recurring_payment_id, subscription_id, user_id, provider_key,
         provider_payment_ref, provider_payout_ref, gross_amount_minor, gross_currency,
         provider_fee_minor, tax_or_deduction_minor, fx_rate, net_settlement_minor,
         settlement_currency, status, expected_settlement_date
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
         'SETTLEMENT_PENDING', $14
       )
       RETURNING ${SETTLEMENT_COLUMNS}`,
      [
        input.recurringPaymentId,
        input.subscriptionId,
        input.userId,
        input.providerKey,
        input.providerPaymentRef ?? null,
        input.providerPayoutRef ?? null,
        input.grossAmountMinor,
        grossCurrency,
        input.providerFeeMinor ?? 0,
        input.taxOrDeductionMinor ?? 0,
        input.fxRate ?? null,
        input.netSettlementMinor,
        settlementCurrency,
        input.expectedSettlementDate ? input.expectedSettlementDate.toISOString() : null,
      ],
    );
    return mapSettlementRow(res.rows[0]!);
  }

  async getSettlementByRecurringPaymentId(
    recurringPaymentId: RecurringPaymentId,
  ): Promise<SettlementRecord | null> {
    const res = await this.client.query<SettlementRow>(
      `SELECT ${SETTLEMENT_COLUMNS}
       FROM settlement_records
       WHERE recurring_payment_id = $1
       LIMIT 1`,
      [recurringPaymentId],
    );
    const row = res.rows[0];
    return row ? mapSettlementRow(row) : null;
  }

  async getSettlementByRecurringPaymentIdForUser(input: {
    readonly recurringPaymentId: RecurringPaymentId;
    readonly userId: UserId;
  }): Promise<SettlementRecord | null> {
    const res = await this.client.query<SettlementRow>(
      `SELECT ${SETTLEMENT_COLUMNS}
       FROM settlement_records
       WHERE recurring_payment_id = $1 AND user_id = $2
       LIMIT 1`,
      [input.recurringPaymentId, input.userId],
    );
    const row = res.rows[0];
    return row ? mapSettlementRow(row) : null;
  }
}

export function createPgSubscriptionBillingRepository(
  pool: DatabasePool,
): SubscriptionBillingRepository {
  return new PgSubscriptionBillingRepository(pool);
}
