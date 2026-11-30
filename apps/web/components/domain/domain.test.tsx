import {
  PROVENANCE_DESCRIPTIONS,
  PROVENANCE_VALUES,
  SCENARIO_DISCLAIMER_TEXT,
} from '@nimphy/domain';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { DisclaimerBanner, ProvenanceBadge } from './index';

afterEach(() => {
  cleanup();
});

describe('Domain Components', () => {
  it('renders all four canonical ProvenanceBadge values with visible text labels', () => {
    const expectedLabels = {
      user_input: 'User input',
      official_fact: 'Official fact',
      estimate: 'Estimate',
      assumption: 'Assumption',
    } as const;

    render(
      <div>
        {PROVENANCE_VALUES.map((provenance) => (
          <ProvenanceBadge key={provenance} provenance={provenance} showDescription />
        ))}
      </div>,
    );

    for (const provenance of PROVENANCE_VALUES) {
      const label = expectedLabels[provenance];
      const badgeText = screen.getByText(label);
      expect(badgeText).toBeDefined();
      const badgeEl = badgeText.closest('[title]');
      expect(badgeEl?.getAttribute('title')).toBe(PROVENANCE_DESCRIPTIONS[provenance]);
    }
  });

  it('renders DisclaimerBanner with canonical SCENARIO_DISCLAIMER_TEXT from @nimphy/domain', () => {
    render(<DisclaimerBanner />);
    const note = screen.getByRole('note', { name: /disclaimer/i });
    expect(note.textContent).toContain('Illustrative Scenario Disclaimer');
    expect(note.textContent).toContain(SCENARIO_DISCLAIMER_TEXT);
  });

  it('passes automated axe accessibility checks for domain components', async () => {
    const { container } = render(
      <div>
        <DisclaimerBanner />
        <div className="flex gap-2">
          {PROVENANCE_VALUES.map((provenance) => (
            <ProvenanceBadge key={provenance} provenance={provenance} />
          ))}
        </div>
      </div>,
    );

    await expectNoAxeViolations(container);
  });
});
