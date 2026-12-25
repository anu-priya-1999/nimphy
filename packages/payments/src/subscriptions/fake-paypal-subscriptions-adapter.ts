import {
  isSupportedPaymentCurrency,
  type PaymentCurrencyCode,
  type SubscriptionId,
} from '@nimphy/domain';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
} from '../errors/payment-error';
import { derivePayPalSubscriptionRequestId } from '../paypal/request-id';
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
  validateProviderSubscriptionRef,
  type CancelSubscriptionRequest,
  type CancelSubscriptionResult,
  type CreateSubscriptionSessionRequest,
  type CreateSubscriptionSessionResult,
  type ProviderCapabilities,
  type ProviderSubscriptionStatusResult,
  type SubscriptionProviderPort,
} from './provider-port';
import type {
  RecurringPaymentEventEvidence,
  SettlementEventEvidence,
  SubscriptionStatus,
} from './types';

interface StoredPayPalSubscription {
  readonly subscriptionId: SubscriptionId;
  readonly providerSubscriptionRef: string;
  readonly paypalRequestId: string;
  readonly requestFingerprint: string;
  readonly amountMinor: number;
  readonly currency: PaymentCurrencyCode;
  status: SubscriptionStatus;
  currentPeriodStartIso: string | null;
  currentPeriodEndIso: string | null;
  readonly authorizationUrl: string;
}

interface StoredPayPalCancellation {
  readonly requestFingerprint: string;
  readonly result: CancelSubscriptionResult;
}

function throwPayPalFailure(
  mode: FakeProviderFailureMode,
  providerKey: string,
  correlationId?: string,
): void {
  switch (mode) {
    case 'none':
      return;
    case 'unavailable':
      throw new PaymentProviderUnavailableError('Simulated PayPal API temporary unavailability', {
        providerKey,
        correlationId,
        retryable: true,
      });
    case 'auth':
      throw new PaymentProviderAuthError('Simulated PayPal OAuth2 token rejection', {
        providerKey,
        correlationId,
      });
    case 'rejected':
      throw new PaymentProviderRejectedError('Simulated PayPal subscription request rejection', {
        providerKey,
        correlationId,
      });
    case 'response_invalid':
      throw new PaymentProviderResponseInvalidError('Simulated malformed PayPal API payload', {
        providerKey,
        correlationId,
      });
  }
}

function isValidPositiveDecimalString(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d+(\.\d+)?$/.test(value) &&
    Number.isFinite(Number(value)) &&
    Number(value) > 0
  );
}

/**
 * Deterministic fake adapter simulating International PayPal Subscriptions.
 * Rejects INR fail-closed, uses PayPal-specific 36-char UUIDv5 `PayPal-Request-Id`
 * derivation, and supports idempotent replays, suspension/revocation, renewal failure,
 * and cross-border FX settlement lag simulation. Zero network I/O and zero wall-clock calls.
 */
export class FakePayPalSubscriptionsAdapter implements SubscriptionProviderPort {
  readonly providerKey = 'fake_paypal_subscriptions';
  readonly supportedCurrencies: readonly PaymentCurrencyCode[] = [
    'USD',
    'EUR',
    'GBP',
    'CAD',
    'AUD',
  ];
  readonly capabilities: ProviderCapabilities = {
    supportedCurrencies: this.supportedCurrencies,
    supportedBillingIntervals: ['monthly', 'annual'],
    supportsPreDebitNotification: false,
    supportsCustomerMandatePause: false,
    supportsCancelAtPeriodEnd: true,
    supportsImmediateCancel: true,
    supportsSettlementLookup: false,
  };

  private readonly byRef = new Map<string, StoredPayPalSubscription>();
  private readonly byPayPalRequestId = new Map<string, StoredPayPalSubscription>();
  private readonly cancelByPayPalRequestId = new Map<string, StoredPayPalCancellation>();
  private readonly paymentEvents = new Map<string, RecurringPaymentEventEvidence[]>();
  private readonly settlementEvents = new Map<string, SettlementEventEvidence[]>();
  private failureMode: FakeProviderFailureMode = 'none';
  private sequence = 0;
  private saleSequence = 0;

  constructor(options?: { readonly failureMode?: FakeProviderFailureMode }) {
    this.failureMode = options?.failureMode ?? 'none';
  }

  setFailureMode(mode: FakeProviderFailureMode): void {
    this.failureMode = mode;
  }

