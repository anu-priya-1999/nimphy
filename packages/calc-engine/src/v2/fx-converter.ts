import {
  type FxConversionStep,
  type FxRateSnapshot,
  type PublishingCurrencyCode,
  getPublishingMinorUnitExponent,
} from '@nimphy/domain';
import { CalcCurrencyMismatchError, CalcInputValidationError } from '../errors/calc-error';
import { Rational, type RoundingMode } from '../math/rational';
import type { BudgetedRationalContext } from './rational-budget';

/**
 * Explicit FX conversion using an immutable FxRateSnapshot (ADR-030 §A, §D).
 * Never performs implicit conversion; fails closed on missing or mismatched snapshot.
 *
 * Conservation:
 *   targetExact = sourceMinor * rate * 10^(toExp - fromExp)
 *   targetExact - roundingResidual === roundedTargetMinor
 */
export function convertCurrencyWithSnapshot(
  sourceAmount: Rational,
  sourceRoundedMinor: number,
  fromCurrency: PublishingCurrencyCode,
  toCurrency: PublishingCurrencyCode,
  fxSnapshot: FxRateSnapshot | null | undefined,
  roundingMode: RoundingMode,
  budget: BudgetedRationalContext,
): { targetExact: Rational; conversionStep: FxConversionStep } {
  if (!fxSnapshot) {
    throw new CalcCurrencyMismatchError(fromCurrency, toCurrency);
  }

  if (fxSnapshot.baseCurrency !== fromCurrency || fxSnapshot.quoteCurrency !== toCurrency) {
    throw new CalcInputValidationError(
      'FX_SNAPSHOT_CURRENCY_MISMATCH',
      `FxRateSnapshot (${fxSnapshot.baseCurrency}->${fxSnapshot.quoteCurrency}) does not match ${fromCurrency}->${toCurrency}`,
    );
  }

  const rate = budget.fromDecimal(fxSnapshot.rateDecimal);
  if (rate.isZero() || rate.isNegative()) {
    throw new CalcInputValidationError(
      'INVALID_FX_RATE',
      `FX rate must be strictly positive, received: ${fxSnapshot.rateDecimal}`,
    );
  }

  const fromExp = getPublishingMinorUnitExponent(fromCurrency);
  const toExp = getPublishingMinorUnitExponent(toCurrency);
  const expDiff = toExp - fromExp;

  let scaledAmount = sourceAmount;
  if (expDiff > 0) {
    const scale = Rational.from(10n ** BigInt(expDiff), 1n);
    scaledAmount = budget.multiply(sourceAmount, scale);
  } else if (expDiff < 0) {
    const scale = Rational.from(1n, 10n ** BigInt(-expDiff));
    scaledAmount = budget.multiply(sourceAmount, scale);
  }

  const targetExact = budget.multiply(scaledAmount, rate);
  const { roundedMinor, residual } = budget.round(targetExact, roundingMode);

  const conversionStep: FxConversionStep = {
    fromCurrency,
    toCurrency,
    fromMinorUnitExponent: fromExp,
    toMinorUnitExponent: toExp,
    sourceAmountMinor: sourceRoundedMinor,
    rateDecimal: fxSnapshot.rateDecimal,
    exactTargetDecimal: targetExact.toDecimalString(),
    roundedTargetMinor: roundedMinor,
    roundingMode,
    roundingResidualDecimal: residual.toDecimalString(),
    fxSnapshot,
  };

  return { targetExact, conversionStep };
}
