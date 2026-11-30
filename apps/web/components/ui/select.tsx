import { useId, type ReactNode, type SelectHTMLAttributes } from 'react';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  description?: string;
  error?: string;
  placeholder?: string;
  options?: readonly SelectOption[];
  invalid?: boolean;
  children?: ReactNode;
}

export function Select({
  id,
  label,
  description,
  error,
  placeholder,
  options,
  invalid = false,
  disabled = false,
  required = false,
  className = '',
  children,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...rest
}: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const descriptionId = description ? `${selectId}-description` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const isInvalid = Boolean(invalid || error || ariaInvalid);

  const describedBy =
    [ariaDescribedBy, descriptionId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={selectId} className="text-sm font-medium text-foreground">
          {label}
          {required ? (
            <span className="ml-1 text-danger-fg" aria-hidden="true">
              *
            </span>
          ) : null}
        </label>
      ) : null}

      {description ? (
        <p id={descriptionId} className="text-xs text-foreground-muted">
          {description}
        </p>
      ) : null}

      <select
        id={selectId}
        disabled={disabled}
        required={required}
        aria-describedby={describedBy}
        aria-invalid={isInvalid || undefined}
        className={[
          'h-10 w-full rounded-md border bg-surface px-3 py-2 text-sm text-foreground shadow-sm transition-colors',
          'focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring',
          isInvalid ? 'border-danger-solid' : 'border-border-strong',
          disabled ? 'bg-surface-muted opacity-60 cursor-not-allowed' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      >
        {placeholder ? (
          <option value="" disabled>
            {placeholder}
          </option>
        ) : null}
        {options
          ? options.map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))
          : children}
      </select>

      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger-fg">
          {error}
        </p>
      ) : null}
    </div>
  );
}
