import type { PaymentCurrencyCode } from '@nimphy/domain';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
} from '../errors/payment-error';
import {
  RECOVERABLE_ON_PAYMENT_SUCCESS_STATUSES,
  TRANSITION_TO_PAST_DUE_ON_FAILURE_STATUSES,
  buildCancelRequestFingerprint,
  buildCreateSessionRequestFingerprint,
  type FakeProviderFailureMode,
  type FakeSettlementOutcome,
} from './fake-adapter-support';
import {
  validateCancelSubscriptionRequest,
  validateCreateSubscriptionSessionRequest,
  validateMandatePauseRequest,
  validateMandateResumeRequest,
  validateProviderSubscriptionRef,
  validateRecurringDebitRequest,
  type CancelSubscriptionRequest,
  type CancelSubscriptionResult,
  type CreateSubscriptionSessionRequest,
  type CreateSubscriptionSessionResult,
  type MandatePauseRequest,
  type MandatePauseResult,
  type MandateResumeRequest,
  type MandateResumeResult,
  type MandateState,
  type ProviderCapabilities,
  type ProviderSubscriptionStatusResult,
  type RecurringDebitRequest,
  type RecurringDebitResult,
  type SubscriptionProviderPort,
} from './provider-port';
import { evaluateUpiDebitAfaRequirement } from '../upi-autopay/rbi-rules';
import type {
  PaidBillingInterval,
  RecurringPaymentEventEvidence,
  SettlementEventEvidence,
  SubscriptionStatus,
} from './types';

export interface UpiPreDebitNotificationRecord {
  readonly providerSubscriptionRef: string;
  readonly amountMinor: number;
  readonly scheduledDebitAtIso: string;
  readonly notifiedAtIso: string | null;
  /**
   * Simulation-only indicator of whether `scheduledDebitAtIso - notifiedAtIso >= 24h`.
   * Explicitly `false` when `notifiedAtIso` is omitted so test scenarios cannot
   * falsely claim compliance without a recorded notification timestamp.
   * Separate from production RBI pre-debit compliance enforcement.
   */
  readonly meetsMinimum24hInterval: boolean;
}

const RBI_MIN_PRE_DEBIT_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

function parseValidIsoTimestampMs(value: unknown, fieldName: string, providerKey: string): number {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_REGEX.test(value)) {
    throw new PaymentConfigError(`${fieldName} must be a valid ISO-8601 timestamp`, {
      providerKey,
    });
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new PaymentConfigError(`${fieldName} must be a valid ISO-8601 timestamp`, {
      providerKey,
    });
  }
  return ms;
}

interface StoredUpiMandate {
  readonly providerSubscriptionRef: string;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  status: SubscriptionStatus;
  mandateState: MandateState;
  currentPeriodStartIso: string | null;
  currentPeriodEndIso: string | null;
  readonly authorizationUrl: string;
}

interface StoredUpiCancellation {
  readonly requestFingerprint: string;
  readonly result: CancelSubscriptionResult;
}

interface StoredUpiPause {
  readonly requestFingerprint: string;
  readonly result: MandatePauseResult;
}

interface StoredUpiResume {
  readonly requestFingerprint: string;
  readonly result: MandateResumeResult;
}

interface StoredUpiDebit {
  readonly requestFingerprint: string;
  readonly result: RecurringDebitResult;
}

function throwConfiguredFailure(
  mode: FakeProviderFailureMode,
  providerKey: string,
  correlationId?: string,
): void {
  switch (mode) {
    case 'none':
      return;
    case 'unavailable':
      throw new PaymentProviderUnavailableError('Simulated PSP temporary unavailability', {
        providerKey,
        correlationId,
        retryable: true,
      });
    case 'auth':
      throw new PaymentProviderAuthError('Simulated PSP authentication failure', {
        providerKey,
        correlationId,
      });
    case 'rejected':
      throw new PaymentProviderRejectedError('Simulated PSP request rejection', {
        providerKey,
        correlationId,
      });
    case 'response_invalid':
      throw new PaymentProviderResponseInvalidError('Simulated malformed PSP response', {
        providerKey,
        correlationId,
      });
  }
}

/**
 * Deterministic fake adapter simulating an Indian UPI AutoPay PSP (Cashfree/Razorpay).
 * Supports INR only, RBI 24h pre-debit notifications, customer UPI-app mandate
 * pause/revocation, idempotent replays, payment failure, and settlement lag.
 * Zero network I/O and zero wall-clock calls.
 */
