import { PaymentConfigError, PaymentProviderResponseInvalidError } from '@nimphy/payments';
import { CASHFREE_PROVIDER_KEY } from './config';

const DECIMAL_MAJOR_AMOUNT_REGEX = /^\d+(?:\.(\d{1,2}))?$/;

/**
 * Converts integer INR minor units (paise) to Cashfree's major-unit INR decimal
 * representation without floating-point arithmetic during scaling.
 *
 * Example:
 * - `1499999` paise -> `14999.99`
 * - `1500000` paise -> `15000`
 * - `1500001` paise -> `15000.01`
 */
export function paiseToInrMajorAmount(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new PaymentConfigError('INR amountMinor must be a positive safe integer in paise', {
      providerKey: CASHFREE_PROVIDER_KEY,
    });
  }

  const bigMinor = BigInt(amountMinor);
  const wholeRupees = bigMinor / 100n;
  const remainderPaise = bigMinor % 100n;

  const formatted =
    remainderPaise === 0n
      ? wholeRupees.toString()
      : `${wholeRupees.toString()}.${remainderPaise.toString().padStart(2, '0')}`;

  return Number(formatted);
}

/**
 * Converts a Cashfree major-unit INR amount (number or decimal string) back to
 * exact integer paise without floating-point rounding drift.
 */
export function inrMajorToPaise(amountMajor: number | string): number {
  const raw =
    typeof amountMajor === 'number'
      ? Number.isFinite(amountMajor)
        ? amountMajor.toFixed(2)
        : ''
      : typeof amountMajor === 'string'
        ? amountMajor.trim()
        : '';

  const match = DECIMAL_MAJOR_AMOUNT_REGEX.exec(raw);
  if (!match) {
    throw new PaymentProviderResponseInvalidError(
      'Invalid Cashfree INR major-unit amount in provider payload',
      { providerKey: CASHFREE_PROVIDER_KEY },
    );
  }

  const [wholePart = '0', fractionalPart = ''] = raw.split('.');
  const paiseBigInt = BigInt(wholePart) * 100n + BigInt(fractionalPart.padEnd(2, '0'));
  if (paiseBigInt <= 0n || paiseBigInt > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new PaymentProviderResponseInvalidError(
      'Cashfree INR amount is out of safe integer paise range',
      { providerKey: CASHFREE_PROVIDER_KEY },
    );
  }

  return Number(paiseBigInt);
}
