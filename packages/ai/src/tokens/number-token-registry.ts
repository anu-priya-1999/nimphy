import { Money, type CurrencyCode } from '@nimphy/domain';
import { AiNumberTokenError } from '../errors/ai-error';

export const NUMBER_TOKEN_KEY_MAX_LENGTH = 128;
export const NUMBER_TOKEN_KEY_REGEX = /^[A-Za-z0-9_.-]{1,128}$/;
export const NUMBER_TOKEN_EXACT_REGEX = /^\{\{N:([A-Za-z0-9_.-]{1,128})\}\}$/;
export const NUMBER_TOKEN_GLOBAL_REGEX = /\{\{N:([A-Za-z0-9_.-]{1,128})\}\}/g;

const DECIMAL_STRING_REGEX = /^-?\d+(\.\d+)?$/;

export type NumberTokenKind = 'money' | 'integer' | 'percent' | 'decimal';

export interface NumberTokenEntry {
  readonly key: string;
  readonly token: string;
  readonly kind: NumberTokenKind;
  readonly formattedValue: string;
  readonly rawValue: string;
  readonly currency?: CurrencyCode;
  readonly amountMinor?: number;
  readonly label?: string;
}

export interface MoneyInputDto {
  readonly amountMinor: number;
  readonly currency: CurrencyCode | string;
}

/**
 * Validates a number-token key (e.g. "base.netContribution", "breakEven.units").
 * Rejects empty strings, whitespace, control characters, path traversal (".."),
 * and leading/trailing dots.
 */
export function assertValidTokenKey(key: string): string {
  if (typeof key !== 'string' || key.length === 0 || key.length > NUMBER_TOKEN_KEY_MAX_LENGTH) {
    throw new AiNumberTokenError(
      `Invalid number-token key: expected 1..${NUMBER_TOKEN_KEY_MAX_LENGTH} characters`,
      { key: String(key) },
    );
  }
  if (
    !NUMBER_TOKEN_KEY_REGEX.test(key) ||
    key.startsWith('.') ||
    key.endsWith('.') ||
    key.includes('..')
  ) {
    throw new AiNumberTokenError(`Invalid number-token key format: "${key}"`, { key });
  }
  return key;
}

/**
 * Formats a validated key as a canonical placeholder token: `{{N:<key>}}`.
 */
export function formatNumberToken(key: string): string {
  const validKey = assertValidTokenKey(key);
  return `{{N:${validKey}}}`;
}

/**
 * Normalizes either a full token (`{{N:key}}`) or a bare key (`key`) to its key.
 */
export function normalizeTokenKey(tokenOrKey: string): string {
  if (typeof tokenOrKey !== 'string') {
    throw new AiNumberTokenError('Number token or key must be a string');
  }
  const match = NUMBER_TOKEN_EXACT_REGEX.exec(tokenOrKey);
  if (match && match[1]) {
    return assertValidTokenKey(match[1]);
  }
  return assertValidTokenKey(tokenOrKey);
}

/**
 * Request-scoped, deterministic registry mapping numeric domain values to stable `{{N:key}}` tokens.
 * Enforces collision detection (duplicate keys fail closed) and can be frozen after context build.
 */
export class NumberTokenRegistry {
  private readonly entriesByKey = new Map<string, NumberTokenEntry>();
  private frozen = false;

  get isFrozen(): boolean {
    return this.frozen;
  }

  get size(): number {
    return this.entriesByKey.size;
  }

  /**
   * Seals this registry against further registrations (request boundary enforcement).
   */
  freeze(): this {
    this.frozen = true;
    return this;
  }

  private assertMutable(): void {
    if (this.frozen) {
      throw new AiNumberTokenError('Cannot register number token on a frozen registry');
    }
  }

  private insertEntry(entry: NumberTokenEntry): NumberTokenEntry {
    this.assertMutable();
    if (this.entriesByKey.has(entry.key)) {
      throw new AiNumberTokenError(`Number-token key collision for "${entry.key}"`, {
        key: entry.key,
        token: entry.token,
      });
    }
    const frozenEntry = Object.freeze(entry);
    this.entriesByKey.set(entry.key, frozenEntry);
    return frozenEntry;
  }

  /**
   * Registers a Money value object or `{ amountMinor, currency }` DTO.
   * Formats using Money.toString() (e.g., "1234.56 USD") per doc 09 §6.
   */
  registerMoney(key: string, moneyOrDto: Money | MoneyInputDto, label?: string): NumberTokenEntry {
    const validKey = assertValidTokenKey(key);
    let money: Money;
    try {
      money = moneyOrDto instanceof Money ? moneyOrDto : Money.fromJSON(moneyOrDto);
    } catch (error) {
      throw new AiNumberTokenError(
        `Invalid money value for token "${validKey}": ${error instanceof Error ? error.message : 'unknown error'}`,
        { key: validKey },
      );
    }

    return this.insertEntry({
      key: validKey,
      token: formatNumberToken(validKey),
      kind: 'money',
      formattedValue: money.toString(),
      rawValue: money.toDecimalString(),
      currency: money.currency,
      amountMinor: money.amountMinor,
      ...(label !== undefined ? { label } : {}),
    });
  }

