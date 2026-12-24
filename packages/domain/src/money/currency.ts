import { UnsupportedCurrencyError } from '../errors/domain-error';

/**
 * Explicit set of supported ISO-4217 currency codes approved for the MVP.
 * Publishing marketplaces and PayPal integrations initially operate on these currencies.
 * ADR-005, doc 02 §A-2, doc 06 §4.
 *
 * These are calculation/publishing currencies (`CurrencyCode`); payment/settlement
 * currencies (which additionally include `INR` for India UPI AutoPay) are modeled
 * separately via `SUPPORTED_PAYMENT_CURRENCIES`.
 */
export const SUPPORTED_CURRENCIES = Object.freeze([
  'USD',
  'EUR',
  'GBP',
  'CAD',
  'AUD',
  'JPY',
] as const);

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

/**
 * Explicit set of supported ISO-4217 currency codes for subscription billing,
 * recurring payments, and merchant settlements (calculation currencies + INR).
 */
export const SUPPORTED_PAYMENT_CURRENCIES = Object.freeze([
  ...SUPPORTED_CURRENCIES,
  'INR',
] as const);

export type PaymentCurrencyCode = (typeof SUPPORTED_PAYMENT_CURRENCIES)[number];

export interface CurrencyMetadata {
  readonly code: CurrencyCode;
  readonly minorUnitExponent: number;
  readonly symbol: string;
  readonly name: string;
}

export interface PaymentCurrencyMetadata {
  readonly code: PaymentCurrencyCode;
  readonly minorUnitExponent: number;
  readonly symbol: string;
  readonly name: string;
}

export const CURRENCY_METADATA: Readonly<Record<CurrencyCode, CurrencyMetadata>> = Object.freeze({
  USD: Object.freeze({
    code: 'USD',
    minorUnitExponent: 2,
    symbol: '$',
    name: 'US Dollar',
  }),
  EUR: Object.freeze({
    code: 'EUR',
    minorUnitExponent: 2,
    symbol: '€',
    name: 'Euro',
  }),
  GBP: Object.freeze({
    code: 'GBP',
    minorUnitExponent: 2,
    symbol: '£',
    name: 'British Pound',
  }),
  CAD: Object.freeze({
    code: 'CAD',
    minorUnitExponent: 2,
    symbol: 'CA$',
    name: 'Canadian Dollar',
  }),
  AUD: Object.freeze({
    code: 'AUD',
    minorUnitExponent: 2,
    symbol: 'A$',
    name: 'Australian Dollar',
  }),
  JPY: Object.freeze({
    code: 'JPY',
    minorUnitExponent: 0,
    symbol: '¥',
    name: 'Japanese Yen',
  }),
});

export const PAYMENT_CURRENCY_METADATA: Readonly<
  Record<PaymentCurrencyCode, PaymentCurrencyMetadata>
> = Object.freeze({
  ...CURRENCY_METADATA,
  INR: Object.freeze({
    code: 'INR',
    minorUnitExponent: 2,
    symbol: '₹',
    name: 'Indian Rupee',
  }),
});

/**
 * Runtime type guard for supported currency codes.
 */
export function isSupportedCurrency(value: unknown): value is CurrencyCode {
  if (typeof value !== 'string') return false;
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Runtime type guard for supported payment/settlement currency codes (includes INR).
 */
export function isSupportedPaymentCurrency(value: unknown): value is PaymentCurrencyCode {
  if (typeof value !== 'string') return false;
  return (SUPPORTED_PAYMENT_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Asserts that a value is a supported currency code, throwing UnsupportedCurrencyError otherwise.
 */
export function assertSupportedCurrency(value: unknown): asserts value is CurrencyCode {
  if (!isSupportedCurrency(value)) {
    throw new UnsupportedCurrencyError(String(value), SUPPORTED_CURRENCIES);
  }
}

/**
 * Asserts that a value is a supported payment currency code, throwing UnsupportedCurrencyError otherwise.
 */
export function assertSupportedPaymentCurrency(
  value: unknown,
): asserts value is PaymentCurrencyCode {
  if (!isSupportedPaymentCurrency(value)) {
    throw new UnsupportedCurrencyError(String(value), SUPPORTED_PAYMENT_CURRENCIES);
  }
}

/**
 * Parses and validates a currency code string.
 * Trims whitespace and normalizes to uppercase before checking.
 */
export function parseCurrencyCode(value: unknown): CurrencyCode {
  if (typeof value !== 'string') {
    throw new UnsupportedCurrencyError(String(value), SUPPORTED_CURRENCIES);
  }
  const normalized = value.trim().toUpperCase();
  if (!isSupportedCurrency(normalized)) {
    throw new UnsupportedCurrencyError(normalized, SUPPORTED_CURRENCIES);
  }
  return normalized;
}

/**
 * Parses and validates a payment/settlement currency code string (includes INR).
 * Trims whitespace and normalizes to uppercase before checking.
 */
export function parsePaymentCurrencyCode(value: unknown): PaymentCurrencyCode {
  if (typeof value !== 'string') {
    throw new UnsupportedCurrencyError(String(value), SUPPORTED_PAYMENT_CURRENCIES);
  }
  const normalized = value.trim().toUpperCase();
  if (!isSupportedPaymentCurrency(normalized)) {
    throw new UnsupportedCurrencyError(normalized, SUPPORTED_PAYMENT_CURRENCIES);
  }
  return normalized;
}

/**
 * Returns metadata for a supported currency code.
 */
export function getCurrencyMetadata(currency: CurrencyCode): CurrencyMetadata {
  assertSupportedCurrency(currency);
  return CURRENCY_METADATA[currency];
}

/**
 * Returns metadata for a supported payment currency code.
 */
export function getPaymentCurrencyMetadata(currency: PaymentCurrencyCode): PaymentCurrencyMetadata {
  assertSupportedPaymentCurrency(currency);
  return PAYMENT_CURRENCY_METADATA[currency];
}

/**
 * Returns the minor-unit exponent (e.g. 2 for USD, 0 for JPY) for a supported currency.
 */
export function getMinorUnitExponent(currency: CurrencyCode): number {
  return getCurrencyMetadata(currency).minorUnitExponent;
}

/**
 * Returns the minor-unit exponent for a supported payment currency (e.g. 2 for INR/USD, 0 for JPY).
 */
export function getPaymentMinorUnitExponent(currency: PaymentCurrencyCode): number {
  return getPaymentCurrencyMetadata(currency).minorUnitExponent;
}
