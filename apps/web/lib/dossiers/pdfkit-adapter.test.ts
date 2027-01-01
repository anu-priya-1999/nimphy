// @vitest-environment node
import http from 'node:http';
import https from 'node:https';
import { describe, expect, it, vi } from 'vitest';
import { extractText } from 'unpdf';
import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import {
  assembleDossier,
  serializeCanonicalDossierDocument,
  type DossierAssemblyInput,
} from '@nimphy/documents';
import { PDFKIT_RENDERER_VERSION, PDF_FONT_BUNDLE_VERSION, PdfKitAdapter } from './pdfkit-adapter';

function createBaseAssemblyInput(): DossierAssemblyInput {
  return {
    businessCase: {
      caseId: '11111111-1111-4111-8111-111111111111',
      title: 'European Launch — Café & € Pricing',
      revisionId: '22222222-2222-4222-8222-222222222222',
      revisionNo: 2,
      inputsHash: 'sha256:' + 'a'.repeat(64),
    },
    run: {
      runId: '33333333-3333-4333-8333-333333333333',
      revisionId: '22222222-2222-4222-8222-222222222222',
      engineVersion: '1.0.0',
      asOf: '2026-12-12',
      resultsHash: 'sha256:' + 'b'.repeat(64),
      createdAt: '2026-12-12T10:00:00.000Z',
      ruleRef: {
        id: '44444444-4444-4444-8444-444444444444',
        packKey: 'TEST_EBOOK_STANDARD',
        version: '1.0.0',
        contentHash: 'sha256:' + 'c'.repeat(64),
        marketplace: 'US_DIRECT',
        format: 'ebook',
        currency: 'USD',
      },
      scenarios: {
        low: {
          scenarioName: 'low',
          units: 500,
          listPrice: { amountMinor: 999, currency: 'USD', formatted: '$9.99' },
          revenue: { amountMinor: 499500, currency: 'USD', formatted: '$4,995.00' },
          grossRoyalty: { amountMinor: 349650, currency: 'USD', formatted: '$3,496.50' },
          applicableCost: { amountMinor: 200000, currency: 'USD', formatted: '$2,000.00' },
          netContribution: { amountMinor: 149650, currency: 'USD', formatted: '$1,496.50' },
        },
        base: {
          scenarioName: 'base',
          units: 1000,
          listPrice: { amountMinor: 999, currency: 'USD', formatted: '$9.99' },
          revenue: { amountMinor: 999000, currency: 'USD', formatted: '$9,990.00' },
          grossRoyalty: { amountMinor: 699300, currency: 'USD', formatted: '$6,993.00' },
          applicableCost: { amountMinor: 200000, currency: 'USD', formatted: '$2,000.00' },
          netContribution: { amountMinor: 499300, currency: 'USD', formatted: '$4,993.00' },
        },
        high: {
          scenarioName: 'high',
          units: 2000,
          listPrice: { amountMinor: 999, currency: 'USD', formatted: '$9.99' },
          revenue: { amountMinor: 1998000, currency: 'USD', formatted: '$19,980.00' },
          grossRoyalty: { amountMinor: 1398600, currency: 'USD', formatted: '$13,986.00' },
          applicableCost: { amountMinor: 200000, currency: 'USD', formatted: '$2,000.00' },
          netContribution: { amountMinor: 1198600, currency: 'USD', formatted: '$11,986.00' },
        },
        ordering: {
          areInputsMonotonicallyOrdered: true,
          areTotalsMonotonicallyOrdered: true,
          netContributionOrderingSatisfied: true,
          revenueOrderingSatisfied: true,
        },
      },
      breakEven: {
        reachable: true,
        units: 286,
        revenue: { amountMinor: 285714, currency: 'USD', formatted: '$2,857.14' },
        fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '$2,000.00' },
        unitContribution: { amountMinor: 699, currency: 'USD', formatted: '$6.99' },
      },
      sensitivity: {
        rankingMetric: 'total_net_contribution',
        rankedDrivers: [
          {
            rank: 1,
            driver: 'units',
            perturbation: '±20%',
            baselineNetContribution: {
              amountMinor: 499300,
              currency: 'USD',
              formatted: '$4,993.00',
            },
            lowerNetContribution: { amountMinor: 359440, currency: 'USD', formatted: '$3,594.40' },
            upperNetContribution: { amountMinor: 639160, currency: 'USD', formatted: '$6,391.60' },
            deltaLower: { amountMinor: -139860, currency: 'USD', formatted: '-$1,398.60' },
            deltaUpper: { amountMinor: 139860, currency: 'USD', formatted: '$1,398.60' },
            impactScore: { amountMinor: 279720, currency: 'USD', formatted: '$2,797.20' },
          },
        ],
      },
      provenance: [
        { field: 'listPrice', provenance: 'user_input' },
        { field: 'unitProductionCost', provenance: 'estimate' },
      ],
      missingEvidence: ['unitProductionCost'],
      disclaimer: SCENARIO_DISCLAIMER_TEXT,
    },
    memo: null,
    evidenceItems: [
      {
        revisionId: '22222222-2222-4222-8222-222222222222',
        kind: 'market_benchmark',
        fieldPath: 'listPrice',
        provenance: 'official_fact',
        summary: 'Pricing benchmark €9.99 / £7.99 / ¥1,500 / ₹799 — verified.',
        sourceRef: 'publisher-pricing-2026',
        capturedAt: '2026-12-12',
      },
    ],
  };
}

