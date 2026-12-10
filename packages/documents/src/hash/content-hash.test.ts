import { hashCanonicalJson } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import { createValidDossierInput } from '../dossier/test-fixtures';
import { DOSSIER_SCHEMA_VERSION } from '../dossier/types';
import { DossierHashError } from '../errors/document-error';
import { MARKDOWN_RENDERER_VERSION } from '../markdown/render-markdown';
import {
  assembleAndRenderDossierMarkdown,
  computeDossierContentHash,
  createDossierHashEnvelope,
  hashRenderedDossierMarkdown,
} from './content-hash';

describe('Dossier content hashing and determinism', () => {
  it('produces byte-identical Markdown and identical hashes across repeated runs', () => {
    const first = assembleAndRenderDossierMarkdown(createValidDossierInput());
    const second = assembleAndRenderDossierMarkdown(createValidDossierInput());

    expect(first.rendered.markdown).toBe(second.rendered.markdown);
    expect(
      Buffer.compare(
        Buffer.from(first.rendered.markdown, 'utf8'),
        Buffer.from(second.rendered.markdown, 'utf8'),
      ),
    ).toBe(0);
    expect(first.contentHash).toBe(second.contentHash);
    expect(first.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('matches @nimphy/domain hashCanonicalJson on the canonical envelope', () => {
    const result = assembleAndRenderDossierMarkdown(createValidDossierInput());
    const expectedEnvelope = {
      dossierSchemaVersion: DOSSIER_SCHEMA_VERSION,
      rendererVersion: MARKDOWN_RENDERER_VERSION,
      format: 'markdown' as const,
      markdown: result.rendered.markdown,
    };

    expect(result.envelope).toEqual(expectedEnvelope);
    expect(result.contentHash).toBe(hashCanonicalJson(expectedEnvelope));
  });

  it('changes content hash when content, rendererVersion, or dossierSchemaVersion changes', () => {
    const base = assembleAndRenderDossierMarkdown(createValidDossierInput());

    const modifiedInput = createValidDossierInput();
    modifiedInput.businessCase = {
      ...modifiedInput.businessCase,
      title: 'Indie Sci-Fi Novel Launch (Paperback US) — Updated',
    };
    const modifiedContent = assembleAndRenderDossierMarkdown(modifiedInput);
    expect(modifiedContent.contentHash).not.toBe(base.contentHash);

    const rendererChangedHash = computeDossierContentHash({
      ...base.envelope,
      rendererVersion: '1.0.1',
    });
    expect(rendererChangedHash).not.toBe(base.contentHash);

    const schemaChangedHash = computeDossierContentHash({
      ...base.envelope,
      dossierSchemaVersion: '1.1.0',
    });
    expect(schemaChangedHash).not.toBe(base.contentHash);
  });

  it('is independent of wall-clock Date, Math.random, and environment variables', () => {
    const originalNow = Date.now;
    const originalRandom = Math.random;
    const originalTz = process.env.TZ;

    try {
      Date.now = () => 1_700_000_000_000;
      Math.random = () => 0.123456;
      process.env.TZ = 'America/New_York';
      const runA = assembleAndRenderDossierMarkdown(createValidDossierInput());

      Date.now = () => 1_900_000_000_000;
      Math.random = () => 0.987654;
      process.env.TZ = 'Asia/Tokyo';
      const runB = assembleAndRenderDossierMarkdown(createValidDossierInput());

      expect(runA.rendered.markdown).toBe(runB.rendered.markdown);
      expect(runA.contentHash).toBe(runB.contentHash);
    } finally {
      Date.now = originalNow;
      Math.random = originalRandom;
      if (originalTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = originalTz;
      }
    }
  });

  it('rejects malformed hash envelopes', () => {
    const base = assembleAndRenderDossierMarkdown(createValidDossierInput());
    expect(() =>
      computeDossierContentHash({
        ...base.envelope,
        rendererVersion: '',
      }),
    ).toThrow(DossierHashError);

    expect(() =>
      // @ts-expect-error testing invalid format rejection
      createDossierHashEnvelope({ ...base.rendered, schemaVersion: '' }),
    ).toThrow(DossierHashError);

    expect(() => hashRenderedDossierMarkdown({ ...base.rendered, markdown: '\uD800' })).toThrow(
      DossierHashError,
    );
  });
});
