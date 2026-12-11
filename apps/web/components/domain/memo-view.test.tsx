// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import { MemoView } from './memo-view';
import type { MemoDto } from '@/lib/memos/use-cases';

const SAMPLE_MEMO: MemoDto = {
  id: '019372b0-0000-7000-8000-000000000001',
  runId: '019372a0-0000-7000-8000-000000000001',
  promptVersion: '1.0.0',
  modelId: 'fake-deterministic-v1',
  validationStatus: 'passed',
  isIllustrative: true,
  disclaimer: SCENARIO_DISCLAIMER_TEXT,
  createdAt: '2026-12-10T10:05:00.000Z',
  content: {
    summary: 'Illustrative summary for the book launch case.',
    sections: [
      {
        heading: 'executive_summary',
        paragraphs: [
          {
            text: 'Base scenario net contribution is 1336.00 USD.',
            numberRefs: ['{{N:scenarios.base.netContribution}}'],
          },
        ],
      },
    ],
    uncertainties: ['Unit production cost is an estimate.'],
    missingEvidenceNotes: ['listPrice'],
    questionsToInvestigate: ['Confirm printing cost quote with vendor.'],
    disclaimerAcknowledged: true,
  },
};

describe('MemoView component', () => {
  it('renders disclaimer, empty state, and ADR-017 production notice when disabled', () => {
    render(
      <MemoView
        caseId="case-1"
        caseTitle="Mystery Novel"
        runId="run-1"
        initialMemo={null}
        productionAiDisabled={true}
      />,
    );

    expect(screen.getByText(SCENARIO_DISCLAIMER_TEXT)).toBeTruthy();
    expect(screen.getByText(/AI Memo Generation Disabled in Production/i)).toBeTruthy();
    expect(screen.getByText(/No memo has been generated/i)).toBeTruthy();
    const button = screen.getByRole('button', { name: /Generate Memo/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('renders persisted memo sections, validation badge, and uncertainties', () => {
    render(
      <MemoView
        caseId="case-1"
        caseTitle="Mystery Novel"
        runId="run-1"
        initialMemo={SAMPLE_MEMO}
        productionAiDisabled={false}
      />,
    );

    expect(screen.getByText('Grounded & Validated')).toBeTruthy();
    expect(screen.getByText('Illustrative summary for the book launch case.')).toBeTruthy();
    expect(screen.getByText('Executive Summary')).toBeTruthy();
    expect(screen.getByText('Unit production cost is an estimate.')).toBeTruthy();
  });

  it('fails closed when entitlementRequired is true and never renders memo content', () => {
    render(
      <MemoView
        caseId="case-1"
        caseTitle="Mystery Novel"
        runId="run-1"
        initialMemo={SAMPLE_MEMO}
        productionAiDisabled={false}
        entitlementRequired={true}
      />,
    );

    expect(screen.getByText(/Entitlement Required for Memo Content/i)).toBeTruthy();
    expect(screen.queryByText('Illustrative summary for the book launch case.')).toBeNull();
    const button = screen.getByRole('button', { name: /Generate Memo/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
