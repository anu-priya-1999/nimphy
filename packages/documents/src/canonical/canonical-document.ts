import {
  DomainError,
  canonicalJson,
  hashCanonicalJson,
  parseCaseId,
  parseDossierId,
  parseUserId,
  sha256Hex,
  type CaseId,
  type DossierId,
  type UserId,
} from '@nimphy/domain';
import { assembleDossier } from '../dossier/assemble-dossier';
import {
  SUPPORTED_DOSSIER_SCHEMA_VERSIONS,
  type DossierAssemblyInput,
  type DossierBreakEvenInput,
  type DossierDocument,
  type DossierEvidenceItemInput,
  type DossierMemoSnapshotInput,
  type DossierMoneyInput,
  type DossierMoneySnapshot,
  type DossierSchemaVersion,
} from '../dossier/types';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
  DossierHashError,
  UnsupportedDossierSchemaError,
} from '../errors/document-error';

export const CANONICAL_DOCUMENT_CONTENT_TYPE = 'application/json; charset=utf-8' as const;

const SHA256_PREFIXED_REGEX = /^sha256:[0-9a-f]{64}$/;

export interface SerializedCanonicalDossier {
  readonly dossier: DossierDocument;
  readonly canonicalJson: string;
  readonly bytes: Uint8Array;
  readonly byteLength: number;
  readonly sha256Hash: string;
  readonly schemaVersion: DossierSchemaVersion;
  readonly contentType: typeof CANONICAL_DOCUMENT_CONTENT_TYPE;
}

export interface LogicalPdfArtifactHashInput {
  readonly dossierSchemaVersion: string;
  readonly canonicalDocumentHash: string;
  readonly rendererVersion: string;
  readonly fontBundleVersion: string;
}

function isUint8ArrayCrossRealm(value: unknown): value is Uint8Array {
  return (
    ArrayBuffer.isView(value) &&
    'BYTES_PER_ELEMENT' in value &&
    (value as { BYTES_PER_ELEMENT: unknown }).BYTES_PER_ELEMENT === 1 &&
    !(value instanceof Int8Array) &&
    !(value instanceof Uint8ClampedArray)
  );
}

/**
 * Computes a lowercase `sha256:<64-hex>` digest from raw bytes using pure `@nimphy/domain` SHA-256.
 */
export function computeSha256Prefixed(bytes: Uint8Array): string {
  if (!isUint8ArrayCrossRealm(bytes)) {
    throw new DossierHashError('Expected Uint8Array when computing SHA-256 hash');
  }
  return `sha256:${sha256Hex(bytes)}`;
}

/**
 * Validates that a string is formatted as `sha256:<64-lowercase-hex>` and returns its hex digest.
 */
export function extractSha256Hex(prefixedHash: string): string {
  if (typeof prefixedHash !== 'string' || !SHA256_PREFIXED_REGEX.test(prefixedHash)) {
    throw new DossierHashError(
      `Invalid SHA-256 hash format "${String(prefixedHash)}"; expected "sha256:<64-hex>"`,
    );
  }
  return prefixedHash.slice('sha256:'.length);
}

/**
 * Computes the renderer- and font-version-aware logical PDF artifact hash.
 * Distinct from both `canonicalDocumentHash` and the exact `pdfBytesHash`.
 */
export function computeLogicalPdfArtifactHash(input: LogicalPdfArtifactHashInput): string {
  if (
    typeof input.dossierSchemaVersion !== 'string' ||
    input.dossierSchemaVersion.trim().length === 0
  ) {
    throw new DossierHashError('Logical PDF hash requires non-empty dossierSchemaVersion');
  }
  extractSha256Hex(input.canonicalDocumentHash);
  if (typeof input.rendererVersion !== 'string' || input.rendererVersion.trim().length === 0) {
    throw new DossierHashError('Logical PDF hash requires non-empty rendererVersion');
  }
  if (typeof input.fontBundleVersion !== 'string' || input.fontBundleVersion.trim().length === 0) {
    throw new DossierHashError('Logical PDF hash requires non-empty fontBundleVersion');
  }

  try {
    return hashCanonicalJson({
      artifactKind: 'pdf',
      dossierSchemaVersion: input.dossierSchemaVersion,
      canonicalDocumentHash: input.canonicalDocumentHash,
      rendererVersion: input.rendererVersion,
      fontBundleVersion: input.fontBundleVersion,
    });
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierHashError(`Failed to compute logical PDF hash: ${err.message}`, {
        causeCode: err.code,
      });
    }
    throw err;
  }
}

export interface DossierArtifactObjectKeyInput {
  readonly userId: UserId | string;
  readonly caseId: CaseId | string;
  readonly dossierId: DossierId | string;
}

export interface CanonicalDocumentObjectKeyInput extends DossierArtifactObjectKeyInput {
  readonly canonicalDocumentHash: string;
}

