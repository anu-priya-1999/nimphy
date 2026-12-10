import { DomainError, hashCanonicalJson } from '@nimphy/domain';
import { assembleDossier } from '../dossier/assemble-dossier';
import type { DossierAssemblyInput, DossierDocument } from '../dossier/types';
import { DossierHashError } from '../errors/document-error';
import { renderDossierMarkdown, type RenderedDossierMarkdown } from '../markdown/render-markdown';

/**
 * Canonical hash envelope for rendered Markdown dossiers.
 *
 * What this hash proves:
 * - Content identity under the defined canonical JSON envelope (`dossierSchemaVersion`,
 *   `rendererVersion`, `format`, and canonical `markdown` string).
 * - Bit-for-bit reproducibility across runs for identical inputs and versions.
 *
 * What this hash does NOT prove:
 * - Factual truth of user inputs, estimates, or assumptions.
 * - Authenticity or reachability of external source references.
 */
export interface DossierContentHashEnvelope {
  readonly dossierSchemaVersion: string;
  readonly rendererVersion: string;
  readonly format: 'markdown';
  readonly markdown: string;
}

export interface DossierHashResult {
  readonly contentHash: string;
  readonly envelope: DossierContentHashEnvelope;
}

export interface AssembledRenderedDossier {
  readonly dossier: DossierDocument;
  readonly rendered: RenderedDossierMarkdown;
  readonly contentHash: string;
  readonly envelope: DossierContentHashEnvelope;
}

function assertValidHashEnvelope(envelope: DossierContentHashEnvelope): void {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new DossierHashError('Hash envelope must be a plain object');
  }
  if (
    typeof envelope.dossierSchemaVersion !== 'string' ||
    envelope.dossierSchemaVersion.trim().length === 0
  ) {
    throw new DossierHashError('Hash envelope must include non-empty dossierSchemaVersion');
  }
  if (
    typeof envelope.rendererVersion !== 'string' ||
    envelope.rendererVersion.trim().length === 0
  ) {
    throw new DossierHashError('Hash envelope must include non-empty rendererVersion');
  }
  if (envelope.format !== 'markdown') {
    throw new DossierHashError(`Unsupported hash envelope format: "${String(envelope.format)}"`);
  }
  if (typeof envelope.markdown !== 'string') {
    throw new DossierHashError('Hash envelope markdown must be a string');
  }
}

/**
 * Builds the canonical hash envelope from a rendered Markdown dossier.
 */
export function createDossierHashEnvelope(
  rendered: RenderedDossierMarkdown,
): DossierContentHashEnvelope {
  if (!rendered || typeof rendered !== 'object') {
    throw new DossierHashError('Expected RenderedDossierMarkdown to build hash envelope');
  }
  const envelope: DossierContentHashEnvelope = Object.freeze({
    dossierSchemaVersion: rendered.schemaVersion,
    rendererVersion: rendered.rendererVersion,
    format: 'markdown',
    markdown: rendered.markdown,
  });
  assertValidHashEnvelope(envelope);
  return envelope;
}

/**
 * Computes the deterministic SHA-256 content hash (`sha256:<64-hex>`) of a
 * DossierContentHashEnvelope using `@nimphy/domain`'s canonical JSON hashing.
 */
export function computeDossierContentHash(envelope: DossierContentHashEnvelope): string {
  assertValidHashEnvelope(envelope);
  const normalizedEnvelope: DossierContentHashEnvelope = {
    dossierSchemaVersion: envelope.dossierSchemaVersion,
    rendererVersion: envelope.rendererVersion,
    format: envelope.format,
    markdown: envelope.markdown,
  };
  try {
    return hashCanonicalJson(normalizedEnvelope);
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierHashError(`Failed to hash dossier envelope: ${err.message}`, {
        causeCode: err.code,
      });
    }
    throw err;
  }
}

/**
 * Computes the canonical content hash and envelope for a rendered Markdown dossier.
 */
export function hashRenderedDossierMarkdown(rendered: RenderedDossierMarkdown): DossierHashResult {
  const envelope = createDossierHashEnvelope(rendered);
  const contentHash = computeDossierContentHash(envelope);
  return Object.freeze({
    contentHash,
    envelope,
  });
}

/**
 * Convenience pure pipeline: assemble -> render Markdown -> compute content hash.
 */
export function assembleAndRenderDossierMarkdown(
  input: DossierAssemblyInput,
): AssembledRenderedDossier {
  const dossier = assembleDossier(input);
  const rendered = renderDossierMarkdown(dossier);
  const { contentHash, envelope } = hashRenderedDossierMarkdown(rendered);
  return Object.freeze({
    dossier,
    rendered,
    contentHash,
    envelope,
  });
}
