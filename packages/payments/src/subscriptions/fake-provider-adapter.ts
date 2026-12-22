import type { CurrencyCode } from '@nimphy/domain';
import { PaymentConfigError } from '../errors/payment-error';
import type {
  CancelSubscriptionRequest,
  CancelSubscriptionResult,
  CreateSubscriptionSessionRequest,
  CreateSubscriptionSessionResult,
  ProviderSubscriptionStatusResult,
  SubscriptionProviderPort,
} from './provider-port';
import type { SubscriptionStatus } from './types';

interface StoredFakeSubscription {
  readonly providerSubscriptionRef: string;
  readonly idempotencyKey: string;
  status: SubscriptionStatus;
  currentPeriodStartIso: string | null;
  currentPeriodEndIso: string | null;
  readonly authorizationUrl: string;
}

/**
 * Deterministic in-memory fake implementation of `SubscriptionProviderPort` for
 * unit/integration tests. Contains zero network I/O and zero wall-clock calls.
 */
export class FakeSubscriptionProviderAdapter implements SubscriptionProviderPort {
  readonly providerKey: string;
  readonly supportedCurrencies: readonly CurrencyCode[];

  private readonly byRef = new Map<string, StoredFakeSubscription>();
  private readonly byIdempotencyKey = new Map<string, StoredFakeSubscription>();
  private sequence = 0;

  constructor(options?: {
    readonly providerKey?: string;
    readonly supportedCurrencies?: readonly CurrencyCode[];
  }) {
    this.providerKey = options?.providerKey ?? 'fake_subscription_provider';
    this.supportedCurrencies = options?.supportedCurrencies ?? ['USD', 'EUR', 'GBP'];
  }

  async createSubscriptionSession(
    request: CreateSubscriptionSessionRequest,
  ): Promise<CreateSubscriptionSessionResult> {
    if (!this.supportedCurrencies.includes(request.currency)) {
      throw new PaymentConfigError(
        `Provider "${this.providerKey}" does not support currency "${request.currency}"`,
      );
    }

    const existing = this.byIdempotencyKey.get(request.idempotencyKey);
    if (existing) {
      return {
        providerKey: this.providerKey,
        providerSubscriptionRef: existing.providerSubscriptionRef,
        authorizationUrl: existing.authorizationUrl,
        providerStatus: existing.status,
      };
    }

    this.sequence += 1;
    const ref = `fake_sub_${this.sequence}`;
    const record: StoredFakeSubscription = {
      providerSubscriptionRef: ref,
      idempotencyKey: request.idempotencyKey,
      status: 'AUTHORIZATION_PENDING',
      currentPeriodStartIso: null,
      currentPeriodEndIso: null,
      authorizationUrl: `https://fake-psp.invalid/authorize/${ref}`,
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
    const record = this.byRef.get(providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(
        `Unknown provider subscription reference "${providerSubscriptionRef}"`,
      );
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
    const record = this.byRef.get(request.providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(
        `Unknown provider subscription reference "${request.providerSubscriptionRef}"`,
      );
    }

    record.status = request.cancelAtPeriodEnd ? 'CANCELLED_AT_PERIOD_END' : 'CANCELLED_IMMEDIATELY';

    return {
      providerKey: this.providerKey,
      providerSubscriptionRef: record.providerSubscriptionRef,
      providerStatus: record.status,
    };
  }

  /**
   * Test helper: transitions a fake subscription to `ACTIVE` with deterministic period bounds.
   */
  activateForTest(
    providerSubscriptionRef: string,
    periodStartIso: string,
    periodEndIso: string,
  ): void {
    const record = this.byRef.get(providerSubscriptionRef);
    if (!record) {
      throw new PaymentConfigError(
        `Unknown provider subscription reference "${providerSubscriptionRef}"`,
      );
    }
    record.status = 'ACTIVE';
    record.currentPeriodStartIso = periodStartIso;
    record.currentPeriodEndIso = periodEndIso;
  }
}
