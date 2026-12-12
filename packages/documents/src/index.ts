/**
 * @nimphy/documents (M-06)
 *
 * Pure dossier assembly, deterministic Markdown rendering, and canonical content hashing.
 * Depends only on @nimphy/domain (zero I/O, zero network, zero filesystem, zero AI SDKs).
 *
 * STEP-022A foundation: persistence, PDF rendering, object storage, and EP-013 preview
 * are intentionally deferred to the remaining STEP-022 / STEP-023 work.
 */

export const DOCUMENTS_MODULE_NAME = 'documents';
export const DOCUMENTS_MODULE_VERSION = '0.1.0';

// Errors
export {
  DOCUMENT_ERROR_CODES,
  type DocumentErrorCode,
  DocumentError,
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
  UnsupportedDossierSchemaError,
  DossierRenderError,
  DossierHashError,
} from './errors';

// Dossier Contracts & Pure Assembly
export {
  DOSSIER_SCHEMA_VERSION,
  SUPPORTED_DOSSIER_SCHEMA_VERSIONS,
  type DossierSchemaVersion,
  DOSSIER_SECTION_IDS,
  type DossierSectionId,
  DOSSIER_SECTION_TITLES,
  MEMO_SECTION_HEADING_LABELS,
  type DossierMoneyInput,
  type DossierMoneySnapshot,
  type DossierRuleRefInput,
  type DossierRuleRefSnapshot,
  type DossierBusinessCaseInput,
  type DossierBusinessCaseSnapshot,
  type DossierScenarioInput,
  type DossierScenarioSnapshot,
  type DossierScenarioOrdering,
  type DossierScenariosInput,
  type DossierScenariosSnapshot,
  type DossierBreakEvenUnreachableReason,
  type DossierBreakEvenInput,
  type DossierBreakEvenSnapshot,
  type DossierSensitivityDriverInput,
  type DossierSensitivityDriverSnapshot,
  type DossierSensitivityInput,
  type DossierSensitivitySnapshot,
  type DossierProvenanceEntry,
  type DossierEvidenceItemInput,
  type DossierEvidenceItemSnapshot,
  type DossierMemoParagraph,
  type DossierMemoSection,
  type DossierMemoContentSnapshot,
  type DossierMemoSnapshotInput,
  type DossierMemoSnapshot,
  type DossierRunSnapshotInput,
  type DossierAssemblyInput,
  type DossierPresentationMetadata,
  type DossierDocument,
  assembleDossier,
} from './dossier';

// Markdown Escaping & Deterministic Renderer
export {
  normalizeUntrustedText,
  escapeMarkdownInline,
  escapeMarkdownParagraphs,
  renderSafeInlineCode,
  renderSafeCodeFence,
  MARKDOWN_RENDERER_VERSION,
  type RenderedDossierMarkdown,
  renderDossierMarkdown,
} from './markdown';

// Content Hashing & Pipeline
export {
  type DossierContentHashEnvelope,
  type DossierHashResult,
  type AssembledRenderedDossier,
  createDossierHashEnvelope,
  computeDossierContentHash,
  hashRenderedDossierMarkdown,
  assembleAndRenderDossierMarkdown,
} from './hash';

// Pure Free-Preview Projection (OQ-004)
export {
  DOSSIER_PREVIEW_SCHEMA_VERSION,
  DOSSIER_PREVIEW_NOTICE_TEXT,
  type DossierPreviewSchemaVersion,
  type DossierLockedSectionId,
  type DossierLockedSectionSummary,
  type DossierPreviewIdentity,
  type DossierPreviewExecutiveSummary,
  type DossierPreviewHeadlineMetrics,
  type DossierPreviewBreakEven,
  type DossierPreviewMissingEvidenceWarnings,
  type DossierPreviewDisclaimers,
  type DossierFreePreview,
  DOSSIER_LOCKED_SECTIONS,
  projectDossierFreePreview,
} from './preview';
