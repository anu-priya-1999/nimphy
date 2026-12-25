import { isUuidString, parseSubscriptionId } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { PaymentConfigError } from '../errors/payment-error';
import {
  NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE,
  PAYPAL_REQUEST_ID_MAX_LENGTH,
  derivePayPalSubscriptionRequestId,
} from '../paypal/request-id';
import { computeUuidV5, deriveProviderIdempotencyKey } from './uuidv5';

const DNS_NAMESPACE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const SUB_ID = parseSubscriptionId('33333333-3333-4333-8333-333333333333');

describe('computeUuidV5 & key derivation', () => {
  it('matches standard RFC 4122 UUIDv5 vector for DNS namespace', () => {
    expect(computeUuidV5(DNS_NAMESPACE, 'www.example.com')).toBe(
      '2ed6657d-e927-568b-95e1-2665a8aea6a2',
    );
  });

  it('rejects invalid namespace UUIDs and empty names', () => {
    expect(() => computeUuidV5('not-a-uuid', 'hello')).toThrow(PaymentConfigError);
    expect(() => computeUuidV5(DNS_NAMESPACE, '')).toThrow(PaymentConfigError);
  });

  it('derives deterministic provider-neutral idempotency keys', () => {
    const k1 = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['upi', 'sub-1', 'create']);
    const k2 = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['upi', 'sub-1', 'create']);
    const k3 = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['upi', 'sub-1', 'cancel']);

    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
    expect(isUuidString(k1)).toBe(true);
    expect(() => deriveProviderIdempotencyKey(DNS_NAMESPACE, [])).toThrow(PaymentConfigError);
    expect(() => deriveProviderIdempotencyKey(DNS_NAMESPACE, ['ok', '   '])).toThrow(
      PaymentConfigError,
    );
  });

  it('avoids collisions for delimiter-containing components and distinct tuples', () => {
    const a = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a|b', 'c']);
    const b = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a', 'b|c']);
    const c = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a|b|c']);
    const d = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a","b', 'c']);
    const e = deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a', 'b","c']);

    expect(new Set([a, b, c, d, e]).size).toBe(5);
    expect(deriveProviderIdempotencyKey(DNS_NAMESPACE, ['a|b', 'c'])).toBe(a);
  });

  it('derives PayPal-isolated request IDs within the 38-char limit', () => {
    const createId = derivePayPalSubscriptionRequestId(SUB_ID, 'create_subscription', 'idem-1');
    const cancelId = derivePayPalSubscriptionRequestId(SUB_ID, 'cancel_subscription', 'idem-1');

    expect(createId.length).toBe(36);
    expect(createId.length).toBeLessThanOrEqual(PAYPAL_REQUEST_ID_MAX_LENGTH);
    expect(createId).not.toBe(cancelId);
    expect(isUuidString(NIMPHY_PAYPAL_SUBSCRIPTION_NAMESPACE)).toBe(true);
  });
});
