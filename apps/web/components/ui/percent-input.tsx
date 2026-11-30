import type { InputHTMLAttributes } from 'react';

export interface PercentInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode'> {
  invalid?: boolean;
}

/**
 * Presentational percentage input primitive.
 * Does not parse or compute percentage values (P-01).
 */
export function PercentInput({
  invalid = false,
  disabled = false,
  className = '',
  ...rest
}: PercentInputProps) {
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
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        aria-invalid={invalid || rest['aria-invalid'] || undefined}
        className="w-full bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-foreground-subtle focus:outline-none disabled:cursor-not-allowed"
        {...rest}
      />
      <span
        aria-hidden="true"
        className="select-none border-l border-border px-3 py-2 text-xs font-semibold text-foreground-muted"
      >
        %
      </span>
    </div>
  );
}
