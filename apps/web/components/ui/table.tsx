import type {
  HTMLAttributes,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';

export function Table({ className = '', ...rest }: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto rounded-lg border border-border bg-surface shadow-sm">
      <table
        className={['w-full border-collapse text-left text-sm text-foreground', className]
          .filter(Boolean)
          .join(' ')}
        {...rest}
      />
    </div>
  );
}

export function TableCaption({ className = '', ...rest }: HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption
      className={['px-4 py-2 text-left text-xs text-foreground-muted', className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export function TableHeader({ className = '', ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <thead
      className={[
        'border-b border-border bg-surface-subtle text-xs font-semibold uppercase tracking-wide text-foreground-muted',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export function TableBody({ className = '', ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return (
    <tbody className={['divide-y divide-border', className].filter(Boolean).join(' ')} {...rest} />
  );
}

export function TableRow({ className = '', ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr
      className={['transition-colors hover:bg-surface-subtle/60', className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export function TableHead({
  scope = 'col',
  className = '',
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={scope}
      className={['px-4 py-3 font-semibold text-foreground-muted', className]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  );
}

export function TableCell({ className = '', ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={['px-4 py-3 align-middle text-foreground', className].filter(Boolean).join(' ')}
      {...rest}
    />
  );
}
