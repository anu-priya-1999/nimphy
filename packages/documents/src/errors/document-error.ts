import { DomainError, redactString } from '@nimphy/domain';

/**
 * Typed error codes for the documents module (M-06, doc 05 §M-06).
 */
export const DOCUMENT_ERROR_CODES = Object.freeze([
  'ASSEMBLY_INCOMPLETE',
  'ASSEMBLY_INCONSISTENT',
  'DOSSIER_SCHEMA_UNSUPPORTED',
  'RENDER_FAILED',
  'DOSSIER_HASH_ERROR',
] as const);

export type DocumentErrorCode = (typeof DOCUMENT_ERROR_CODES)[number];

/**
 * Base error class for all failures originating in @nimphy/documents.
 * Extends DomainError and scrubs sensitive patterns from error messages.
 */
export abstract class DocumentError extends DomainError {
  declare readonly code: DocumentErrorCode;

  constructor(message: string, code: DocumentErrorCode, details?: Record<string, unknown>) {
    super(redactString(message), code, details);
  }
}

/**
 * Thrown when required dossier assembly inputs are missing, empty, or malformed.
 */
export class DossierAssemblyIncompleteError extends DocumentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'ASSEMBLY_INCOMPLETE', details);
  }
}

/**
 * Thrown when dossier assembly inputs violate cross-field consistency invariants
 * (e.g. memo/run mismatch, revision mismatch, currency mismatch, or invalid sensitivity rank).
 */
export class DossierAssemblyInconsistentError extends DocumentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'ASSEMBLY_INCONSISTENT', details);
  }
}

/**
 * Thrown when an unsupported dossier schema version or renderer version is requested.
 */
export class UnsupportedDossierSchemaError extends DocumentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'DOSSIER_SCHEMA_UNSUPPORTED', details);
  }
}

/**
 * Thrown when deterministic dossier Markdown rendering fails.
 */
export class DossierRenderError extends DocumentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'RENDER_FAILED', details);
  }
}

/**
 * Thrown when dossier content hash envelope construction or canonical hashing fails.
 */
export class DossierHashError extends DocumentError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'DOSSIER_HASH_ERROR', details);
  }
}