async function assertPaginationInvariants(
  bytes: Uint8Array,
  expectedPageCount?: number,
): Promise<{ totalPages: number; pageFooters: string[] }> {
  const extracted = await extractText(new Uint8Array(bytes), { mergePages: false });
  const pages = extracted.text;

  expect(extracted.totalPages).toBe(pages.length);
  if (expectedPageCount !== undefined) {
    expect(extracted.totalPages).toBe(expectedPageCount);
  }

  const pageFooters: string[] = [];
  for (let idx = 0; idx < pages.length; idx++) {
    const pageText = (pages[idx] ?? '').replace(/\s+/g, ' ').trim();
    expect(pageText.length).toBeGreaterThan(0);

    const expectedFooter = `Page ${idx + 1} of ${pages.length}`;
    const footerMatches = pageText.match(/Page \d+ of \d+/g) ?? [];
    expect(footerMatches).toEqual([expectedFooter]);
    expect(pageText).toContain('Illustrative scenario output |');
    pageFooters.push(expectedFooter);

    // Ensure no page is a blank page containing only header/footer chrome
    const contentOnly = pageText
      .replace(/Nimphy Dossier — .*?Run [0-9a-f]{8} \| \d{4}-\d{2}-\d{2}/g, '')
      .replace(/Illustrative scenario output \| .*? Page \d+ of \d+/g, '')
      .trim();
    expect(contentOnly.length).toBeGreaterThan(0);
  }

  return { totalPages: extracted.totalPages, pageFooters };
}

