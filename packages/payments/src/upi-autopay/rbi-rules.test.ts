import { describe, expect, it } from 'vitest';
import { PaymentConfigError, PaymentUnsupportedCapabilityError } from '../errors/payment-error';
import {
  RBI_EMANDATE_FRAMEWORK_EFFECTIVE_DATE,
  RBI_MIN_PRE_DEBIT_NOTIFICATION_MS,
  RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR,
  computeDynamicInrQuote,
  evaluatePreDebitNotificationWindow,
  evaluateUpiDebitAfaRequirement,
} from './rbi-rules';

describe('UPI AutoPay RBI regulatory and dynamic INR helpers', () => {
  describe('evaluateUpiDebitAfaRequirement', () => {
    it('does not require per-cycle AFA at or below ₹15,000 (1,500,000 paise)', () => {
      const result = evaluateUpiDebitAfaRequirement(RBI_UPI_AUTOPAY_NO_AFA_LIMIT_MINOR, 'INR');
      expect(result.requiresPerCycleAfa).toBe(false);
      expect(result.thresholdMinor).toBe(1_500_000);
      expect(result.regulatoryEffectiveDate).toBe(RBI_EMANDATE_FRAMEWORK_EFFECTIVE_DATE);
    });

    it('requires per-cycle AFA above ₹15,000 (1,500,001 paise) and does not grant ₹1 lakh exemption', () => {
      const boundary = evaluateUpiDebitAfaRequirement(1_500_001, 'INR');
      expect(boundary.requiresPerCycleAfa).toBe(true);

      // Nimphy SaaS does NOT qualify for the ₹1,00,000 (10,000,000 paise) exception
      const oneLakh = evaluateUpiDebitAfaRequirement(10_000_000, 'INR');
      expect(oneLakh.requiresPerCycleAfa).toBe(true);
    });

    it('rejects non-INR currencies fail-closed', () => {
      expect(() => evaluateUpiDebitAfaRequirement(100_000, 'USD')).toThrow(
        PaymentUnsupportedCapabilityError,
      );
    });

    it('rejects non-positive or non-integer amounts', () => {
      expect(() => evaluateUpiDebitAfaRequirement(0, 'INR')).toThrow(PaymentConfigError);
      expect(() => evaluateUpiDebitAfaRequirement(-500, 'INR')).toThrow(PaymentConfigError);
      expect(() => evaluateUpiDebitAfaRequirement(12.5, 'INR')).toThrow(PaymentConfigError);
    });
  });

  describe('evaluatePreDebitNotificationWindow', () => {
    it('accepts notification sent >= 24 hours before scheduled debit', () => {
      const result = evaluatePreDebitNotificationWindow(
        '2026-05-01T10:00:00Z',
        '2026-05-02T10:00:00Z',
      );
      expect(result.compliant).toBe(true);
      expect(result.leadTimeMs).toBe(RBI_MIN_PRE_DEBIT_NOTIFICATION_MS);
    });

    it('flags notification sent < 24 hours before scheduled debit as non-compliant', () => {
      const result = evaluatePreDebitNotificationWindow(
        '2026-05-01T10:00:01Z',
        '2026-05-02T10:00:00Z',
      );
      expect(result.compliant).toBe(false);
      expect(result.leadTimeMs).toBe(RBI_MIN_PRE_DEBIT_NOTIFICATION_MS - 1000);
    });

    it('flags missing notification timestamp as non-compliant', () => {
      const result = evaluatePreDebitNotificationWindow(null, '2026-05-02T10:00:00Z');
      expect(result.compliant).toBe(false);
      expect(result.leadTimeMs).toBeNull();
    });

    it('rejects notification timestamp later than scheduled debit', () => {
      expect(() =>
        evaluatePreDebitNotificationWindow('2026-05-02T10:00:01Z', '2026-05-02T10:00:00Z'),
      ).toThrow(PaymentConfigError);
    });
  });

  describe('computeDynamicInrQuote', () => {
    it('derives monthly Creator ($20) INR quote without AFA above threshold', () => {
      const quote = computeDynamicInrQuote({
        baseUsdAmountMinor: 2000,
        usdToInrRateDecimal: '85.50',
        taxMinor: 0,
        roundingMode: 'nearest_rupee',
      });
      expect(quote.baseInrAmountMinor).toBe(171_000);
      expect(quote.finalCustomerDebitMinor).toBe(171_000);
      expect(quote.requiresPerCycleAfa).toBe(false);
    });

    it('derives annual Creator ($220) INR quote and evaluates AFA against final debit including tax', () => {
      const quote = computeDynamicInrQuote({
        baseUsdAmountMinor: 22000,
        usdToInrRateDecimal: '85.00',
        taxMinor: 336_600,
        roundingMode: 'exact_paise',
      });
      expect(quote.baseInrAmountMinor).toBe(1_870_000);
      expect(quote.taxMinor).toBe(336_600);
      expect(quote.finalCustomerDebitMinor).toBe(2_206_600);
      expect(quote.requiresPerCycleAfa).toBe(true);
    });

    it('keeps tax separate and triggers AFA when tax pushes debit over ₹15,000', () => {
      const quote = computeDynamicInrQuote({
        baseUsdAmountMinor: 16500,
        usdToInrRateDecimal: '85.00',
        taxMinor: 252_450,
        roundingMode: 'exact_paise',
      });
      // Base = 1,402,500 (<= 15,000), final = 1,654,950 (> 15,000)
      expect(quote.baseInrAmountMinor).toBe(1_402_500);
      expect(quote.requiresPerCycleAfa).toBe(true);
    });

    it('enforces exact ₹15,000 and ₹15,000.01 AFA boundaries on final debit including tax', () => {
      const atLimit = computeDynamicInrQuote({
        baseUsdAmountMinor: 15000,
        usdToInrRateDecimal: '85.00',
        taxMinor: 225_000,
        roundingMode: 'exact_paise',
      });
      // 1,275,000 + 225,000 = 1,500,000 paise (exact ₹15,000) -> no AFA
      expect(atLimit.finalCustomerDebitMinor).toBe(1_500_000);
      expect(atLimit.requiresPerCycleAfa).toBe(false);

      const justOverLimit = computeDynamicInrQuote({
        baseUsdAmountMinor: 15000,
        usdToInrRateDecimal: '85.00',
        taxMinor: 225_001,
        roundingMode: 'exact_paise',
      });
      // 1,275,000 + 225,001 = 1,500,001 paise (₹15,000.01) -> requires AFA
      expect(justOverLimit.finalCustomerDebitMinor).toBe(1_500_001);
      expect(justOverLimit.requiresPerCycleAfa).toBe(true);
    });

    it('rejects safe-integer overflow on converted INR amounts', () => {
      expect(() =>
        computeDynamicInrQuote({
          baseUsdAmountMinor: Number.MAX_SAFE_INTEGER,
          usdToInrRateDecimal: '85.00',
          roundingMode: 'exact_paise',
        }),
      ).toThrow(PaymentConfigError);
    });

    it('rejects invalid FX rates or negative inputs', () => {
      expect(() =>
        computeDynamicInrQuote({ baseUsdAmountMinor: 2000, usdToInrRateDecimal: '0' }),
      ).toThrow(PaymentConfigError);
      expect(() =>
        computeDynamicInrQuote({ baseUsdAmountMinor: -1, usdToInrRateDecimal: '85.00' }),
      ).toThrow(PaymentConfigError);
      expect(() =>
        computeDynamicInrQuote({
          baseUsdAmountMinor: 2000,
          usdToInrRateDecimal: '85.00',
          taxMinor: -10,
        }),
      ).toThrow(PaymentConfigError);
    });
  });
});