export interface PdfObjectKeyInput extends DossierArtifactObjectKeyInput {
  readonly pdfBytesHash: string;
}

/**
 * Deterministic tenant/case/dossier-version-scoped object key for canonical DossierDocument JSON artifacts.
 */
export function buildCanonicalDocumentObjectKey(input: CanonicalDocumentObjectKeyInput): string {
  const userId = parseUserId(input.userId);
  const caseId = parseCaseId(input.caseId);
  const dossierId = parseDossierId(input.dossierId);
  const hex = extractSha256Hex(input.canonicalDocumentHash);
  return `dossiers/${userId}/${caseId}/${dossierId}/canonical/${hex}.json`;
}

/**
 * Deterministic tenant/case/dossier-version-scoped object key for rendered PDF artifacts.
 */
export function buildPdfObjectKey(input: PdfObjectKeyInput): string {
  const userId = parseUserId(input.userId);
  const caseId = parseCaseId(input.caseId);
  const dossierId = parseDossierId(input.dossierId);
  const hex = extractSha256Hex(input.pdfBytesHash);
  return `dossiers/${userId}/${caseId}/${dossierId}/pdf/${hex}.pdf`;
}

function toMoneyInput(m: DossierMoneySnapshot): DossierMoneyInput {
  return {
    amountMinor: m.amountMinor,
    currency: m.currency,
    formatted: m.formatted,
  };
}

function toAssemblyInputFromDocument(doc: DossierDocument): DossierAssemblyInput {
  const breakEven: DossierBreakEvenInput = doc.breakEven.reachable
    ? {
        reachable: true,
        units: doc.breakEven.units,
        revenue: toMoneyInput(doc.breakEven.revenue),
        fixedCost: toMoneyInput(doc.breakEven.fixedCost),
        unitContribution:
          doc.breakEven.unitContribution === null
            ? null
            : toMoneyInput(doc.breakEven.unitContribution),
      }
    : {
        reachable: false,
        unreachableReason: doc.breakEven.unreachableReason,
        fixedCost: toMoneyInput(doc.breakEven.fixedCost),
        unitContribution:
          doc.breakEven.unitContribution === null
            ? null
            : toMoneyInput(doc.breakEven.unitContribution),
      };

  const memo: DossierMemoSnapshotInput | null =
    doc.memo === null
      ? null
      : {
          memoId: doc.memo.memoId,
          runId: doc.memo.runId,
          revisionId: doc.identity.revisionId,
          promptId: doc.memo.promptId,
          promptVersion: doc.memo.promptVersion,
          modelId: doc.memo.modelId,
          validationStatus: doc.memo.validationStatus,
          content: doc.memo.content,
        };

  const evidenceItems: readonly DossierEvidenceItemInput[] = doc.evidenceItems.map((item) => ({
    revisionId: doc.identity.revisionId,
    kind: item.kind,
    fieldPath: item.fieldPath,
    provenance: item.provenance,
    summary: item.summary,
    sourceRef: item.sourceRef,
    capturedAt: item.capturedAt,
  }));

  return {
    schemaVersion: doc.schemaVersion,
    businessCase: {
      caseId: doc.businessCase.caseId,
      title: doc.businessCase.title,
      revisionId: doc.businessCase.revisionId,
      ...(doc.businessCase.revisionNo !== undefined
        ? { revisionNo: doc.businessCase.revisionNo }
        : {}),
      ...(doc.businessCase.inputsHash !== undefined
        ? { inputsHash: doc.businessCase.inputsHash }
        : {}),
    },
    run: {
      runId: doc.identity.runId,
      revisionId: doc.identity.revisionId,
      engineVersion: doc.identity.engineVersion,
      asOf: doc.identity.asOf,
      resultsHash: doc.identity.resultsHash,
      ...(doc.identity.runCreatedAt !== undefined ? { createdAt: doc.identity.runCreatedAt } : {}),
      ruleRef: doc.ruleRef,
      scenarios: {
        low: {
          scenarioName: 'low',
          units: doc.scenarios.low.units,
          listPrice: toMoneyInput(doc.scenarios.low.listPrice),
          revenue: toMoneyInput(doc.scenarios.low.revenue),
          grossRoyalty: toMoneyInput(doc.scenarios.low.grossRoyalty),
          applicableCost: toMoneyInput(doc.scenarios.low.applicableCost),
          netContribution: toMoneyInput(doc.scenarios.low.netContribution),
        },
        base: {
          scenarioName: 'base',
          units: doc.scenarios.base.units,
          listPrice: toMoneyInput(doc.scenarios.base.listPrice),
          revenue: toMoneyInput(doc.scenarios.base.revenue),
          grossRoyalty: toMoneyInput(doc.scenarios.base.grossRoyalty),
          applicableCost: toMoneyInput(doc.scenarios.base.applicableCost),
          netContribution: toMoneyInput(doc.scenarios.base.netContribution),
        },
        high: {
          scenarioName: 'high',
          units: doc.scenarios.high.units,
          listPrice: toMoneyInput(doc.scenarios.high.listPrice),
          revenue: toMoneyInput(doc.scenarios.high.revenue),
          grossRoyalty: toMoneyInput(doc.scenarios.high.grossRoyalty),
          applicableCost: toMoneyInput(doc.scenarios.high.applicableCost),
          netContribution: toMoneyInput(doc.scenarios.high.netContribution),
        },
        ordering: doc.scenarios.ordering,
      },
      breakEven,
      sensitivity: {
        rankingMetric: doc.sensitivity.rankingMetric,
        rankedDrivers: doc.sensitivity.rankedDrivers.map((d) => ({
          rank: d.rank,
          driver: d.driver,
          perturbation: d.perturbation,
          baselineNetContribution: toMoneyInput(d.baselineNetContribution),
          lowerNetContribution: toMoneyInput(d.lowerNetContribution),
          upperNetContribution: toMoneyInput(d.upperNetContribution),
          deltaLower: toMoneyInput(d.deltaLower),
          deltaUpper: toMoneyInput(d.deltaUpper),
          impactScore: toMoneyInput(d.impactScore),
        })),
      },
      provenance: doc.provenance,
      missingEvidence: doc.missingEvidence,
      disclaimer: doc.disclaimer,
      ...(doc.trace !== undefined ? { trace: doc.trace } : {}),
    },
    memo,
    evidenceItems,
  };
}

