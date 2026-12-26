import { createHmac, timingSafeEqual } from 'node:crypto';
import { PaymentConfigError, PaymentWebhookSignatureError } from '@nimphy/payments';

export type HmacSignatureEncoding = 'hex' | 'base64';

export interface VerifyHmacWebhookSignatureInput {
  readonly rawBody: Uint8Array | string;
  readonly signature: string | null | undefined;
  readonly secret: string;
  readonly encoding: HmacSignatureEncoding;
  readonly providerKey: string;
  readonly correlationId?: string;
  /**
   * Optional timestamp string (epoch seconds or milliseconds, or ISO-8601)
   * for replay protection and/or timestamp-prefixed signature payloads.
   */
  readonly timestamp?: string | null;
  /**
   * When true, computes HMAC over `${timestamp}${rawBody}` (exact raw bytes).
   * Defaults to false (HMAC over `rawBody` bytes directly).
   */
  readonly prefixTimestamp?: boolean;
  /**
   * Maximum allowed age (and future skew) in seconds when `timestamp` is provided.
   * Requires `nowMs` to be passed explicitly for deterministic verification.
   */
  readonly maxTimestampSkewSeconds?: number;
  readonly nowMs?: number;
}

const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;
const BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

function toRawBytes(rawBody: Uint8Array | string, providerKey: string): Uint8Array {
  if (typeof rawBody === 'string') {
    return Buffer.from(rawBody, 'utf8');
  }
  if (Buffer.isBuffer(rawBody) || rawBody instanceof Uint8Array || ArrayBuffer.isView(rawBody)) {
    return new Uint8Array(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
  }
  throw new PaymentConfigError('rawBody must be a Uint8Array or string', { providerKey });
}

function parseTimestampMs(
  rawTimestamp: string,
  providerKey: string,
  correlationId?: string,
): number {
  const trimmed = rawTimestamp.trim();
  if (/^\d{10}$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  if (/^\d{13}$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new PaymentWebhookSignatureError('Invalid webhook timestamp header format', {
      providerKey,
      correlationId,
    });
  }
  return parsed;
}

/**
 * Verifies a provider webhook signature using HMAC-SHA256 over exact raw bytes
 * and constant-time comparison (`timingSafeEqual`).
 *
 * Fails closed on missing/empty secrets, missing/malformed signatures,
 * timestamp skew violations, and signature mismatches.
 *
 * Note: Exact timestamp concatenation format (e.g. `${timestamp}${rawBody}` vs
 * `${timestamp}.${rawBody}` vs body-only) and signature/timestamp header names
 * must follow the selected PSP's exact webhook specification.
 */
export function verifyHmacSha256WebhookSignature(input: VerifyHmacWebhookSignatureInput): void {
  const { providerKey, correlationId } = input;

  if (typeof input.secret !== 'string' || input.secret.trim().length === 0) {
    throw new PaymentConfigError('Webhook signing secret must be a non-empty string', {
      providerKey,
      correlationId,
    });
  }

  if (input.encoding !== 'hex' && input.encoding !== 'base64') {
    throw new PaymentConfigError(`Unsupported HMAC encoding "${String(input.encoding)}"`, {
      providerKey,
      correlationId,
    });
  }

  if (typeof input.signature !== 'string' || input.signature.trim().length === 0) {
    throw new PaymentWebhookSignatureError('Missing webhook signature header', {
      providerKey,
      correlationId,
    });
  }

  const trimmedSig = input.signature.trim();
  if (input.encoding === 'hex' && !HEX_SHA256_REGEX.test(trimmedSig)) {
    throw new PaymentWebhookSignatureError('Malformed hex webhook signature', {
      providerKey,
      correlationId,
    });
  }
  if (
    input.encoding === 'base64' &&
    (!BASE64_REGEX.test(trimmedSig) || trimmedSig.length % 4 !== 0)
  ) {
    throw new PaymentWebhookSignatureError('Malformed base64 webhook signature', {
      providerKey,
      correlationId,
    });
  }

  if (input.maxTimestampSkewSeconds !== undefined) {
    if (!Number.isFinite(input.maxTimestampSkewSeconds) || input.maxTimestampSkewSeconds <= 0) {
      throw new PaymentConfigError('maxTimestampSkewSeconds must be a positive finite number', {
        providerKey,
        correlationId,
      });
    }
    if (typeof input.timestamp !== 'string' || input.timestamp.trim().length === 0) {
      throw new PaymentWebhookSignatureError('Missing webhook timestamp header', {
        providerKey,
        correlationId,
      });
    }
    if (typeof input.nowMs !== 'number' || !Number.isFinite(input.nowMs)) {
      throw new PaymentConfigError('nowMs is required when maxTimestampSkewSeconds is configured', {
        providerKey,
        correlationId,
      });
    }

    const eventMs = parseTimestampMs(input.timestamp, providerKey, correlationId);
    const skewMs = Math.abs(input.nowMs - eventMs);
    if (skewMs > input.maxTimestampSkewSeconds * 1000) {
      throw new PaymentWebhookSignatureError('Webhook timestamp outside allowed replay window', {
        providerKey,
        correlationId,
      });
    }
  }

  const rawBytes = toRawBytes(input.rawBody, providerKey);
  if (rawBytes.byteLength === 0) {
    throw new PaymentWebhookSignatureError('Webhook raw body must not be empty', {
      providerKey,
      correlationId,
    });
  }

  const hmac = createHmac('sha256', input.secret);
  if (input.prefixTimestamp) {
    if (typeof input.timestamp !== 'string' || input.timestamp.trim().length === 0) {
      throw new PaymentWebhookSignatureError(
        'Webhook timestamp is required for timestamp-prefixed signature verification',
        { providerKey, correlationId },
      );
    }
    hmac.update(input.timestamp.trim(), 'utf8');
  }
  hmac.update(rawBytes);

  const expectedDigest = hmac.digest();
  const providedDigest = Buffer.from(trimmedSig, input.encoding);

  if (
    providedDigest.length !== expectedDigest.length ||
    !timingSafeEqual(providedDigest, expectedDigest)
  ) {
    throw new PaymentWebhookSignatureError('Webhook HMAC-SHA256 signature verification failed', {
      providerKey,
      correlationId,
    });
  }
}
