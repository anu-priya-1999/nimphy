import { isValidCostVariancePercentString } from '../cases/shared-validation';
import { getLocaleNumberSeparators } from './money';

export type ParsePercentResult =
  | {
      readonly ok: true;
      readonly canonicalPercent: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

/**
 * Parses and normalizes a localized percentage input string into a canonical decimal string
 * without floating-point arithmetic, enforcing the server contract (including >= -100).
 */
export function parseLocalizedPercent(rawInput: string, locale?: string): ParsePercentResult {
  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter a percentage value.' };
  }

  if (/[eE]/.test(trimmed)) {
    return { ok: false, error: 'Scientific notation is not allowed.' };
  }

  if (trimmed.includes('%')) {
    return { ok: false, error: 'Enter the numeric percentage without a "%" symbol.' };
  }

  if (trimmed.startsWith('+')) {
    return { ok: false, error: 'Enter a percentage without a "+" sign.' };
  }

  const { decimalSeparator } = getLocaleNumberSeparators(locale);
  const isNegative = trimmed.startsWith('-');
  const unsigned = isNegative ? trimmed.slice(1) : trimmed;

  if (unsigned.length === 0) {
    return { ok: false, error: 'Enter a valid percentage value.' };
  }

  const parts = unsigned.split(decimalSeparator);
  if (parts.length > 2) {
    return { ok: false, error: 'Enter a valid percentage with at most one decimal separator.' };
  }

  const wholePart = parts[0] ?? '';
  const fracPart = parts.length === 2 ? parts[1] : undefined;

  if (!/^\d+$/.test(wholePart)) {
    return { ok: false, error: 'Percentage must contain digits only.' };
  }

  if (fracPart !== undefined && (fracPart.length === 0 || !/^\d+$/.test(fracPart))) {
    return { ok: false, error: 'Enter digits after the decimal separator.' };
  }

  const canonicalUnsigned = fracPart !== undefined ? `${wholePart}.${fracPart}` : wholePart;
  const canonicalPercent = isNegative ? `-${canonicalUnsigned}` : canonicalUnsigned;

  const check = isValidCostVariancePercentString(canonicalPercent);
  if (!check.valid) {
    if (check.reason === 'below_min') {
      return { ok: false, error: 'Cost variance percentage cannot be less than -100.' };
    }
    return { ok: false, error: 'Enter a valid decimal percentage (max 50 characters).' };
  }

  return { ok: true, canonicalPercent };
}