/**
 * Produces validated canonical RFC 8785 JSON bytes and SHA-256 hash for a `DossierDocument`.
 */
export function serializeCanonicalDossierDocument(
  dossier: DossierDocument,
): SerializedCanonicalDossier {
  if (!dossier || typeof dossier !== 'object' || Array.isArray(dossier)) {
    throw new DossierAssemblyIncompleteError('Expected DossierDocument object for serialization');
  }
  if (!SUPPORTED_DOSSIER_SCHEMA_VERSIONS.includes(dossier.schemaVersion)) {
    throw new UnsupportedDossierSchemaError(
      `Unsupported dossier schemaVersion "${String(dossier.schemaVersion)}"`,
    );
  }

  let canonical: string;
  try {
    canonical = canonicalJson(dossier);
  } catch (err) {
    if (err instanceof DomainError) {
      throw new DossierHashError(`Failed to serialize canonical dossier: ${err.message}`, {
        causeCode: err.code,
      });
    }
    throw err;
  }

  const bytes = new TextEncoder().encode(canonical);
  const sha256Hash = computeSha256Prefixed(bytes);

  return Object.freeze({
    dossier,
    canonicalJson: canonical,
    bytes,
    byteLength: bytes.byteLength,
    sha256Hash,
    schemaVersion: dossier.schemaVersion,
    contentType: CANONICAL_DOCUMENT_CONTENT_TYPE,
  });
}

/**
 * Parses, hash-verifies (when `expectedSha256Hash` is provided), and strictly validates
 * a canonical `DossierDocument` serialization before any PDF regeneration or inspection.
 */
export function parseAndValidateCanonicalDossierDocument(
  input: Uint8Array | string,
  expectedSha256Hash?: string,
): DossierDocument {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  if (!isUint8ArrayCrossRealm(bytes) || bytes.byteLength === 0) {
    throw new DossierAssemblyIncompleteError('Canonical dossier payload must be non-empty');
  }

  if (expectedSha256Hash !== undefined) {
    const normalizedExpected = `sha256:${extractSha256Hex(expectedSha256Hash)}`;
    const actualHash = computeSha256Prefixed(bytes);
    if (actualHash !== normalizedExpected) {
      throw new DossierHashError(
        `Canonical dossier SHA-256 mismatch: expected ${normalizedExpected}, got ${actualHash}`,
        { expectedSha256Hash: normalizedExpected, actualHash },
      );
    }
  }

  const text =
    typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new DossierAssemblyIncompleteError('Canonical dossier payload is not valid JSON', {
      reason: err instanceof Error ? err.message : 'parse_error',
    });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new DossierAssemblyIncompleteError('Canonical dossier root must be a JSON object');
  }

  const candidate = parsed as DossierDocument;
  if (!SUPPORTED_DOSSIER_SCHEMA_VERSIONS.includes(candidate.schemaVersion)) {
    throw new UnsupportedDossierSchemaError(
      `Unsupported dossier schemaVersion "${String(candidate.schemaVersion)}"`,
    );
  }

  const reAssembled = assembleDossier(toAssemblyInputFromDocument(candidate));
  if (canonicalJson(reAssembled) !== canonicalJson(candidate)) {
    throw new DossierAssemblyInconsistentError(
      'Canonical dossier payload failed canonical round-trip validation',
    );
  }

  return reAssembled;
}
