import type { HTMLAttributes, ReactNode } from 'react';

export type CalloutVariant = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

export interface CalloutProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CalloutVariant;
  title?: string;
  icon?: ReactNode;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CalloutVariant, string> = {
  info: 'bg-info-bg border-info-border text-info-fg',
  success: 'bg-success-bg border-success-border text-success-fg',
  warning: 'bg-warning-bg border-warning-border text-warning-fg',
  danger: 'bg-danger-bg border-danger-border text-danger-fg',
  neutral: 'bg-surface-muted border-border text-foreground',
};

const DEFAULT_ROLES: Record<CalloutVariant, 'alert' | 'status' | 'note'> = {
  danger: 'alert',
  warning: 'status',
  success: 'status',
  info: 'note',
  neutral: 'note',
};

export function Callout({
  variant = 'info',
  title,
  icon,
  role,
  className = '',
  children,
  ...rest
}: CalloutProps) {
  const resolvedRole = role ?? DEFAULT_ROLES[variant];

  return (
    <div
      role={resolvedRole}
      className={[
        'rounded-lg border p-4 text-sm leading-relaxed',
        VARIANT_CLASSES[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {title || icon ? (
        <div className="mb-1 flex items-center gap-2 font-semibold">
          {icon ? (
            <span className="shrink-0" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          {title ? <span>{title}</span> : null}
        </div>
      ) : null}
      <div>{children}</div>
    </div>
  );
}
