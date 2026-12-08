import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoAxeViolations } from '../test-utils/axe';
import { CaseInputsForm } from './case-inputs-form';
import { CaseListView } from './case-list-view';
import { CreateCaseForm } from './create-case-form';

const pushMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: pushMock,
  }),
}));

const CASE_ID = '11111111-1111-4111-8111-111111111111';

function makeCaseDto(
  overrides?: Partial<{ id: string; title: string; status: 'active' | 'archived' }>,
) {
  return {
    id: overrides?.id ?? CASE_ID,
    title: overrides?.title ?? 'Sci-Fi Novel',
    status: overrides?.status ?? 'active',
    createdAt: '2026-11-29T10:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
  };
}

describe('Case List, Create, and Inputs UI', () => {
  beforeEach(() => {
    pushMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('CaseListView', () => {
    it('renders populated list, status filter, pagination, and archive/restore', async () => {
      const fetchMock = vi
        .fn()
        // Filter to archived
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                makeCaseDto({
                  id: '22222222-2222-4222-8222-222222222222',
                  title: 'Old Book',
                  status: 'archived',
                }),
              ],
              nextCursor: 'cursor-2',
            }),
            { status: 200 },
          ),
        )
        // Load more
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              items: [
                makeCaseDto({
                  id: '33333333-3333-4333-8333-333333333333',
                  title: 'Older Book',
                  status: 'archived',
                }),
              ],
              nextCursor: null,
            }),
            { status: 200 },
          ),
        )
        // Restore CSRF + PATCH
        .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify(
              makeCaseDto({
                id: '22222222-2222-4222-8222-222222222222',
                title: 'Old Book',
                status: 'active',
              }),
            ),
            { status: 200 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const { container } = render(
        <CaseListView initialItems={[makeCaseDto()]} initialNextCursor={null} />,
      );

      expect(screen.getByRole('link', { name: 'Sci-Fi Novel' }).getAttribute('href')).toBe(
        `/cases/${CASE_ID}/inputs`,
      );
      await expectNoAxeViolations(container);

      fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
      await waitFor(() => expect(screen.getByText('Old Book')).toBeDefined());

      fireEvent.click(screen.getByRole('button', { name: 'Load more cases' }));
      await waitFor(() => expect(screen.getByText('Older Book')).toBeDefined());

      fireEvent.click(screen.getAllByRole('button', { name: 'Restore' })[0]!);
      await waitFor(() => expect(screen.queryByText('Old Book')).toBeNull());
    });

    it('renders empty, error with correlationId, and unauthorized states', () => {
      render(<CaseListView initialItems={[]} initialNextCursor={null} />);
      expect(screen.getByText('No cases yet')).toBeDefined();
      cleanup();

      render(
        <CaseListView
          initialItems={[]}
          initialNextCursor={null}
          initialError={{ message: 'Failed to load', correlationId: 'corr-123' }}
        />,
      );
      expect(screen.getByRole('alert').textContent).toContain('corr-123');
      cleanup();

      render(<CaseListView initialItems={[]} initialNextCursor={null} initialUnauthorized />);
      expect(screen.getByText('Sign in required')).toBeDefined();
    });
  });

  describe('CreateCaseForm', () => {
    it('validates title locally, prevents duplicate submission, and navigates on success', async () => {
      let resolvePost: ((value: Response) => void) | null = null;
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200 }))
        .mockImplementationOnce(
          () =>
            new Promise<Response>((resolve) => {
              resolvePost = resolve;
            }),
        );
      vi.stubGlobal('fetch', fetchMock);

      const { container } = render(<CreateCaseForm />);
      await expectNoAxeViolations(container);

      fireEvent.click(screen.getByRole('button', { name: 'Create case' }));
      expect(screen.getByRole('alert').textContent).toContain('1 and 200 characters');
      expect(fetchMock).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText(/Case title/i), {
        target: { value: '  My New Book  ' },
      });

      const submitBtn = screen.getByRole('button', { name: 'Create case' });
      fireEvent.click(submitBtn);
      fireEvent.click(submitBtn);

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      resolvePost!(
        new Response(JSON.stringify(makeCaseDto({ id: CASE_ID, title: 'My New Book' })), {
          status: 201,
        }),
      );

      await waitFor(() => expect(pushMock).toHaveBeenCalledWith(`/cases/${CASE_ID}/inputs`));
    });
  });

  describe('CaseInputsForm', () => {
    it('synchronizes base scenario price, handles currency switching, and preserves evidenceRefs', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              revisionId: 'rev-2',
              revisionNo: 2,
              inputsHash: 'sha256:abc',
              warnings: [
                {
                  code: 'WARN-MISSING-EVIDENCE',
                  fieldPath: 'unitProductionCost',
                  message: 'No evidence attached.',
                },
              ],
            }),
            { status: 201 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      const initialRevision = {
        revisionNo: 1,
        inputsHash: 'sha256:old',
        createdAt: '2026-11-29T00:00:00.000Z',
        inputs: {
          marketplace: 'Amazon KDP US',
          format: 'paperback',
          pageCount: 300,
          listPrice: {
            value: { amountMinor: 1499, currency: 'USD' },
            provenance: 'official_fact',
            evidenceRefs: ['ev-list-1'],
          },
          fixedCosts: [
            {
              label: 'Cover Design',
              value: { amountMinor: 50000, currency: 'USD' },
              provenance: 'estimate',
              evidenceRefs: ['ev-fc-1'],
            },
            {
              label: 'Editing',
              value: { amountMinor: 80000, currency: 'USD' },
              provenance: 'user_input',
              evidenceRefs: ['ev-fc-2'],
            },
          ],
          scenarios: {
            low: { units: 100, listPriceMinor: 1299, costVariancePercent: '10' },
            base: { units: 400, listPriceMinor: 1499, costVariancePercent: '0' },
            high: { units: 1000, listPriceMinor: 1799, costVariancePercent: '-5' },
          },
        },
      };

      const { container } = render(
        <CaseInputsForm
          caseId={CASE_ID}
          caseTitle="Sci-Fi Novel"
          caseStatus="active"
          initialRevision={initialRevision}
        />,
      );

      await expectNoAxeViolations(container);

      // Base scenario price is read-only / disabled and mirrors list price
      const listPriceInput = screen.getByRole('textbox', {
        name: /^List price/i,
      }) as HTMLInputElement;
      expect(listPriceInput.value).toBe('14.99');

      const scenarioPriceInputs = screen.getAllByLabelText(
        /Scenario list price/i,
      ) as HTMLInputElement[];
      const basePriceInput = scenarioPriceInputs[1]!;
      expect(basePriceInput.disabled).toBe(true);
      expect(basePriceInput.value).toBe('14.99');

      // Remove first fixed cost ("Cover Design"); second fixed cost ("Editing") keeps ev-fc-2
      fireEvent.click(screen.getByRole('button', { name: 'Remove fixed cost 1: Cover Design' }));

      // Add a new fixed cost
      fireEvent.click(screen.getByRole('button', { name: 'Add fixed cost' }));
      const labelInputs = screen.getAllByLabelText(/^Label/i) as HTMLInputElement[];
      const amountInputs = screen.getAllByLabelText(/^Amount/i) as HTMLInputElement[];
      fireEvent.change(labelInputs[1]!, { target: { value: 'Marketing' } });
      fireEvent.change(amountInputs[1]!, { target: { value: '250.00' } });

      // Save revision
      fireEvent.click(screen.getByRole('button', { name: 'Save revision' }));

      await waitFor(() => expect(screen.getByText('Saved Revision #2')).toBeDefined());
      expect(screen.getByText('Missing evidence warnings')).toBeDefined();

      const postCall = fetchMock.mock.calls[1]!;
      const sentBody = JSON.parse(String(postCall[1]?.body));
      expect(sentBody.inputs.listPrice.evidenceRefs).toEqual(['ev-list-1']);
      expect(sentBody.inputs.fixedCosts[0].label).toBe('Editing');
      expect(sentBody.inputs.fixedCosts[0].evidenceRefs).toEqual(['ev-fc-2']);
      expect(sentBody.inputs.fixedCosts[1].label).toBe('Marketing');
      expect(sentBody.inputs.fixedCosts[1].value.amountMinor).toBe(25000);
      expect(sentBody.inputs.scenarios.base.listPriceMinor).toBe(1499);
    });

    it('clears monetary values on currency change while preserving non-monetary state and shows accessible error summary on invalid submit', async () => {
      render(
        <CaseInputsForm
          caseId={CASE_ID}
          caseTitle="New Book"
          caseStatus="active"
          initialRevision={null}
        />,
      );

      fireEvent.change(screen.getByLabelText(/^Marketplace/i), {
        target: { value: 'Amazon KDP' },
      });
      fireEvent.change(screen.getByRole('textbox', { name: /^List price/i }), {
        target: { value: '19.99' },
      });

      // Base scenario price mirrors 19.99
      const scenarioPriceInputs = screen.getAllByLabelText(
        /Scenario list price/i,
      ) as HTMLInputElement[];
      expect(scenarioPriceInputs[1]!.value).toBe('19.99');

      // Switch currency to JPY -> monetary cleared, marketplace preserved, notice shown
      fireEvent.change(screen.getByLabelText(/^Currency/i), {
        target: { value: 'JPY' },
      });

      expect((screen.getByLabelText(/^Marketplace/i) as HTMLInputElement).value).toBe('Amazon KDP');
      expect(
        (screen.getByRole('textbox', { name: /^List price/i }) as HTMLInputElement).value,
      ).toBe('');
      expect(screen.getByText('Monetary fields cleared')).toBeDefined();

      // Submitting incomplete form shows accessible error summary
      fireEvent.click(screen.getByRole('button', { name: 'Save revision' }));
      await waitFor(() =>
        expect(
          screen.getByRole('heading', { name: /validation issues before saving/i }),
        ).toBeDefined(),
      );
    });

    it('displays server validation errors and correlationId when EP-006 fails', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              code: 'ERR-VAL-001',
              title: 'Validation failed',
              status: 422,
              correlationId: 'corr-save-999',
              errors: [
                {
                  path: 'inputs.marketplace',
                  code: 'ERR-VAL-002',
                  message: 'marketplace is invalid',
                },
              ],
            }),
            { status: 422 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      render(
        <CaseInputsForm
          caseId={CASE_ID}
          caseTitle="New Book"
          caseStatus="active"
          initialRevision={{
            revisionNo: 1,
            inputsHash: 'sha256:old',
            createdAt: '2026-11-29T00:00:00.000Z',
            inputs: {
              marketplace: 'Amazon KDP',
              format: 'ebook',
              listPrice: { value: { amountMinor: 999, currency: 'USD' }, provenance: 'user_input' },
              fixedCosts: [],
              scenarios: {
                low: { units: 10, listPriceMinor: 899 },
                base: { units: 50, listPriceMinor: 999 },
                high: { units: 100, listPriceMinor: 1199 },
              },
            },
          }}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Save revision' }));

      await waitFor(() => {
        const alerts = screen.getAllByRole('alert');
        expect(alerts.some((el) => el.textContent?.includes('corr-save-999'))).toBe(true);
      });
    });

    it('tracks dirty state against the last saved revision and passes hasUnsavedChanges to RunCalculationPanel', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({ csrfToken: 'tok' }), { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              revisionId: 'rev-2',
              revisionNo: 2,
              inputsHash: 'sha256:new',
              warnings: [],
            }),
            { status: 201 },
          ),
        );
      vi.stubGlobal('fetch', fetchMock);

      render(
        <CaseInputsForm
          caseId={CASE_ID}
          caseTitle="Dirty State Book"
          caseStatus="active"
          initialRevision={{
            revisionNo: 1,
            inputsHash: 'sha256:old',
            createdAt: '2026-11-29T00:00:00.000Z',
            inputs: {
              marketplace: 'Amazon KDP',
              format: 'ebook',
              listPrice: { value: { amountMinor: 999, currency: 'USD' }, provenance: 'user_input' },
              fixedCosts: [],
              scenarios: {
                low: { units: 10, listPriceMinor: 899 },
                base: { units: 50, listPriceMinor: 999 },
                high: { units: 100, listPriceMinor: 1199 },
              },
            },
          }}
        />,
      );

      // Initially clean: no unsaved changes warning
      expect(screen.queryByText('Unsaved input edits')).toBeNull();
      expect(screen.getByText('Target: Revision #1')).toBeDefined();

      // Edit marketplace -> dirty warning appears, referencing Revision #1
      fireEvent.change(screen.getByLabelText(/^Marketplace/i), {
        target: { value: 'Amazon KDP UK' },
      });
      expect(screen.getByText('Unsaved input edits')).toBeDefined();
      expect(
        screen.getByText(/Running a calculation now will evaluate saved Revision #1/i),
      ).toBeDefined();

      // Revert edit back to saved value -> clean again
      fireEvent.change(screen.getByLabelText(/^Marketplace/i), {
        target: { value: 'Amazon KDP' },
      });
      expect(screen.queryByText('Unsaved input edits')).toBeNull();

      // Make another edit -> dirty warning returns
      fireEvent.change(screen.getByRole('textbox', { name: /^List price/i }), {
        target: { value: '12.99' },
      });
      expect(screen.getByText('Unsaved input edits')).toBeDefined();

      // Save revision -> clean again, target updates to Revision #2
      fireEvent.click(screen.getByRole('button', { name: 'Save revision' }));
      await waitFor(() => expect(screen.getByText('Saved Revision #2')).toBeDefined());
      expect(screen.getByText('Target: Revision #2')).toBeDefined();
      expect(screen.queryByText('Unsaved input edits')).toBeNull();
    });
  });
});
