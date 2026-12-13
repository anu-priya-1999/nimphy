import type { DossierDocument } from '../dossier/types';

export const PDF_CONTENT_TYPE = 'application/pdf' as const;

export interface PdfRenderRequest {
  readonly dossier: DossierDocument;
  readonly canonicalDocumentHash: string;
  /**
   * Controlled deterministic ISO-8601 timestamp derived from immutable run/snapshot
   * metadata. Renderers must never fall back to wall-clock `Date.now()`.
   */
  readonly createdAtIso: string;
}

export interface PdfRenderMetadata {
  readonly rendererName: string;
  readonly rendererVersion: string;
  readonly fontBundleVersion: string;
  readonly dossierSchemaVersion: string;
  readonly canonicalDocumentHash: string;
  readonly logicalArtifactHash: string;
  readonly pdfBytesHash: string;
  readonly byteLength: number;
  readonly contentType: typeof PDF_CONTENT_TYPE;
  readonly createdAtIso: string;
  readonly pageCount: number;
}

export interface PdfRenderResult {
  readonly bytes: Uint8Array;
  readonly metadata: PdfRenderMetadata;
}

/**
 * Provider-independent port for deterministic server-side PDF rendering (ADR-012).
 * Implementations (e.g. PDFKit) must live strictly in server-side adapters, never in
 * `@nimphy/documents` or client bundles.
 */
export interface PdfPort {
  readonly rendererVersion: string;
  readonly fontBundleVersion: string;
  renderDossierPdf(request: PdfRenderRequest): Promise<PdfRenderResult>;
}
