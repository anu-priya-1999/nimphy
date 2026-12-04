import { describe, expect, it } from 'vitest';
import {
  formatMoneyDisplay,
  formatMoneyForInput,
  parseLocalizedMoney,
  parseLocalizedPercent,
} from './index';

describe('Money & Percentage Form Utilities', () => {
  describe('parseLocalizedMoney', () => {
    it('parses en-US amounts with optional grouping and exact minor units', () => {
      const simple = parseLocalizedMoney('14.99', 'USD', { locale: 'en-US' });
      expect(simple.ok).toBe(true);
      if (simple.ok) {
        expect(simple.amountMinor).toBe(1499);
        expect(simple.canonicalDecimal).toBe('14.99');
        expect(simple.money.currency).toBe('USD');
      }

      const grouped = parseLocalizedMoney('1,234.50', 'USD', { locale: 'en-US' });
      expect(grouped.ok).toBe(true);
      if (grouped.ok) {
        expect(grouped.amountMinor).toBe(123450);
      }

      // Avoids IEEE-754 float inaccuracy (19.99 * 100 === 1998.9999999999998)
      const floatTrap = parseLocalizedMoney('19.99', 'USD', { locale: 'en-US' });
      expect(floatTrap.ok).toBe(true);
      if (floatTrap.ok) {
        expect(floatTrap.amountMinor).toBe(1999);
      }
    });

    it('parses de-DE and fr-FR locale conventions accurately', () => {
      const de = parseLocalizedMoney('1.234,56', 'EUR', { locale: 'de-DE' });
      expect(de.ok).toBe(true);
      if (de.ok) {
        expect(de.amountMinor).toBe(123456);
        expect(de.canonicalDecimal).toBe('1234.56');
      }

      // In de-DE, "1.23" has invalid grouping (only 2 digits after '.')
      const deBadGroup = parseLocalizedMoney('1.23', 'EUR', { locale: 'de-DE' });
      expect(deBadGroup.ok).toBe(false);

      const frNbsp = parseLocalizedMoney('1\u202F234,56', 'EUR', { locale: 'fr-FR' });
      expect(frNbsp.ok).toBe(true);
      if (frNbsp.ok) {
        expect(frNbsp.amountMinor).toBe(123456);
      }

      const frSpace = parseLocalizedMoney('1 234,56', 'EUR', { locale: 'fr-FR' });
      expect(frSpace.ok).toBe(true);
      if (frSpace.ok) {
        expect(frSpace.amountMinor).toBe(123456);
      }
    });

    it('handles zero-minor-unit currencies (JPY) and rejects fractional digits', () => {
      const jpy = parseLocalizedMoney('1,500', 'JPY', { locale: 'ja-JP' });
      expect(jpy.ok).toBe(true);
      if (jpy.ok) {
        expect(jpy.amountMinor).toBe(1500);
        expect(jpy.canonicalDecimal).toBe('1500');
      }

      const jpyFrac = parseLocalizedMoney('1500.5', 'JPY', { locale: 'ja-JP' });
      expect(jpyFrac.ok).toBe(false);

      const jpyZeroFrac = parseLocalizedMoney('1500.00', 'JPY', { locale: 'ja-JP' });
      expect(jpyZeroFrac.ok).toBe(false);
    });

    it('rejects excess fraction digits, scientific notation, malformed grouping, and non-positive list prices', () => {
      expect(parseLocalizedMoney('12.345', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('1e3', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('1E-2', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('1,23', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney(',500', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('12.', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('.50', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('-5.00', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('+5.00', 'USD', { locale: 'en-US' }).ok).toBe(false);
      expect(parseLocalizedMoney('0', 'USD', { locale: 'en-US', allowZero: false }).ok).toBe(false);
      expect(parseLocalizedMoney('0', 'USD', { locale: 'en-US', allowZero: true }).ok).toBe(true);
    });

    it('rejects amounts exceeding Number.MAX_SAFE_INTEGER', () => {
      const huge = parseLocalizedMoney('999999999999999.99', 'USD', { locale: 'en-US' });
      expect(huge.ok).toBe(false);
    });
  });

  describe('formatMoneyForInput & formatMoneyDisplay', () => {
    it('formats minor units using Money domain API', () => {
      expect(formatMoneyForInput(1499, 'USD', 'en-US')).toBe('14.99');
      expect(formatMoneyForInput(1499, 'EUR', 'de-DE')).toBe('14,99');
      expect(formatMoneyForInput(1500, 'JPY', 'ja-JP')).toBe('1500');

      const displayUsd = formatMoneyDisplay(1499, 'USD', 'en-US');
      expect(displayUsd).toContain('14.99');
      const displayJpy = formatMoneyDisplay(1500, 'JPY', 'ja-JP');
      expect(displayJpy).toContain('1,500');
    });
  });

  describe('parseLocalizedPercent', () => {
    it('normalizes locale decimal separators and preserves canonical decimal strings', () => {
      const us = parseLocalizedPercent('12.5', 'en-US');
      expect(us).toEqual({ ok: true, canonicalPercent: '12.5' });

      const de = parseLocalizedPercent('-12,5', 'de-DE');
      expect(de).toEqual({ ok: true, canonicalPercent: '-12.5' });

      const minBoundary = parseLocalizedPercent('-100', 'en-US');
      expect(minBoundary).toEqual({ ok: true, canonicalPercent: '-100' });

      const largePositive = parseLocalizedPercent('2500.75', 'en-US');
      expect(largePositive).toEqual({ ok: true, canonicalPercent: '2500.75' });
    });

    it('rejects values below -100, scientific notation, and malformed inputs', () => {
      expect(parseLocalizedPercent('-100.01', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('-101', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('1e2', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('10%', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('+10', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('10.', 'en-US').ok).toBe(false);
      expect(parseLocalizedPercent('', 'en-US').ok).toBe(false);
    });
  });
});
