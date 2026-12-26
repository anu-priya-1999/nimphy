import type { PaymentCurrencyCode } from '@nimphy/domain';
import { PaymentConfigError, PaymentUnsupportedCapabilityError } from '../errors/payment-error';

/**
 * Reserve Bank of India (RBI) — Digital Payments – E-mandate Framework, 2026
 * Source: https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9
 * Published & Effective Date: 2026-04-21.
 *
 * Ordinary SaaS subscriptions do NOT qualify for the ₹1,00,000 mutual fund /
 * insurance / credit card exception and are governed by the ₹15,000 per-transaction
 * Additional Factor of Authentication (AFA) threshold.
 */
export const RBI_EMANDATE_FRAMEWORK_EFFECTIVE_DATE = '2026-04-21' as const;
export const RBI_EMANDATE_FRAMEWORK_SOURCE_URL =
  'https://rbi.org.in/scripts/FS_Notification.aspx?Id=13374&Mode=0&fn=9' as const;

/** ₹15,000 expressed in INR minor units (paise = 15,000 * 100). */
export const RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR = 1_500_000 as const;

/** Minimum advance pre-debit notification interval required by RBI (24 hours). */
export const RBI_MIN_PRE_DEBIT_NOTIFICATION_HOURS = 24 as const;
export const RBI_MIN_PRE_DEBIT_NOTIFICATION_MS = 24 * 60 * 60 * 1000;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const DECIMAL_RATE_REGEX = /^[0-9]+(\.[0-9]+)?$/;

export interface UpiDebitAfaEvaluation {
  readonly finalDebitAmountMinor: number;
  readonly currency: 'INR';
  readonly thresholdMinor: number;
  readonly requiresPerCycleAfa: boolean;
  readonly regulatoryEffectiveDate: string;
}

export interface PreDebitNotificationWindowEvaluation {
  readonly compliant: boolean;
  readonly leadTimeMs: number | null;
  readonly requiredMinLeadTimeMs: number;
  readonly scheduledDebitAtIso: string;
  readonly notifiedAtIso: string | null;
}

export type InrQuoteRoundingMode = 'exact_paise' | 'nearest_rupee';

export interface DynamicInrQuoteInput {
  readonly baseUsdAmountMinor: number;
  readonly usdToInrRateDecimal: string;
  readonly taxMinor?: number;
  readonly roundingMode?: InrQuoteRoundingMode;
}

export interface DynamicInrQuoteResult {
  readonly baseUsdAmountMinor: number;
  readonly usdToInrRateDecimal: string;
  readonly baseInrAmountMinor: number;
  readonly taxMinor: number;
  readonly finalCustomerDebitMinor: number;
  readonly roundingMode: InrQuoteRoundingMode;
  readonly requiresPerCycleAfa: boolean;
}

/**
 * Evaluates whether a final INR customer debit exceeds the RBI ₹15,000
 * no-AFA threshold for ordinary SaaS recurring transactions.
 */
export function evaluateUpiDebitAfaRequirement(
  finalDebitAmountMinor: number,
  currency: PaymentCurrencyCode,
): UpiDebitAfaEvaluation {
  if (currency !== 'INR') {
    throw new PaymentUnsupportedCapabilityError(
      `UPI AutoPay AFA evaluation requires INR currency, received "${currency}"`,
      { providerKey: 'upi_autopay' },
    );
  }
  if (!Number.isSafeInteger(finalDebitAmountMinor) || finalDebitAmountMinor <= 0) {
    throw new PaymentConfigError('finalDebitAmountMinor must be a positive safe integer in paise', {
      providerKey: 'upi_autopay',
    });
  }

  return {
    finalDebitAmountMinor,
    currency: 'INR',
    thresholdMinor: RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR,
    requiresPerCycleAfa: finalDebitAmountMinor > RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR,
    regulatoryEffectiveDate: RBI_EMANDATE_FRAMEWORK_EFFECTIVE_DATE,
  };
}

function parseIsoTimestampMs(value: string, fieldName: string): number {
  if (typeof value !== 'string' || !ISO_TIMESTAMP_REGEX.test(value)) {
    throw new PaymentConfigError(`${fieldName} must be a valid ISO-8601 timestamp`, {
      providerKey: 'upi_autopay',
    });
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) {
    throw new PaymentConfigError(`${fieldName} must be a valid ISO-8601 timestamp`, {
      providerKey: 'upi_autopay',
    });
  }
  return ms;
}

/**
 * Evaluates whether a recorded pre-debit notification satisfies the RBI
 * minimum 24-hour advance notification timing window prior to scheduled debit.
 *
 * Note: This is strictly a deterministic timestamp/window calculation. It does
 * NOT verify actual issuer/PSP notification delivery or customer opt-out /
 * modification compliance, which remain regulated participant and runtime
 * operational responsibilities.
 */
