import { Money } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { AiNumberTokenError } from '../errors/ai-error';
import {
  NumberTokenRegistry,
  assertValidTokenKey,
  formatNumberToken,
  normalizeTokenKey,
} from './number-token-registry';

describe('NumberTokenRegistry', () => {
  it('registers money, integer, percent, and decimal values deterministically', () => {
    const reg1 = new NumberTokenRegistry();
    const reg2 = new NumberTokenRegistry();

    for (const reg of [reg1, reg2]) {
      reg.registerMoney('base.netContribution', Money.of(123456, 'USD'));
      reg.registerMoney('base.listPrice', { amountMinor: 1999, currency: 'USD' });
      reg.registerInteger('base.units', 500, 'units');
      reg.registerPercent('sensitivity.costVariance', '-5.5');
      reg.registerDecimal('input.fileSizeMb', '12.4', 'MB');
    }

    expect(reg1.entries()).toEqual(reg2.entries());
    expect(reg1.size).toBe(5);
    expect(reg1.resolve('{{N:base.netContribution}}').formattedValue).toBe('1234.56 USD');
    expect(reg1.resolve('base.listPrice').formattedValue).toBe('19.99 USD');
    expect(reg1.resolve('base.units').formattedValue).toBe('500 units');
    expect(reg1.resolve('sensitivity.costVariance').formattedValue).toBe('-5.5%');
    expect(reg1.resolve('input.fileSizeMb').formattedValue).toBe('12.4 MB');
  });

  it('rejects duplicate key registrations (collision handling)', () => {
    const reg = new NumberTokenRegistry();
    reg.registerInteger('base.units', 100);

    expect(() => reg.registerInteger('base.units', 100)).toThrow(AiNumberTokenError);
    expect(() => reg.registerMoney('base.units', { amountMinor: 100, currency: 'USD' })).toThrow(
      AiNumberTokenError,
    );
  });

  it('rejects invalid token keys and malformed numeric values', () => {
    expect(() => assertValidTokenKey('')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('.leadingDot')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('trailingDot.')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('a..b')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('bad space')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('{{N:nested}}')).toThrow(AiNumberTokenError);
    expect(() => assertValidTokenKey('a'.repeat(129))).toThrow(AiNumberTokenError);

    expect(formatNumberToken('base.units')).toBe('{{N:base.units}}');
    expect(normalizeTokenKey('{{N:base.units}}')).toBe('base.units');
    expect(normalizeTokenKey('base.units')).toBe('base.units');

    const reg = new NumberTokenRegistry();
    expect(() => reg.registerInteger('bad.float', 1.5)).toThrow(AiNumberTokenError);
    expect(() => reg.registerInteger('bad.nan', Number.NaN)).toThrow(AiNumberTokenError);
    expect(() => reg.registerPercent('bad.pct', '10%')).toThrow(AiNumberTokenError);
    expect(() => reg.registerDecimal('bad.dec', 'abc')).toThrow(AiNumberTokenError);
    expect(() => reg.registerMoney('bad.money', { amountMinor: 1.5, currency: 'USD' })).toThrow(
      AiNumberTokenError,
    );
  });

  it('enforces request-boundary isolation and freeze immutability', () => {
    const reqA = new NumberTokenRegistry();
    const reqB = new NumberTokenRegistry();

    reqA.registerInteger('base.units', 100);
    reqA.freeze();

    expect(reqA.isFrozen).toBe(true);
    expect(() => reqA.registerInteger('base.other', 200)).toThrow(AiNumberTokenError);

    // Separate request registry remains independent and mutable
    expect(reqB.has('base.units')).toBe(false);
    reqB.registerInteger('base.units', 999);
    expect(reqB.resolve('base.units').rawValue).toBe('999');
  });

  it('substitutes tokens strictly and fails on unresolvable tokens', () => {
    const reg = new NumberTokenRegistry();
    reg.registerMoney('base.net', Money.of(25000, 'USD'));
    reg.freeze();

    expect(reg.substituteTokens('Net is {{N:base.net}}.')).toBe('Net is 250.00 USD.');
    expect(() => reg.substituteTokens('Net is {{N:missing.key}}.')).toThrow(AiNumberTokenError);
    expect(reg.substituteTokens('Net is {{N:missing.key}}.', { strict: false })).toBe(
      'Net is {{N:missing.key}}.',
    );
    expect(() => reg.resolve('missing.key')).toThrow(AiNumberTokenError);
  });
});
