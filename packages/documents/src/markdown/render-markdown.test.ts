import { describe, expect, it } from 'vitest';
import { assembleDossier } from '../dossier/assemble-dossier';
import { createValidDossierInput } from '../dossier/test-fixtures';
import type { DossierDocument } from '../dossier/types';
import { DossierRenderError } from '../errors/document-error';
import { renderDossierMarkdown } from './render-markdown';

/**
 * Strips fenced code blocks and CommonMark inline code spans so we can verify
 * that no clickable link or GFM autolink syntax survives in rendered prose.
 */
function stripCodeBlocksAndSpans(markdown: string): string {
  const withoutFences = markdown.replace(/^(`{3,})[^\n]*\n[\s\S]*?\n\1$/gm, '');
  return withoutFences.replace(/(`+)([\s\S]*?)\1/g, '');
}

describe('renderDossierMarkdown', () => {
  it('renders all 12 sections in fixed canonical order for a valid dossier', () => {
    const dossier = assembleDossier(createValidDossierInput());
    const rendered = renderDossierMarkdown(dossier);

    const expectedHeadings = [
      '# Business Case Dossier:',
      '## 1. Business Case Context',
      '## 2. Executive Summary',
      '## 3. Calculation Inputs and Provenance',
      '## 4. Rule Pack Identity',
      '## 5. Scenario Results (Low / Base / High)',
      '## 6. Break-Even Analysis',
      '## 7. Sensitivity Analysis',
      '## 8. Evidence and Missing-Evidence Disclosures',
      '## 9. Uncertainties and Assumptions',
      '## 10. Questions to Investigate',
      '## 11. Required Disclaimers',
      '## 12. Trace Appendix',
    ];

    let lastIndex = -1;
    for (const heading of expectedHeadings) {
      const idx = rendered.markdown.indexOf(heading);
      expect(idx).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }
  });

  it('neutralizes adversarial HTML, scripts, links, images, headings, and code fences across user fields', () => {
    const input = createValidDossierInput();
    input.businessCase = {
      ...input.businessCase,
      title: 'My Book <script>alert(1)</script> ![img](https://evil.com/x.png) | col',
    };
    input.memo = {
      ...input.memo,
      content: {
        ...input.memo.content,
        summary:
          'First paragraph.\n\n# Injected Heading\n[ref]: https://evil.com\n\n```js\nalert(1)\n```\n<svg onload=alert(1)>',
        uncertainties: ['[Click](javascript:alert(1))'],
        questionsToInvestigate: ['<iframe src="https://evil.com"></iframe>'],
      },
    };
    input.evidenceItems = [
      {
        revisionId: input.run.revisionId,
        kind: 'url',
        fieldPath: 'listPrice',
        provenance: 'user_input',
        summary: 'See <https://evil.com/phish> and <div>raw html</div> | pipe',
        sourceRef: 'https://untrusted.example.com/path?a=1',
        capturedAt: '2026-11-10',
      },
    ];
    input.run = {
      ...input.run,
      trace: {
        note: '````\n# Breakout attempt\n````',
      },
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);

    expect(markdown).not.toContain('<script>');
    expect(markdown).not.toContain('<svg');
    expect(markdown).not.toContain('<iframe');
    expect(markdown).not.toContain('<div>');
    expect(markdown).not.toContain('<https://');
    expect(markdown).not.toContain('![img](');
    expect(markdown).not.toContain('[Click](javascript:');
    expect(markdown).not.toMatch(/^# Injected Heading$/m);
    expect(markdown).not.toMatch(/^\[ref\]:/m);
    // Untrusted sourceRef must not be rendered as a clickable link
    expect(markdown).not.toContain('](https://untrusted.example.com');
    expect(markdown).toContain('https\\://untrusted.example.com/path?a=1');
    // Trace code fence must use at least 5 backticks to contain 4-backtick payload
    expect(markdown).toContain('`````json\n');
  });

  it('renders empty evidence and unreachable break-even cleanly', () => {
    const input = createValidDossierInput();
    input.evidenceItems = [];
    input.run = {
      ...input.run,
      missingEvidence: [],
      breakEven: {
        reachable: false,
        unreachableReason: 'ZERO_CONTRIBUTION',
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        unitContribution: { amountMinor: 0, currency: 'USD', formatted: '0.00 USD' },
      },
    };
    input.memo = {
      ...input.memo,
      content: {
        ...input.memo.content,
        missingEvidenceNotes: [],
      },
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);

    expect(markdown).toContain('No evidence items attached.');
    expect(markdown).toContain('### Missing Evidence\n\nNone.');
    expect(markdown).toContain('- **Status:** Unreachable');
    expect(markdown).toContain('- **Unreachable Reason:** ZERO\\_CONTRIBUTION');
  });

  it('renders explicit unavailability when breakEven.unitContribution is null', () => {
    const input = createValidDossierInput();
    input.run = {
      ...input.run,
      breakEven: {
        reachable: false,
        unreachableReason: 'NEGATIVE_CONTRIBUTION',
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '2000.00 USD' },
        unitContribution: null,
      },
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);

    expect(markdown).toContain('- **Status:** Unreachable');
    expect(markdown).toContain('- **Unit Contribution:** Unavailable');
    expect(markdown).not.toContain('- **Unit Contribution:** 0.00 USD');
  });

  it('resolves memo headings safely against Object.prototype keys (toString, constructor, valueOf)', () => {
    const input = createValidDossierInput();
    input.memo = {
      ...input.memo,
      content: {
        ...input.memo.content,
        sections: [
          { heading: 'toString', paragraphs: [{ text: 'Body one.', numberRefs: [] }] },
          { heading: 'constructor', paragraphs: [{ text: 'Body two.', numberRefs: [] }] },
          { heading: 'valueOf', paragraphs: [{ text: 'Body three.', numberRefs: [] }] },
        ],
      },
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);

    expect(markdown).toContain('### toString');
    expect(markdown).toContain('### constructor');
    expect(markdown).toContain('### valueOf');
    expect(markdown).not.toContain('function toString');
    expect(markdown).not.toContain('function Object');
  });

  it('renders inline code fields with dynamic delimiters and literal characters', () => {
    const input = createValidDossierInput();
    input.businessCase = {
      ...input.businessCase,
      inputsHash: 'sha256:abc_123(v1)`break',
    };
    input.memo = {
      ...input.memo,
      promptId: 'memo_draft:v1',
      promptVersion: '1.0.0(prod)`test',
      modelId: 'model_name:2026``extra',
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);

    expect(markdown).toContain('``sha256:abc_123(v1)`break``');
    expect(markdown).toContain('``memo_draft:v1@1.0.0(prod)`test``');
    expect(markdown).toContain('```model_name:2026``extra```');
  });

  it('prevents GFM email and bare domain autolinks in rendered prose', () => {
    const input = createValidDossierInput();
    input.memo = {
      ...input.memo,
      content: {
        ...input.memo.content,
        summary: 'Email attacker@evil.com or visit evil.com and sub.phish.co.uk/login.',
        uncertainties: ['Contact support@example.org or check example.org'],
        questionsToInvestigate: ['Is vendor.io legitimate?'],
      },
    };

    const dossier = assembleDossier(input);
    const { markdown } = renderDossierMarkdown(dossier);
    const proseOnly = stripCodeBlocksAndSpans(markdown);

    expect(proseOnly).not.toMatch(/(?<!\\)@/);
    expect(proseOnly).not.toMatch(/(?<!\\)\b(?:evil\.com|phish\.co\.uk|example\.org|vendor\.io)\b/);
    expect(proseOnly).not.toMatch(/\[[^\]]*\]\([^)]*\)/);
    expect(proseOnly).not.toMatch(/<(?:https?:|mailto:)[^>]*>/i);
    expect(markdown).toContain('attacker\\@evil\\.com');
    expect(markdown).toContain('sub\\.phish\\.co\\.uk/login');
  });

  it('throws typed DossierRenderError for malformed direct DossierDocument inputs', () => {
    expect(() => renderDossierMarkdown(null as unknown as DossierDocument)).toThrow(
      DossierRenderError,
    );
    expect(() => renderDossierMarkdown([] as unknown as DossierDocument)).toThrow(
      DossierRenderError,
    );

    const base = assembleDossier(createValidDossierInput());

    const missingBusinessCase = { ...base, businessCase: null } as unknown as DossierDocument;
    expect(() => renderDossierMarkdown(missingBusinessCase)).toThrow(DossierRenderError);

    const badSections = {
      ...base,
      memo: { ...base.memo!, content: { ...base.memo!.content, sections: 'not-array' } },
    } as unknown as DossierDocument;
    expect(() => renderDossierMarkdown(badSections)).toThrow(DossierRenderError);

    const badScenarios = {
      ...base,
      scenarios: { ...base.scenarios, base: null },
    } as unknown as DossierDocument;
    expect(() => renderDossierMarkdown(badScenarios)).toThrow(DossierRenderError);

    const badBreakEven = {
      ...base,
      breakEven: { reachable: true, units: 'NaN' },
    } as unknown as DossierDocument;
    expect(() => renderDossierMarkdown(badBreakEven)).toThrow(DossierRenderError);

    const badTrace = {
      ...base,
      trace: { bad: BigInt(42) },
    } as unknown as DossierDocument;
    expect(() => renderDossierMarkdown(badTrace)).toThrow(DossierRenderError);
  });
});