export function evaluatePreDebitNotificationWindow(
  notifiedAtIso: string | null,
  scheduledDebitAtIso: string,
): PreDebitNotificationWindowEvaluation {
  const scheduledMs = parseIsoTimestampMs(scheduledDebitAtIso, 'scheduledDebitAtIso');

  if (notifiedAtIso === null) {
    return {
      compliant: false,
      leadTimeMs: null,
      requiredMinLeadTimeMs: RBI_MIN_PRE_DEBIT_NOTIFICATION_MS,
      scheduledDebitAtIso,
      notifiedAtIso: null,
    };
  }

  const notifiedMs = parseIsoTimestampMs(notifiedAtIso, 'notifiedAtIso');
  if (notifiedMs > scheduledMs) {
    throw new PaymentConfigError('notifiedAtIso cannot be later than scheduledDebitAtIso', {
      providerKey: 'upi_autopay',
    });
  }

  const leadTimeMs = scheduledMs - notifiedMs;
  return {
    compliant: leadTimeMs >= RBI_MIN_PRE_DEBIT_NOTIFICATION_MS,
    leadTimeMs,
    requiredMinLeadTimeMs: RBI_MIN_PRE_DEBIT_NOTIFICATION_MS,
    scheduledDebitAtIso,
    notifiedAtIso,
  };
}

function roundBigIntHalfUp(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder * 2n >= denominator ? quotient + 1n : quotient;
}

/**
 * Dynamically derives an INR subscription quote from USD minor units and an
 * explicit caller-supplied decimal FX rate string using BigInt rational arithmetic
 * (zero floats). Keeps taxes distinct from the base subscription amount and
 * evaluates the final customer debit (base + tax) against the RBI ₹15,000 AFA
 * threshold (STEP-027 OQ-015-03).
 *
 * Note: This pure calculation performs zero network I/O, does not fetch live FX
 * rates, and does not imply an approved FX provider (`OQ-015-14`–`OQ-015-17`).
 */
export function computeDynamicInrQuote(input: DynamicInrQuoteInput): DynamicInrQuoteResult {
  if (!Number.isSafeInteger(input.baseUsdAmountMinor) || input.baseUsdAmountMinor < 0) {
    throw new PaymentConfigError('baseUsdAmountMinor must be a non-negative safe integer', {
      providerKey: 'upi_autopay',
    });
  }

  const taxMinor = input.taxMinor ?? 0;
  if (!Number.isSafeInteger(taxMinor) || taxMinor < 0) {
    throw new PaymentConfigError('taxMinor must be a non-negative safe integer', {
      providerKey: 'upi_autopay',
    });
  }

  if (
    typeof input.usdToInrRateDecimal !== 'string' ||
    !DECIMAL_RATE_REGEX.test(input.usdToInrRateDecimal) ||
    !/[1-9]/.test(input.usdToInrRateDecimal)
  ) {
    throw new PaymentConfigError('usdToInrRateDecimal must be a positive decimal string', {
      providerKey: 'upi_autopay',
    });
  }

  const roundingMode: InrQuoteRoundingMode = input.roundingMode ?? 'nearest_rupee';
  if (roundingMode !== 'exact_paise' && roundingMode !== 'nearest_rupee') {
    throw new PaymentConfigError(`Unsupported roundingMode "${String(roundingMode)}"`, {
      providerKey: 'upi_autopay',
    });
  }

  const [intPart, fracPart = ''] = input.usdToInrRateDecimal.split('.');
  const rateNumerator = BigInt(`${intPart}${fracPart}`);
  const rateScale = 10n ** BigInt(fracPart.length);

  // USD and INR both have minor-unit exponent 2 (cents -> paise).
  const rawPaise = BigInt(input.baseUsdAmountMinor) * rateNumerator;
  const exactPaise = roundBigIntHalfUp(rawPaise, rateScale);

  const baseInrBigInt =
    roundingMode === 'nearest_rupee' ? roundBigIntHalfUp(exactPaise, 100n) * 100n : exactPaise;

  const baseInrAmountMinor = Number(baseInrBigInt);
  const finalCustomerDebitMinor = baseInrAmountMinor + taxMinor;
  if (!Number.isSafeInteger(baseInrAmountMinor) || !Number.isSafeInteger(finalCustomerDebitMinor)) {
    throw new PaymentConfigError('Converted INR amount exceeds safe integer bounds', {
      providerKey: 'upi_autopay',
    });
  }

  const requiresPerCycleAfa =
    finalCustomerDebitMinor > 0 && finalCustomerDebitMinor > RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR;

  return {
    baseUsdAmountMinor: input.baseUsdAmountMinor,
    usdToInrRateDecimal: input.usdToInrRateDecimal,
    baseInrAmountMinor,
    taxMinor,
    finalCustomerDebitMinor,
    roundingMode,
    requiresPerCycleAfa,
  };
}
