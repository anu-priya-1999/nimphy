import { isUuidString } from '@nimphy/domain';
import { PaymentConfigError } from '../errors/payment-error';

/**
 * Pure TypeScript FIPS 180-4 / RFC 3174 SHA-1 implementation used solely for
 * deterministic RFC 4122/9562 UUIDv5 key derivation (zero Node/crypto I/O).
 */
function sha1Bytes(input: Uint8Array): Uint8Array {
  const ml = input.length * 8;
  const withOneLen = input.length + 1;
  const padZeroLen = (56 - (withOneLen % 64) + 64) % 64;
  const totalLen = withOneLen + padZeroLen + 8;
  const padded = new Uint8Array(totalLen);
  padded.set(input, 0);
  padded[input.length] = 0x80;

  const view = new DataView(padded.buffer);
  const highBits = Math.floor(ml / 0x100000000);
  const lowBits = ml >>> 0;
  view.setUint32(totalLen - 8, highBits, false);
  view.setUint32(totalLen - 4, lowBits, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;

  const w = new Uint32Array(80);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i += 1) {
      const val = w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!;
      w[i] = ((val << 1) | (val >>> 31)) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f = 0;
      let k = 0;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }

      const temp = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]!) >>> 0;
      e = d;
      d = c;
      c = ((b << 30) | (b >>> 2)) >>> 0;
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '').toLowerCase();
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToUuid(bytes: Uint8Array): string {
  const hex: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    hex.push(bytes[i]!.toString(16).padStart(2, '0'));
  }
  const joined = hex.join('');
  return `${joined.slice(0, 8)}-${joined.slice(8, 12)}-${joined.slice(12, 16)}-${joined.slice(16, 20)}-${joined.slice(20, 32)}`;
}

/**
 * Computes a deterministic RFC 4122 / RFC 9562 UUIDv5 from a valid namespace UUID
 * and a UTF-8 name string.
 */
export function computeUuidV5(namespaceUuid: string, name: string): string {
  if (!isUuidString(namespaceUuid)) {
    throw new PaymentConfigError('UUIDv5 namespace must be a valid canonical UUID');
  }
  if (typeof name !== 'string' || name.length === 0) {
    throw new PaymentConfigError('UUIDv5 name must be a non-empty string');
  }

  const nsBytes = uuidToBytes(namespaceUuid);
  const nameBytes = new TextEncoder().encode(name);
  const combined = new Uint8Array(nsBytes.length + nameBytes.length);
  combined.set(nsBytes, 0);
  combined.set(nameBytes, nsBytes.length);

  const hash = sha1Bytes(combined);
  const uuidBytes = hash.slice(0, 16);
  // Set version 5 (0101)
  uuidBytes[6] = (uuidBytes[6]! & 0x0f) | 0x50;
  // Set RFC 4122 variant (10xx)
  uuidBytes[8] = (uuidBytes[8]! & 0x3f) | 0x80;

  return bytesToUuid(uuidBytes);
}

/**
 * Derives a deterministic provider-neutral idempotency key (UUIDv5) from a
 * namespace UUID and one or more non-empty key components.
 */
export function deriveProviderIdempotencyKey(
  namespaceUuid: string,
  parts: readonly string[],
): string {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new PaymentConfigError('Idempotency key derivation requires at least one part');
  }

  const normalizedParts = parts.map((part, index) => {
    if (typeof part !== 'string' || part.trim().length === 0) {
      throw new PaymentConfigError(`Idempotency key part at index ${index} must be non-empty`);
    }
    return part.trim();
  });

  return computeUuidV5(namespaceUuid, JSON.stringify(normalizedParts));
}
