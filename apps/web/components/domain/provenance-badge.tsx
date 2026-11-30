import { PROVENANCE_DESCRIPTIONS, type Provenance } from '@nimphy/domain';
import type { HTMLAttributes } from 'react';

export interface ProvenanceBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  provenance: Provenance;
  showDescription?: boolean;
}

const PROVENANCE_LABELS: Readonly<Record<Provenance, string>> = {
  user_input: 'User input',
  official_fact: 'Official fact',
  estimate: 'Estimate',
  assumption: 'Assumption',
};

const PROVENANCE_CLASSES: Readonly<Record<Provenance, string>> = {
  user_input: 'bg-provenance-user-bg border-provenance-user-border text-provenance-user-fg',
  official_fact:
    'bg-provenance-official-bg border-provenance-official-border text-provenance-official-fg',
  estimate:
    'bg-provenance-estimate-bg border-provenance-estimate-border text-provenance-estimate-fg',
  assumption:
    'bg-provenance-assumption-bg border-provenance-assumption-border text-provenance-assumption-fg',
};

const PROVENANCE_SYMBOLS: Readonly<Record<Provenance, string>> = {
  user_input: 'UI',
  official_fact: 'OF',
  estimate: 'ES',
  assumption: 'AS',
};

/**
 * Displays a canonical @nimphy/domain Provenance classification with both
 * distinct visual styling and an explicit human-readable text label (P-07).
 */
export function ProvenanceBadge({
  provenance,
  showDescription = false,
  className = '',
  ...rest
}: ProvenanceBadgeProps) {
  const label = PROVENANCE_LABELS[provenance];
  const description = PROVENANCE_DESCRIPTIONS[provenance];
  const symbol = PROVENANCE_SYMBOLS[provenance];

  return (
    <span
      title={description}
      className={[
        'inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-semibold leading-5',
        PROVENANCE_CLASSES[provenance],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      <span
        aria-hidden="true"
        className="rounded-sm border border-current/30 px-1 text-[10px] font-bold tracking-wider"
      >
        {symbol}
      </span>
      <span>{label}</span>
      {showDescription ? <span className="sr-only"> — {description}</span> : null}
    </span>
  );
}
