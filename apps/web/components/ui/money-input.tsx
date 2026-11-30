import type { InputHTMLAttributes } from 'react';

export interface MoneyInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode'> {
  currencyCode?: string;
  invalid?: boolean;
}

/**
 * Presentational monetary input primitive.
 * Does not parse, round, or compute money values (P-01).
 */
export function MoneyInput({
  currencyCode = 'USD',
  invalid = false,
  disabled = false,
  className = '',
  ...rest
}: MoneyInputProps) {
  return (
    <div
      className={[
        'flex items-center rounded-md border bg-surface shadow-sm transition-colors',
        'focus-within:ring-2 focus-within:ring-ring focus-within:border-ring',
        invalid ? 'border-danger-solid' : 'border-border-strong',
        disabled ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <span
        aria-hidden="true"
        className="select-none border-r border-border px-3 py-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted"
      >
        {currencyCode}
      </span>
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        className="w-full bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-foreground-subtle focus:outline-none disabled:cursor-not-allowed"
        {...rest}
      />
    </div>
  );
}