export class FakeUpiAutoPayAdapter implements SubscriptionProviderPort {
  readonly providerKey: string;
  readonly supportedCurrencies: readonly PaymentCurrencyCode[] = ['INR'];
  readonly capabilities: ProviderCapabilities;

  private readonly byRef = new Map<string, StoredUpiMandate>();
  private readonly byIdempotencyKey = new Map<string, StoredUpiMandate>();
  private readonly cancelByIdempotencyKey = new Map<string, StoredUpiCancellation>();
  private readonly pauseByIdempotencyKey = new Map<string, StoredUpiPause>();
  private readonly resumeByIdempotencyKey = new Map<string, StoredUpiResume>();
  private readonly debitByIdempotencyKey = new Map<string, StoredUpiDebit>();
  private readonly preDebitNotifications: UpiPreDebitNotificationRecord[] = [];
  private readonly paymentEvents = new Map<string, RecurringPaymentEventEvidence[]>();
  private readonly settlementEvents = new Map<string, SettlementEventEvidence[]>();
  private failureMode: FakeProviderFailureMode = 'none';
  private nextDebitOutcome: 'success' | 'failure' = 'success';
  private nextDebitFailureCode: string | null = null;
  private sequence = 0;
  private paymentSequence = 0;

  constructor(options?: {
    readonly providerKey?: string;
    readonly supportedBillingIntervals?: readonly PaidBillingInterval[];
    readonly failureMode?: FakeProviderFailureMode;
  }) {
    this.providerKey = options?.providerKey ?? 'fake_upi_autopay';
    this.failureMode = options?.failureMode ?? 'none';
    this.capabilities = {
      supportedCurrencies: this.supportedCurrencies,
      supportedBillingIntervals: options?.supportedBillingIntervals ?? ['monthly', 'annual'],
      supportsPreDebitNotification: true,
      supportsCustomerMandatePause: true,
      supportsCancelAtPeriodEnd: true,
      supportsImmediateCancel: true,
      supportsSettlementLookup: false,
    };
  }

  setFailureMode(mode: FakeProviderFailureMode): void {
    this.failureMode = mode;
  }

  setNextDebitOutcome(outcome: 'success' | 'failure', failureCode?: string): void {
    this.nextDebitOutcome = outcome;
    this.nextDebitFailureCode = failureCode ?? null;
  }

  async createSubscriptionSession(
    request: CreateSubscriptionSessionRequest,
  ): Promise<CreateSubscriptionSessionResult> {
    validateCreateSubscriptionSessionRequest(request, this);
    throwConfiguredFailure(this.failureMode, this.providerKey, request.correlationId);

    const fingerprint = buildCreateSessionRequestFingerprint(request);
    const existing = this.byIdempotencyKey.get(request.idempotencyKey);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `Idempotency key "${request.idempotencyKey}" already used with different parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return {
        providerKey: this.providerKey,
        providerSubscriptionRef: existing.providerSubscriptionRef,
        authorizationUrl: existing.authorizationUrl,
        providerStatus: existing.status,
      };
    }

    this.sequence += 1;
    const ref = `upi_mandate_${this.sequence}`;
    const record: StoredUpiMandate = {
      providerSubscriptionRef: ref,
      idempotencyKey: request.idempotencyKey,
      requestFingerprint: fingerprint,
      amountMinor: request.amountMinor,
      currency: request.currency,
      status: 'AUTHORIZATION_PENDING',
      mandateState: 'PENDING_AUTHORIZATION',
      currentPeriodStartIso: null,
      currentPeriodEndIso: null,
      authorizationUrl: `https://fake-upi.invalid/mandate/${ref}`,
    };

