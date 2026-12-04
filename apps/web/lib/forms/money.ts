import {
  getMinorUnitExponent,
  InvalidMoneyError,
  Money,
  MoneyOverflowError,
  type CurrencyCode,
} from '@nimphy/domain';

export interface LocaleNumberSeparators {
  readonly decimalSeparator: string;
  readonly groupSeparator: string;
  readonly isWhitespaceGroup: boolean;
}

export type ParseMoneyResult =
  | {
      readonly ok: true;
      readonly money: Money;
      readonly amountMinor: number;
      readonly canonicalDecimal: string;
    }
  | {
      readonly ok: false;
      readonly error: string;
    };

export interface ParseLocalizedMoneyOptions {
  readonly locale?: string;
  readonly allowZero?: boolean;
}

const WHITESPACE_GROUP_CHARS = new Set([' ', '\u00A0', '\u202F']);

/**
 * Resolves locale-specific decimal and grouping separators using `Intl.NumberFormat.formatToParts()`.
 */
export function getLocaleNumberSeparators(locale?: string): LocaleNumberSeparators {
  const parts = new Intl.NumberFormat(locale).formatToParts(1234567.89);
  const decimalSeparator = parts.find((part) => part.type === 'decimal')?.value ?? '.';
  const groupSeparator = parts.find((part) => part.type === 'group')?.value ?? ',';
  return {
    decimalSeparator,
    groupSeparator,
    isWhitespaceGroup: WHITESPACE_GROUP_CHARS.has(groupSeparator),
  };
}

function splitByGroupSeparator(
  wholePart: string,
  groupSeparator: string,
  isWhitespaceGroup: boolean,
): string[] | null {
  if (isWhitespaceGroup) {
    const hasWhitespaceGroup =
      wholePart.includes(' ') || wholePart.includes('\u00A0') || wholePart.includes('\u202F');
    return hasWhitespaceGroup ? wholePart.split(/[ \u00A0\u202F]/) : null;
  }
  return wholePart.includes(groupSeparator) ? wholePart.split(groupSeparator) : null;
}

/**
 * Parses a localized monetary input string into an exact `Money` value object
 * without using floating-point arithmetic (`parseFloat` or `Number * 100`).
 */
export function parseLocalizedMoney(
  rawInput: string,
  currency: CurrencyCode,
  options: ParseLocalizedMoneyOptions = {},
): ParseMoneyResult {
  const { locale, allowZero = false } = options;
  const trimmed = rawInput.trim();

  if (trimmed.length === 0) {
    return { ok: false, error: 'Enter an amount.' };
  }

  if (/[eE]/.test(trimmed)) {
    return { ok: false, error: 'Scientific notation is not allowed.' };
  }

  if (trimmed.startsWith('-')) {
    return { ok: false, error: 'Amount cannot be negative.' };
  }

  if (trimmed.startsWith('+')) {
    return { ok: false, error: 'Enter a plain numeric amount without a "+" sign.' };
  }

  const { decimalSeparator, groupSeparator, isWhitespaceGroup } = getLocaleNumberSeparators(locale);

  const decimalParts = trimmed.split(decimalSeparator);
  if (decimalParts.length > 2) {
    return { ok: false, error: 'Enter a valid amount with at most one decimal separator.' };
  }

  const wholePart = decimalParts[0] ?? '';
  const fracPart = decimalParts.length === 2 ? decimalParts[1] : undefined;

  if (wholePart.length === 0) {
    return { ok: false, error: 'Enter a leading digit before the decimal separator.' };
  }

  if (fracPart !== undefined) {
    if (fracPart.length === 0) {
      return { ok: false, error: 'Enter digits after the decimal separator.' };
    }
    if (!/^\d+$/.test(fracPart)) {
      return { ok: false, error: 'Fractional part must contain digits only.' };
    }
  }

  const exponent = getMinorUnitExponent(currency);
  if (fracPart !== undefined && fracPart.length > exponent) {
    if (exponent === 0) {
      return {
        ok: false,
        error: `${currency} does not support fractional minor units.`,
      };
    }
    return {
      ok: false,
      error: `${currency} supports at most ${exponent} decimal places.`,
    };
  }

  let canonicalWhole: string;
  const groupedSegments = splitByGroupSeparator(wholePart, groupSeparator, isWhitespaceGroup);
  if (groupedSegments !== null) {
    const first = groupedSegments[0] ?? '';
    if (!/^\d{1,3}$/.test(first)) {
      return { ok: false, error: 'Invalid thousands grouping in amount.' };
    }
    for (let i = 1; i < groupedSegments.length; i++) {
      if (!/^\d{3}$/.test(groupedSegments[i] ?? '')) {
        return { ok: false, error: 'Invalid thousands grouping in amount.' };
      }
    }
    canonicalWhole = groupedSegments.join('');
  } else {
    if (!/^\d+$/.test(wholePart)) {
      return { ok: false, error: 'Amount contains invalid characters.' };
    }
    canonicalWhole = wholePart;
  }

  const canonicalDecimal =
    fracPart !== undefined ? `${canonicalWhole}.${fracPart}` : canonicalWhole;

  try {
    const money = Money.fromDecimal(canonicalDecimal, currency);
    if (!allowZero && money.isZero()) {
      return { ok: false, error: 'Amount must be greater than zero.' };
    }
    return {
      ok: true,
      money,
      amountMinor: money.amountMinor,
      canonicalDecimal,
    };
  } catch (error) {
    if (error instanceof MoneyOverflowError) {
      return { ok: false, error: 'Amount exceeds the supported numeric range.' };
    }
    if (error instanceof InvalidMoneyError) {
      return { ok: false, error: error.message };
    }
    return { ok: false, error: 'Enter a valid monetary amount.' };
  }
}

/**
 * Formats persisted minor-unit integer money into an editable localized decimal string
 * (without grouping separators) using `Money.toDecimalString()`.
 */
export function formatMoneyForInput(
  amountMinor: number,
  currency: CurrencyCode,
  locale?: string,
): string {
  const money = Money.of(amountMinor, currency);
  const canonical = money.toDecimalString();
  const { decimalSeparator } = getLocaleNumberSeparators(locale);
  return decimalSeparator === '.' ? canonical : canonical.replace('.', decimalSeparator);
}

/**
 * Formats persisted minor-unit integer money for read-only display using `Money` metadata
 * and `Intl.NumberFormat` without floating-point conversion.
 */
export function formatMoneyDisplay(
  amountMinor: number,
  currency: CurrencyCode,
  locale?: string,
): string {
  const money = Money.of(amountMinor, currency);
  const decimalStr = money.toDecimalString();
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  });
  return formatter.format(decimalStr as unknown as number);
}
