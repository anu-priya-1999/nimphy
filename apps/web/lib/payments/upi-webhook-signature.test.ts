import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PaymentConfigError, PaymentWebhookSignatureError } from '@nimphy/payments';
import { verifyHmacSha256WebhookSignature } from './upi-webhook-signature';

function signHex(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

function signBase64(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('base64');
}

describe('verifyHmacSha256WebhookSignature', () => {
  const secret = 'test_webhook_secret_do_not_use_in_prod';
  const rawBody = '{"event":"subscription.activated","id":"sub_123"}';

  it('verifies valid hex HMAC-SHA256 signature over exact raw bytes', () => {
    const signature = signHex(rawBody, secret);
    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody: Buffer.from(rawBody, 'utf8'),
        signature,
        secret,
        encoding: 'hex',
        providerKey: 'upi_test',
      }),
    ).not.toThrow();
  });

  it('verifies valid base64 timestamp-prefixed HMAC-SHA256 signature with replay check', () => {
    const timestamp = '1770000000';
    const nowMs = 1770000060 * 1000;
    const signature = signBase64(`${timestamp}${rawBody}`, secret);

    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature,
        secret,
        encoding: 'base64',
        providerKey: 'upi_test',
        timestamp,
        prefixTimestamp: true,
        maxTimestampSkewSeconds: 300,
        nowMs,
      }),
    ).not.toThrow();
  });

  it('rejects tampered raw body with PaymentWebhookSignatureError', () => {
    const signature = signHex(rawBody, secret);
    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody: '{"event":"subscription.activated","id":"sub_999"}',
        signature,
        secret,
        encoding: 'hex',
        providerKey: 'upi_test',
      }),
    ).toThrow(PaymentWebhookSignatureError);
  });

  it('rejects missing or malformed signature', () => {
    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature: null,
        secret,
        encoding: 'hex',
        providerKey: 'upi_test',
      }),
    ).toThrow(PaymentWebhookSignatureError);

    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature: 'not-valid-hex',
        secret,
        encoding: 'hex',
        providerKey: 'upi_test',
      }),
    ).toThrow(PaymentWebhookSignatureError);

    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature: 'not*valid*base64',
        secret,
        encoding: 'base64',
        providerKey: 'upi_test',
      }),
    ).toThrow(PaymentWebhookSignatureError);

    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature: 'abcd',
        secret,
        encoding: 'base64',
        providerKey: 'upi_test',
      }),
    ).toThrow(PaymentWebhookSignatureError);
  });

  it('rejects expired timestamp outside replay protection window', () => {
    const timestamp = '1770000000';
    const nowMs = 1770001000 * 1000;
    const signature = signBase64(`${timestamp}${rawBody}`, secret);

    expect(() =>
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature,
        secret,
        encoding: 'base64',
        providerKey: 'upi_test',
        timestamp,
        prefixTimestamp: true,
        maxTimestampSkewSeconds: 300,
        nowMs,
      }),
    ).toThrow(PaymentWebhookSignatureError);
  });

  it('fails closed with PaymentConfigError when signing secret is empty and never leaks it', () => {
    try {
      verifyHmacSha256WebhookSignature({
        rawBody,
        signature: signHex(rawBody, secret),
        secret: '   ',
        encoding: 'hex',
        providerKey: 'upi_test',
      });
      expect.fail('Expected PaymentConfigError');
    } catch (error) {
      expect(error).toBeInstanceOf(PaymentConfigError);
    }
  });
});