    this.byRef.set(ref, record);
    this.byIdempotencyKey.set(request.idempotencyKey, record);

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      authorizationUrl: record.authorizationUrl,
      providerStatus: record.status,
    };
  }

  async getSubscriptionStatus(
    providerSubscriptionRef: string,
  ): Promise<ProviderSubscriptionStatusResult> {
    validateProviderSubscriptionRef(providerSubscriptionRef, this.providerKey);
    throwConfiguredFailure(this.failureMode, this.providerKey);

    const record = this.byRef.get(providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(`Unknown UPI mandate reference "${providerSubscriptionRef}"`, {
        providerKey: this.providerKey,
      });
    }

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      providerStatus: record.status,
      currentPeriodStartIso: record.currentPeriodStartIso,
      currentPeriodEndIso: record.currentPeriodEndIso,
    };
  }

  async cancelSubscription(request: CancelSubscriptionRequest): Promise<CancelSubscriptionResult> {
    validateCancelSubscriptionRequest(request, this);
    throwConfiguredFailure(this.failureMode, this.providerKey, request.correlationId);

    const fingerprint = buildCancelRequestFingerprint(
      request.providerSubscriptionRef,
      request.cancelAtPeriodEnd,
    );
    const existingCancel = this.cancelByIdempotencyKey.get(request.idempotencyKey);
    if (existingCancel) {
      if (existingCancel.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `Cancellation idempotency key "${request.idempotencyKey}" already used with different parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return { ...existingCancel.result };
    }

    const record = this.byRef.get(request.providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(
        `Unknown UPI mandate reference "${request.providerSubscriptionRef}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    record.status = request.cancelAtPeriodEnd ? 'CANCELLED_AT_PERIOD_END' : 'CANCELLED_IMMEDIATELY';
    if (!request.cancelAtPeriodEnd) {
      record.mandateState = 'REVOKED';
    }

    const result: CancelSubscriptionResult = {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      providerStatus: record.status,
    };
    this.cancelByIdempotencyKey.set(request.idempotencyKey, {
      requestFingerprint: fingerprint,
      result,
    });
    return { ...result };
  }

  async pauseMandate(request: MandatePauseRequest): Promise<MandatePauseResult> {
    validateMandatePauseRequest(request, this);
    throwConfiguredFailure(this.failureMode, this.providerKey, request.correlationId);

    const fingerprint = JSON.stringify([request.providerSubscriptionRef, request.reason ?? null]);
    const existing = this.pauseByIdempotencyKey.get(request.idempotencyKey);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `Pause idempotency key "${request.idempotencyKey}" already used with different parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return { ...existing.result };
    }

    const record = this.requireRecord(request.providerSubscriptionRef);
    if (record.mandateState !== 'ACTIVE') {
      throw new PaymentProviderRejectedError(
        `Cannot pause UPI mandate in state "${record.mandateState}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    record.mandateState = 'PAUSED';
    const result: MandatePauseResult = {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      mandateState: record.mandateState,
      providerStatus: record.status,
    };
    this.pauseByIdempotencyKey.set(request.idempotencyKey, {
      requestFingerprint: fingerprint,
      result,
    });
    return { ...result };
  }

  async resumeMandate(request: MandateResumeRequest): Promise<MandateResumeResult> {
    validateMandateResumeRequest(request, this);
    throwConfiguredFailure(this.failureMode, this.providerKey, request.correlationId);

    const fingerprint = JSON.stringify([request.providerSubscriptionRef]);
    const existing = this.resumeByIdempotencyKey.get(request.idempotencyKey);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `Resume idempotency key "${request.idempotencyKey}" already used with different parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return { ...existing.result };
    }

    const record = this.requireRecord(request.providerSubscriptionRef);
    if (record.mandateState !== 'PAUSED') {
      throw new PaymentProviderRejectedError(
        `Cannot resume UPI mandate in state "${record.mandateState}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    record.mandateState = 'ACTIVE';
    const result: MandateResumeResult = {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      mandateState: record.mandateState,
      providerStatus: record.status,
    };
    this.resumeByIdempotencyKey.set(request.idempotencyKey, {
      requestFingerprint: fingerprint,
      result,
    });
    return { ...result };
  }

  async initiateRecurringDebit(request: RecurringDebitRequest): Promise<RecurringDebitResult> {
    validateRecurringDebitRequest(request, this);
    throwConfiguredFailure(this.failureMode, this.providerKey, request.correlationId);

    const fingerprint = JSON.stringify([
      request.providerSubscriptionRef,
      request.billingCycleNumber,
      request.amountMinor,
      request.currency,
    ]);
    const existing = this.debitByIdempotencyKey.get(request.idempotencyKey);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `Recurring debit idempotency key "${request.idempotencyKey}" already used with different parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return { ...existing.result };
    }

    const record = this.requireRecord(request.providerSubscriptionRef);
    if (record.mandateState !== 'ACTIVE') {
      throw new PaymentProviderRejectedError(
        `Cannot initiate recurring debit when mandate state is "${record.mandateState}"`,
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    if (request.amountMinor > record.amountMinor) {
      throw new PaymentProviderRejectedError(
        'Requested recurring debit exceeds authorized UPI mandate amount',
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const afaCheck = evaluateUpiDebitAfaRequirement(request.amountMinor, request.currency);
    if (afaCheck.requiresPerCycleAfa && !request.afaVerified) {
      throw new PaymentProviderRejectedError(
        'Recurring debit above ₹15,000 requires verified per-cycle AFA',
        { providerKey: this.providerKey, correlationId: request.correlationId },
      );
    }

    const evidence = this.simulateRecurringDebitForTest(
      request.providerSubscriptionRef,
      this.nextDebitOutcome,
      this.nextDebitFailureCode ?? undefined,
    );

    const result: RecurringDebitResult = {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      providerPaymentRef: evidence.providerPaymentRef,
      status: evidence.event === 'PAYMENT_SUCCEEDED' ? 'SUCCESSFUL' : 'FAILED',
      failureCode: evidence.failureCode ?? null,
    };
    this.debitByIdempotencyKey.set(request.idempotencyKey, {
      requestFingerprint: fingerprint,
      result,
    });
    return { ...result };
  }

  getMandateState(providerSubscriptionRef: string): MandateState {
    return this.requireRecord(providerSubscriptionRef).mandateState;
  }

  authorizeMandateForTest(
    providerSubscriptionRef: string,
    periodStartIso: string,
    periodEndIso: string,
  ): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'ACTIVE';
    record.mandateState = 'ACTIVE';
    record.currentPeriodStartIso = periodStartIso;
    record.currentPeriodEndIso = periodEndIso;
  }

  revokeMandateFromUpiAppForTest(providerSubscriptionRef: string): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'SUSPENDED_OR_REVOKED';
    record.mandateState = 'REVOKED';
  }

  expireMandateForTest(providerSubscriptionRef: string): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'EXPIRED';
    record.mandateState = 'EXPIRED';
  }

  /**
   * Deterministic test-only simulation of a UPI AutoPay pre-debit notification.
   * Validates `scheduledDebitAtIso` (and optional `notifiedAtIso`) and never
   * reports interval compliance unless an explicit `notifiedAtIso` at least
   * 24 hours prior to `scheduledDebitAtIso` is provided.
   * Kept explicitly separate from production compliance enforcement.
   */
  simulatePreDebitNotificationForTest(
    providerSubscriptionRef: string,
    scheduledDebitAtIso: string,
    notifiedAtIso?: string,
  ): UpiPreDebitNotificationRecord {
    const record = this.requireRecord(providerSubscriptionRef);
    const scheduledMs = parseValidIsoTimestampMs(
      scheduledDebitAtIso,
      'scheduledDebitAtIso',
      this.providerKey,
    );

    let resolvedNotifiedAtIso: string | null = null;
    let meetsMinimum24hInterval = false;

    if (notifiedAtIso !== undefined) {
      const notifiedMs = parseValidIsoTimestampMs(notifiedAtIso, 'notifiedAtIso', this.providerKey);
      if (notifiedMs > scheduledMs) {
        throw new PaymentConfigError('notifiedAtIso cannot be later than scheduledDebitAtIso', {
          providerKey: this.providerKey,
        });
      }
      resolvedNotifiedAtIso = notifiedAtIso;
      meetsMinimum24hInterval = scheduledMs - notifiedMs >= RBI_MIN_PRE_DEBIT_INTERVAL_MS;
    }

    const pdn: UpiPreDebitNotificationRecord = {
      providerSubscriptionRef: record.providerSubscriptionRef,
      amountMinor: record.amountMinor,
      scheduledDebitAtIso,
      notifiedAtIso: resolvedNotifiedAtIso,
      meetsMinimum24hInterval,
    };
    this.preDebitNotifications.push(pdn);
    return pdn;
  }

  simulateRecurringDebitForTest(
    providerSubscriptionRef: string,
    outcome: 'success' | 'failure',
    failureCode?: string,
  ): RecurringPaymentEventEvidence {
    const record = this.requireRecord(providerSubscriptionRef);
    this.paymentSequence += 1;
    const providerPaymentRef = `upi_pay_${this.paymentSequence}`;

    if (outcome === 'failure') {
      if (TRANSITION_TO_PAST_DUE_ON_FAILURE_STATUSES.has(record.status)) {
        record.status = 'PAST_DUE';
      }
    } else if (RECOVERABLE_ON_PAYMENT_SUCCESS_STATUSES.has(record.status)) {
      record.status = 'ACTIVE';
    }

    const evidence: RecurringPaymentEventEvidence = {
      event: outcome === 'success' ? 'PAYMENT_SUCCEEDED' : 'DEBIT_FAILED',
      providerKey: this.providerKey,
      providerPaymentRef,
      amountMinor: record.amountMinor,
      currency: record.currency,
      failureCode: outcome === 'failure' ? (failureCode ?? 'UPI_DEBIT_DECLINED') : null,
    };

    const existing = this.paymentEvents.get(providerSubscriptionRef) ?? [];
    existing.push(evidence);
    this.paymentEvents.set(providerSubscriptionRef, existing);
    return evidence;
  }

  simulateSettlementForTest(
    providerPaymentRef: string,
    grossAmountMinor: number,
    outcome: FakeSettlementOutcome,
    providerFeeMinor = 0,
    taxOrDeductionMinor = 0,
    payoutRef?: string,
  ): SettlementEventEvidence {
    if (!Number.isSafeInteger(grossAmountMinor) || grossAmountMinor <= 0) {
      throw new PaymentConfigError('grossAmountMinor must be a positive safe integer', {
        providerKey: this.providerKey,
      });
    }
    if (!Number.isSafeInteger(providerFeeMinor) || providerFeeMinor < 0) {
      throw new PaymentConfigError('providerFeeMinor must be a non-negative safe integer', {
        providerKey: this.providerKey,
      });
    }
    if (!Number.isSafeInteger(taxOrDeductionMinor) || taxOrDeductionMinor < 0) {
      throw new PaymentConfigError('taxOrDeductionMinor must be a non-negative safe integer', {
        providerKey: this.providerKey,
      });
    }
    if (providerFeeMinor + taxOrDeductionMinor > grossAmountMinor) {
      throw new PaymentConfigError(
        'providerFeeMinor + taxOrDeductionMinor cannot exceed grossAmountMinor',
        { providerKey: this.providerKey },
      );
    }

    const netSettlementMinor =
      outcome === 'completed' ? grossAmountMinor - providerFeeMinor - taxOrDeductionMinor : 0;

    const eventMap: Readonly<Record<FakeSettlementOutcome, SettlementEventEvidence['event']>> = {
      pending: 'PAYOUT_REINITIATED',
      delayed: 'PAYOUT_HELD',
      completed: 'PAYOUT_CREDITED',
      failed: 'PAYOUT_FAILED',
    };

    const evidence: SettlementEventEvidence = {
      event: eventMap[outcome],
      providerKey: this.providerKey,
      providerPaymentRef,
      providerPayoutRef:
        outcome === 'completed' ? (payoutRef ?? `upi_payout_${providerPaymentRef}`) : null,
      grossAmountMinor,
      grossCurrency: 'INR',
      providerFeeMinor,
      taxOrDeductionMinor,
      fxRate: null,
      netSettlementMinor,
      settlementCurrency: 'INR',
      reconciliationDiffMinor: null,
    };

    const existing = this.settlementEvents.get(providerPaymentRef) ?? [];
    existing.push(evidence);
    this.settlementEvents.set(providerPaymentRef, existing);
    return evidence;
  }

  getPreDebitNotifications(): readonly UpiPreDebitNotificationRecord[] {
    return [...this.preDebitNotifications];
  }

  getSimulatedPayments(providerSubscriptionRef: string): readonly RecurringPaymentEventEvidence[] {
    return [...(this.paymentEvents.get(providerSubscriptionRef) ?? [])];
  }

  getSimulatedSettlements(providerPaymentRef: string): readonly SettlementEventEvidence[] {
    return [...(this.settlementEvents.get(providerPaymentRef) ?? [])];
  }

  private requireRecord(providerSubscriptionRef: string): StoredUpiMandate {
    const record = this.byRef.get(providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(`Unknown UPI mandate reference "${providerSubscriptionRef}"`, {
        providerKey: this.providerKey,
      });
    }
    return record;
  }
}
