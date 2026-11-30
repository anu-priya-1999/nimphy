export interface AppFooterProps {
  className?: string;
}

export function AppFooter({ className = '' }: AppFooterProps) {
  return (
    <footer
      className={['border-t border-border bg-surface text-xs text-foreground-muted', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 py-6 sm:flex-row sm:px-6 lg:px-8">
        <p>&copy; {new Date().getFullYear()} Nimphy. All rights reserved.</p>
        <p className="text-foreground-subtle">
          Deterministic royalty estimation &amp; business case analysis
        </p>
      </div>
    </footer>
  );
}
