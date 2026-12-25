import { describe, expect, it } from 'vitest';
import {
  PaymentConfigError,
  PaymentIdempotencyConflictError,
  PaymentProviderAuthError,
  PaymentProviderRejectedError,
  PaymentProviderResponseInvalidError,
  PaymentProviderUnavailableError,
  PaymentUnsupportedCapabilityError,
  PaymentWebhookSignatureError,
  isRetryablePaymentError,
} from './payment-error';

describe('PaymentError hierarchy & redaction', () => {
  it('classifies retryable vs non-retryable failures', () => {
    const unavailable = new PaymentProviderUnavailableError('timeout', {
      providerKey: 'fake_upi',
      correlationId: 'corr-1',
    });
    const config = new PaymentConfigError('bad config');
    const auth = new PaymentProviderAuthError('unauthorized');
    const rejected = new PaymentProviderRejectedError('declined');
    const invalid = new PaymentProviderResponseInvalidError('bad json');
    const unsupported = new PaymentUnsupportedCapabilityError('no INR');
    const webhook = new PaymentWebhookSignatureError('bad sig');
    const conflict = new PaymentIdempotencyConflictError('mismatch');

    expect(isRetryablePaymentError(unavailable)).toBe(true);
    expect(unavailable.providerKey).toBe('fake_upi');
    expect(unavailable.correlationId).toBe('corr-1');

    for (const err of [config, auth, rejected, invalid, unsupported, webhook, conflict]) {
      expect(isRetryablePaymentError(err)).toBe(false);
    }
    expect(isRetryablePaymentError(new Error('plain'))).toBe(false);
  });

  it('scrubs secrets from messages and details via redactString/redactValue', () => {
    const err = new PaymentProviderAuthError(
      'Failed with Bearer secret-token-12345 and password=supersecretvalue',
      {
        providerKey: 'paypal',
        details: {
          apiKey: 'super-secret-key',
          clientSecret: 'super-secret-client',
          safeField: 'visible',
        },
      },
    );

    expect(err.message).not.toContain('secret-token-12345');
    expect(err.message).not.toContain('supersecretvalue');
    expect(JSON.stringify(err.details)).not.toContain('super-secret-key');
    expect(JSON.stringify(err.details)).not.toContain('super-secret-client');
    expect(err.details?.safeField).toBe('visible');
  });

  it('preserves PaymentConfigError metadata, retryability=false, plain details, and secret redaction', () => {
    const withOptions = new PaymentConfigError('invalid config', {
      providerKey: 'fake_upi_autopay',
      correlationId: 'corr-cfg-1',
      retryable: true,
      details: {
        field: 'returnUrl',
        clientSecret: 'secret-abc-123',
      },
    });

    expect(withOptions.providerKey).toBe('fake_upi_autopay');
    expect(withOptions.correlationId).toBe('corr-cfg-1');
    expect(withOptions.retryable).toBe(false);
    expect(isRetryablePaymentError(withOptions)).toBe(false);
    expect(withOptions.details?.field).toBe('returnUrl');
    expect(withOptions.details?.providerKey).toBe('fake_upi_autopay');
    expect(withOptions.details?.correlationId).toBe('corr-cfg-1');
    expect(JSON.stringify(withOptions.details)).not.toContain('secret-abc-123');

    const withPlainDetails = new PaymentConfigError('legacy plain details', {
      field: 'amountMinor',
      apiKey: 'secret-xyz-789',
    });

    expect(withPlainDetails.providerKey).toBeUndefined();
    expect(withPlainDetails.correlationId).toBeUndefined();
    expect(withPlainDetails.retryable).toBe(false);
    expect(withPlainDetails.details?.field).toBe('amountMinor');
    expect(JSON.stringify(withPlainDetails.details)).not.toContain('secret-xyz-789');
  });
});