describe('PdfKitAdapter (ADR-012)', () => {
  it('renders a valid PDF with controlled metadata, renderer/font versions, and deterministic hashes', async () => {
    const adapter = new PdfKitAdapter();
    const dossier = assembleDossier(createBaseAssemblyInput());
    const serialized = serializeCanonicalDossierDocument(dossier);

    const result1 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });
    const result2 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    const header = Buffer.from(result1.bytes.slice(0, 8)).toString('ascii');
    const tail = Buffer.from(result1.bytes.slice(-16)).toString('ascii');
    const fullLatin1 = Buffer.from(result1.bytes).toString('latin1');

    expect(header.startsWith('%PDF-')).toBe(true);
    expect(tail).toContain('%%EOF');
    expect(result1.metadata.rendererVersion).toBe(PDFKIT_RENDERER_VERSION);
    expect(result1.metadata.fontBundleVersion).toBe(PDF_FONT_BUNDLE_VERSION);
    expect(result1.metadata.contentType).toBe('application/pdf');
    expect(result1.metadata.canonicalDocumentHash).toBe(serialized.sha256Hash);
    expect(result1.metadata.logicalArtifactHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result1.metadata.pdfBytesHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(result1.metadata.byteLength).toBe(result1.bytes.byteLength);
    expect(result1.metadata.pageCount).toBeGreaterThanOrEqual(1);
    expect(fullLatin1).toContain(PDFKIT_RENDERER_VERSION);
    expect(fullLatin1).toContain('D:20261212100000Z');

    // Verify repeat-render byte-identical determinism with fixed metadata & timestamps
    expect(result1.metadata.logicalArtifactHash).toBe(result2.metadata.logicalArtifactHash);
    expect(result1.metadata.pdfBytesHash).toBe(result2.metadata.pdfBytesHash);
    expect(result1.bytes).toEqual(result2.bytes);

    // Verify real PDF text extraction (Unicode glyphs, metrics, disclaimer, and pagination)
    const extracted = await extractText(new Uint8Array(result1.bytes), { mergePages: true });
    const normalizedText = extracted.text.replace(/\s+/g, ' ');
    expect(extracted.totalPages).toBe(result1.metadata.pageCount);
    expect(normalizedText).toContain('European Launch — Café & € Pricing');
    expect(normalizedText).toContain('€9.99 / £7.99 / ¥1,500 / ₹799');
    expect(normalizedText).toContain('$9,990.00');
    expect(normalizedText).toContain('$4,993.00');
    expect(normalizedText).toContain(SCENARIO_DISCLAIMER_TEXT);
    expect(normalizedText).toContain('Page 1 of ');

    const pagination = await assertPaginationInvariants(result1.bytes);
    expect(pagination.totalPages).toBe(result1.metadata.pageCount);
  });

  it('renders a single-page PDF with exactly one Page 1 of 1 footer and no extra pages', async () => {
    const adapter = new PdfKitAdapter();
    const base = createBaseAssemblyInput();
    const assembled = assembleDossier({
      ...base,
      run: {
        ...base.run,
        provenance: [],
        missingEvidence: [],
        sensitivity: {
          rankingMetric: 'total_net_contribution',
          rankedDrivers: [],
        },
      },
      evidenceItems: [],
    });
    const dossier = {
      ...assembled,
      presentation: {
        ...assembled.presentation,
        sectionOrder: ['executive_summary', 'required_disclaimers'] as const,
      },
    };
    const serialized = serializeCanonicalDossierDocument(dossier);

    const result1 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });
    const result2 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    expect(result1.metadata.pageCount).toBe(1);
    expect(result1.bytes).toEqual(result2.bytes);
    const pagination = await assertPaginationInvariants(result1.bytes, 1);
    expect(pagination.pageFooters).toEqual(['Page 1 of 1']);
  });

  it('renders a three-page PDF with exact 3-page count and Page 1..3 of 3 footers', async () => {
    const adapter = new PdfKitAdapter();
    const base = createBaseAssemblyInput();
    const evidenceItems = Array.from({ length: 14 }, (_, idx) => ({
      revisionId: '22222222-2222-4222-8222-222222222222',
      kind: 'market_benchmark',
      fieldPath: `fixedCosts[${idx}]`,
      provenance: 'estimate' as const,
      summary: `Evidence item #${idx + 1}: Editorial and distribution cost benchmark across European territories.`,
      sourceRef: `doc-ref-${idx + 1}`,
      capturedAt: '2026-12-12',
    }));

    const dossier = assembleDossier({
      ...base,
      evidenceItems,
    });
    const serialized = serializeCanonicalDossierDocument(dossier);

    const result1 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });
    const result2 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    expect(result1.metadata.pageCount).toBe(3);
    expect(result1.bytes).toEqual(result2.bytes);
    const pagination = await assertPaginationInvariants(result1.bytes, 3);
    expect(pagination.pageFooters).toEqual(['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3']);
  });

  it('renders a long 10+ page PDF with long tables, page breaks, and deterministic repeat output', async () => {
    const adapter = new PdfKitAdapter();
    const base = createBaseAssemblyInput();
    const manyEvidenceItems = Array.from({ length: 140 }, (_, idx) => ({
      revisionId: '22222222-2222-4222-8222-222222222222',
      kind: 'market_benchmark',
      fieldPath: `fixedCosts[${idx}]`,
      provenance: 'estimate' as const,
      summary: `Evidence item #${idx + 1}: Long wrapping commentary about editorial, print, and distribution cost assumptions across North American and European territories.`,
      sourceRef: `doc-ref-${idx + 1}`,
      capturedAt: '2026-12-12',
    }));

    const dossier = assembleDossier({
      ...base,
      evidenceItems: manyEvidenceItems,
    });
    const serialized = serializeCanonicalDossierDocument(dossier);

    const result1 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });
    const result2 = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    expect(result1.metadata.pageCount).toBeGreaterThanOrEqual(10);
    expect(result1.bytes).toEqual(result2.bytes);
    expect(result1.metadata.pdfBytesHash).toBe(result2.metadata.pdfBytesHash);

    const pagination = await assertPaginationInvariants(result1.bytes, result1.metadata.pageCount);
    expect(pagination.totalPages).toBeGreaterThanOrEqual(10);
    expect(pagination.pageFooters[0]).toBe(`Page 1 of ${pagination.totalPages}`);
    expect(pagination.pageFooters.at(-1)).toBe(
      `Page ${pagination.totalPages} of ${pagination.totalPages}`,
    );
  }, 60_000);

  it('does not add blank pages when content ends close to the bottom margin', async () => {
    const adapter = new PdfKitAdapter();
    const base = createBaseAssemblyInput();

    // Sweep across item counts near a page boundary so content lands close to bottomLimit
    for (const itemCount of [10, 11, 12, 13, 14]) {
      const dossier = assembleDossier({
        ...base,
        evidenceItems: Array.from({ length: itemCount }, (_, idx) => ({
          revisionId: '22222222-2222-4222-8222-222222222222',
          kind: 'market_benchmark',
          fieldPath: `fixedCosts[${idx}]`,
          provenance: 'estimate' as const,
          summary: `Boundary item #${idx + 1}: Cost assumption note.`,
          sourceRef: `ref-${idx + 1}`,
          capturedAt: '2026-12-12',
        })),
      });
      const serialized = serializeCanonicalDossierDocument(dossier);
      const result = await adapter.renderDossierPdf({
        dossier,
        canonicalDocumentHash: serialized.sha256Hash,
        createdAtIso: '2026-12-12T10:00:00.000Z',
      });

      const pagination = await assertPaginationInvariants(result.bytes, result.metadata.pageCount);
      expect(pagination.totalPages).toBe(result.metadata.pageCount);
    }
  });

  it('paginates large evidence sections cleanly across multiple pages', async () => {
    const adapter = new PdfKitAdapter();
    const input = createBaseAssemblyInput();
    const manyItems = Array.from({ length: 45 }, (_, idx) => ({
      revisionId: '22222222-2222-4222-8222-222222222222',
      kind: 'market_benchmark',
      fieldPath: `fixedCosts[${idx}]`,
      provenance: 'estimate' as const,
      summary: `Evidence item #${idx + 1}: Long wrapping commentary about editorial and distribution cost assumptions across European and North American territories.`,
      sourceRef: `doc-ref-${idx + 1}`,
      capturedAt: '2026-12-12',
    }));

    const dossier = assembleDossier({
      ...input,
      evidenceItems: manyItems,
    });
    const serialized = serializeCanonicalDossierDocument(dossier);
    const result = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    expect(result.metadata.pageCount).toBeGreaterThanOrEqual(2);
    expect(result.bytes.byteLength).toBeGreaterThan(10_000);
  });

  it('handles unreachable break-even with unitContribution: null without fabricating zero', async () => {
    const adapter = new PdfKitAdapter();
    const input = createBaseAssemblyInput();
    const dossier = assembleDossier({
      ...input,
      run: {
        ...input.run,
        breakEven: {
          reachable: false,
          unreachableReason: 'NEGATIVE_CONTRIBUTION',
          fixedCost: { amountMinor: 200000, currency: 'USD', formatted: '$2,000.00' },
          unitContribution: null,
        },
      },
    });
    const serialized = serializeCanonicalDossierDocument(dossier);
    const result = await adapter.renderDossierPdf({
      dossier,
      canonicalDocumentHash: serialized.sha256Hash,
      createdAtIso: '2026-12-12T10:00:00.000Z',
    });

    expect(result.metadata.pageCount).toBeGreaterThanOrEqual(1);
    expect(Buffer.from(result.bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    const extracted = await extractText(new Uint8Array(result.bytes), { mergePages: true });
    expect(extracted.text).toContain('NEGATIVE_CONTRIBUTION');
    expect(extracted.text).toContain('Unavailable');
  });

  it('neutralizes adversarial inputs and triggers zero HTML/JS evaluation or outbound network calls', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const httpSpy = vi.spyOn(http, 'request');
    const httpsSpy = vi.spyOn(https, 'request');

    try {
      const adapter = new PdfKitAdapter();
      const input = createBaseAssemblyInput();
      const adversarialTitle =
        '<script>alert(1)</script>\u202Eevil\u200B\u0007\uD800 javascript:alert(1)';
      const longSummary = `${'A'.repeat(1800)} https://evil.example/ssrf?x=1 <img src=x onerror=alert(1)>`;

      const dossier = assembleDossier({
        ...input,
        businessCase: {
          ...input.businessCase,
          title: adversarialTitle,
        },
        evidenceItems: [
          {
            revisionId: '22222222-2222-4222-8222-222222222222',
            kind: 'adversarial_test',
            fieldPath: 'listPrice',
            provenance: 'user_input',
            summary: longSummary,
            sourceRef: 'javascript:fetch("https://evil.example")',
            capturedAt: '2026-12-12',
          },
        ],
      });

      // Canonical JSON (RFC 8785) strictly rejects lone surrogates
      expect(() => serializeCanonicalDossierDocument(dossier)).toThrow();

      // PdfKitAdapter itself still safely normalizes lone surrogates and adversarial payloads
      const result = await adapter.renderDossierPdf({
        dossier,
        canonicalDocumentHash: 'sha256:' + 'd'.repeat(64),
        createdAtIso: '2026-12-12T10:00:00.000Z',
      });

      const pdfText = Buffer.from(result.bytes).toString('latin1');
      expect(pdfText.startsWith('%PDF-')).toBe(true);
      expect(pdfText).not.toContain('/JavaScript');
      expect(pdfText).not.toContain('/JS ');
      expect(pdfText).not.toContain('/Launch');
      expect(pdfText).not.toContain('/URI');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(httpSpy).not.toHaveBeenCalled();
      expect(httpsSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      httpSpy.mockRestore();
      httpsSpy.mockRestore();
    }
  });
});