  /**
   * Registers a safe integer count (e.g., units sold, break-even units, rank).
   */
  registerInteger(key: string, value: number, unit?: string, label?: string): NumberTokenEntry {
    const validKey = assertValidTokenKey(key);
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
      throw new AiNumberTokenError(
        `Invalid integer value for token "${validKey}": expected safe integer`,
        { key: validKey },
      );
    }
    const normalizedValue = Object.is(value, -0) ? 0 : value;
    const rawValue = String(normalizedValue);
    const formattedValue = unit ? `${rawValue} ${unit}` : rawValue;

    return this.insertEntry({
      key: validKey,
      token: formatNumberToken(validKey),
      kind: 'integer',
      formattedValue,
      rawValue,
      ...(label !== undefined ? { label } : {}),
    });
  }

  /**
   * Registers an exact decimal percentage string (e.g., "10", "-5.5").
   */
  registerPercent(key: string, decimalString: string, label?: string): NumberTokenEntry {
    const validKey = assertValidTokenKey(key);
    if (typeof decimalString !== 'string') {
      throw new AiNumberTokenError(`Percent value for token "${validKey}" must be a string`, {
        key: validKey,
      });
    }
    const trimmed = decimalString.trim();
    if (!DECIMAL_STRING_REGEX.test(trimmed)) {
      throw new AiNumberTokenError(
        `Invalid percent decimal string for token "${validKey}": "${trimmed}"`,
        { key: validKey },
      );
    }

    return this.insertEntry({
      key: validKey,
      token: formatNumberToken(validKey),
      kind: 'percent',
      formattedValue: `${trimmed}%`,
      rawValue: trimmed,
      ...(label !== undefined ? { label } : {}),
    });
  }

  /**
   * Registers an exact decimal string (e.g., perturbation size, file size).
   */
  registerDecimal(
    key: string,
    decimalString: string,
    unit?: string,
    label?: string,
  ): NumberTokenEntry {
    const validKey = assertValidTokenKey(key);
    if (typeof decimalString !== 'string') {
      throw new AiNumberTokenError(`Decimal value for token "${validKey}" must be a string`, {
        key: validKey,
      });
    }
    const trimmed = decimalString.trim();
    if (!DECIMAL_STRING_REGEX.test(trimmed)) {
      throw new AiNumberTokenError(`Invalid decimal string for token "${validKey}": "${trimmed}"`, {
        key: validKey,
      });
    }
    const formattedValue = unit ? `${trimmed} ${unit}` : trimmed;

    return this.insertEntry({
      key: validKey,
      token: formatNumberToken(validKey),
      kind: 'decimal',
      formattedValue,
      rawValue: trimmed,
      ...(label !== undefined ? { label } : {}),
    });
  }

  has(tokenOrKey: string): boolean {
    try {
      const key = normalizeTokenKey(tokenOrKey);
      return this.entriesByKey.has(key);
    } catch {
      return false;
    }
  }

  get(tokenOrKey: string): NumberTokenEntry | undefined {
    const key = normalizeTokenKey(tokenOrKey);
    return this.entriesByKey.get(key);
  }

  resolve(tokenOrKey: string): NumberTokenEntry {
    const key = normalizeTokenKey(tokenOrKey);
    const entry = this.entriesByKey.get(key);
    if (!entry) {
      throw new AiNumberTokenError(`Unresolvable number token "${tokenOrKey}"`, { key });
    }
    return entry;
  }

  keys(): readonly string[] {
    return Object.freeze(Array.from(this.entriesByKey.keys()));
  }

  entries(): readonly NumberTokenEntry[] {
    return Object.freeze(Array.from(this.entriesByKey.values()));
  }

  /**
   * Substitutes all `{{N:key}}` tokens in text with their canonical formatted values.
   * When `strict` is true (default), throws AiNumberTokenError if any token cannot be resolved.
   */
  substituteTokens(text: string, options: { readonly strict?: boolean } = {}): string {
    if (typeof text !== 'string') {
      throw new AiNumberTokenError('Text for token substitution must be a string');
    }
    const strict = options.strict ?? true;
    return text.replace(NUMBER_TOKEN_GLOBAL_REGEX, (fullMatch, rawKey: string) => {
      const entry = this.entriesByKey.get(rawKey);
      if (!entry) {
        if (strict) {
          throw new AiNumberTokenError(`Unknown number token "${fullMatch}" in text`, {
            key: rawKey,
          });
        }
        return fullMatch;
      }
      return entry.formattedValue;
    });
  }
}
