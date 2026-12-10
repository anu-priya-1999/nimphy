import { describe, expect, it } from 'vitest';
import {
  DOCUMENTS_MODULE_NAME,
  DOCUMENTS_MODULE_VERSION,
  DOSSIER_SCHEMA_VERSION,
  MARKDOWN_RENDERER_VERSION,
  assembleAndRenderDossierMarkdown,
  assembleDossier,
  computeDossierContentHash,
  escapeMarkdownInline,
  escapeMarkdownParagraphs,
  renderDossierMarkdown,
  renderSafeInlineCode,
} from './index';

describe('@nimphy/documents public entrypoint', () => {
  it('exports module metadata, versions, and pure functions', () => {
    expect(DOCUMENTS_MODULE_NAME).toBe('documents');
    expect(DOCUMENTS_MODULE_VERSION).toBe('0.1.0');
    expect(DOSSIER_SCHEMA_VERSION).toBe('1.0.0');
    expect(MARKDOWN_RENDERER_VERSION).toBe('1.0.0');
    expect(typeof assembleDossier).toBe('function');
    expect(typeof renderDossierMarkdown).toBe('function');
    expect(typeof computeDossierContentHash).toBe('function');
    expect(typeof assembleAndRenderDossierMarkdown).toBe('function');
    expect(typeof escapeMarkdownInline).toBe('function');
    expect(typeof escapeMarkdownParagraphs).toBe('function');
    expect(typeof renderSafeInlineCode).toBe('function');
  });
});