  async createSubscriptionSession(
    request: CreateSubscriptionSessionRequest,
  ): Promise<CreateSubscriptionSessionResult> {
    validateCreateSubscriptionSessionRequest(request, this);
    throwPayPalFailure(this.failureMode, this.providerKey, request.correlationId);

    const paypalRequestId = derivePayPalSubscriptionRequestId(
      request.subscriptionId,
      'create_subscription',
      request.idempotencyKey,
    );
    const fingerprint = buildCreateSessionRequestFingerprint(request);

    const existing = this.byPayPalRequestId.get(paypalRequestId);
    if (existing) {
      if (existing.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `PayPal-Request-Id "${paypalRequestId}" already used with different parameters`,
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
    const ref = `I-FAKEPP${String(this.sequence).padStart(6, '0')}`;
    const record: StoredPayPalSubscription = {
      subscriptionId: request.subscriptionId,
      providerSubscriptionRef: ref,
      paypalRequestId,
      requestFingerprint: fingerprint,
      amountMinor: request.amountMinor,
      currency: request.currency,
      status: 'AUTHORIZATION_PENDING',
      currentPeriodStartIso: null,
      currentPeriodEndIso: null,
      authorizationUrl: `https://fake-paypal.invalid/checkoutnow?subscription_id=${ref}`,
    };

    this.byRef.set(ref, record);
    this.byPayPalRequestId.set(paypalRequestId, record);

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
    throwPayPalFailure(this.failureMode, this.providerKey);

    const record = this.requireRecord(providerSubscriptionRef);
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
    throwPayPalFailure(this.failureMode, this.providerKey, request.correlationId);

    const record = this.requireRecord(request.providerSubscriptionRef);
    const paypalRequestId = derivePayPalSubscriptionRequestId(
      record.subscriptionId,
      'cancel_subscription',
      request.idempotencyKey,
    );
    const fingerprint = buildCancelRequestFingerprint(
      request.providerSubscriptionRef,
      request.cancelAtPeriodEnd,
    );

    const existingCancel = this.cancelByPayPalRequestId.get(paypalRequestId);
    if (existingCancel) {
      if (existingCancel.requestFingerprint !== fingerprint) {
        throw new PaymentIdempotencyConflictError(
          `PayPal-Request-Id "${paypalRequestId}" already used with different cancellation parameters`,
          { providerKey: this.providerKey, correlationId: request.correlationId },
        );
      }
      return { ...existingCancel.result };
    }

    record.status = request.cancelAtPeriodEnd ? 'CANCELLED_AT_PERIOD_END' : 'CANCELLED_IMMEDIATELY';

    const result: CancelSubscriptionResult = {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      providerStatus: record.status,
    };
    this.cancelByPayPalRequestId.set(paypalRequestId, {
      requestFingerprint: fingerprint,
      result,
    });
    return { ...result };
  }

  activateSubscriptionForTest(
    providerSubscriptionRef: string,
    periodStartIso: string,
    periodEndIso: string,
  ): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'ACTIVE';
    record.currentPeriodStartIso = periodStartIso;
    record.currentPeriodEndIso = periodEndIso;
  }

  suspendOrRevokeSubscriptionForTest(providerSubscriptionRef: string): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'SUSPENDED_OR_REVOKED';
  }

  expireSubscriptionForTest(providerSubscriptionRef: string): void {
    const record = this.requireRecord(providerSubscriptionRef);
    record.status = 'EXPIRED';
  }

  simulateRenewalSaleForTest(
    providerSubscriptionRef: string,
    outcome: 'success' | 'failure',
    failureCode?: string,
  ): RecurringPaymentEventEvidence {
    const record = this.requireRecord(providerSubscriptionRef);
    this.saleSequence += 1;
    const providerPaymentRef = `PP-SALE-${this.saleSequence}`;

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
      failureCode: outcome === 'failure' ? (failureCode ?? 'PAYPAL_INSTRUMENT_DECLINED') : null,
    };

    const existing = this.paymentEvents.get(providerSubscriptionRef) ?? [];
    existing.push(evidence);
    this.paymentEvents.set(providerSubscriptionRef, existing);
    return evidence;
  }

  /**
   * Deterministic test-only settlement simulation.
   *
   * FX direction: `fxRate` represents `1 unit of grossCurrency = fxRate INR`
   * (i.e. `grossCurrency -> INR`). Cross-currency completed settlements require
   * both an explicit `fxRate` and an explicit `netSettlementInrMinor` so tests
   * never invent production FX rates or default net proceeds to zero.
   */
  simulateSettlementForTest(
    providerPaymentRef: string,
    grossAmountMinor: number,
    grossCurrency: PaymentCurrencyCode,
    outcome: FakeSettlementOutcome,
    options?: {
      readonly providerFeeMinor?: number;
      readonly taxOrDeductionMinor?: number;
      readonly fxRate?: string | null;
      readonly netSettlementInrMinor?: number;
      readonly payoutRef?: string;
    },
  ): SettlementEventEvidence {
    if (!isSupportedPaymentCurrency(grossCurrency)) {
      throw new PaymentConfigError(`Unsupported grossCurrency "${String(grossCurrency)}"`, {
        providerKey: this.providerKey,
      });
    }
    if (!Number.isSafeInteger(grossAmountMinor) || grossAmountMinor <= 0) {
      throw new PaymentConfigError('grossAmountMinor must be a positive safe integer', {
        providerKey: this.providerKey,
      });
    }

    const providerFeeMinor = options?.providerFeeMinor ?? 0;
    const taxOrDeductionMinor = options?.taxOrDeductionMinor ?? 0;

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

    let resolvedFxRate: string | null = null;
    let resolvedNetSettlementMinor = 0;

    if (grossCurrency === 'INR') {
      if (options?.fxRate !== undefined && options.fxRate !== null) {
        throw new PaymentConfigError('INR settlement cannot specify a non-null fxRate', {
          providerKey: this.providerKey,
        });
      }
      if (outcome === 'completed') {
        const expectedInr = grossAmountMinor - providerFeeMinor - taxOrDeductionMinor;
        const providedInr = options?.netSettlementInrMinor ?? expectedInr;
        if (!Number.isSafeInteger(providedInr) || providedInr <= 0) {
          throw new PaymentConfigError(
            'Completed INR settlement requires a positive safe integer netSettlementInrMinor',
            { providerKey: this.providerKey },
          );
        }
        resolvedNetSettlementMinor = providedInr;
      }
    } else {
      if (options?.fxRate !== undefined && options.fxRate !== null) {
        if (!isValidPositiveDecimalString(options.fxRate)) {
          throw new PaymentConfigError('fxRate must be a positive decimal string', {
            providerKey: this.providerKey,
          });
        }
        resolvedFxRate = options.fxRate;
      }

      if (outcome === 'completed') {
        if (!resolvedFxRate) {
          throw new PaymentConfigError(
            `Completed cross-currency settlement for ${grossCurrency} requires an explicit positive fxRate`,
            { providerKey: this.providerKey },
          );
        }
        if (
          !Number.isSafeInteger(options?.netSettlementInrMinor) ||
          (options?.netSettlementInrMinor ?? 0) <= 0
        ) {
          throw new PaymentConfigError(
            `Completed cross-currency settlement for ${grossCurrency} requires a positive safe integer netSettlementInrMinor`,
            { providerKey: this.providerKey },
          );
        }
        resolvedNetSettlementMinor = options!.netSettlementInrMinor!;
      }
    }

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
        outcome === 'completed' ? (options?.payoutRef ?? `pp_payout_${providerPaymentRef}`) : null,
      grossAmountMinor,
      grossCurrency,
      providerFeeMinor,
      taxOrDeductionMinor,
      fxRate: resolvedFxRate,
      netSettlementMinor: resolvedNetSettlementMinor,
      settlementCurrency: 'INR',
      reconciliationDiffMinor: null,
    };

    const existing = this.settlementEvents.get(providerPaymentRef) ?? [];
    existing.push(evidence);
    this.settlementEvents.set(providerPaymentRef, existing);
    return evidence;
  }

  getSimulatedPayments(providerSubscriptionRef: string): readonly RecurringPaymentEventEvidence[] {
    return [...(this.paymentEvents.get(providerSubscriptionRef) ?? [])];
  }

  getSimulatedSettlements(providerPaymentRef: string): readonly SettlementEventEvidence[] {
    return [...(this.settlementEvents.get(providerPaymentRef) ?? [])];
  }

  private requireRecord(providerSubscriptionRef: string): StoredPayPalSubscription {
    const record = this.byRef.get(providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(
        `Unknown PayPal subscription reference "${providerSubscriptionRef}"`,
        { providerKey: this.providerKey },
      );
    }
    return record;
  }
}
