import { describe, expect, it } from 'vitest';
import { assembleDossier } from '../dossier/assemble-dossier';
import { createValidDossierInput } from '../dossier/test-fixtures';
import {
  DossierAssemblyIncompleteError,
  DossierAssemblyInconsistentError,
  DossierHashError,
  UnsupportedDossierSchemaError,
} from '../errors/document-error';
import {
  CANONICAL_DOCUMENT_CONTENT_TYPE,
  buildCanonicalDocumentObjectKey,
  buildPdfObjectKey,
  computeLogicalPdfArtifactHash,
  computeSha256Prefixed,
  parseAndValidateCanonicalDossierDocument,
  serializeCanonicalDossierDocument,
} from './canonical-document';

describe('canonical dossier serialization and hash separation', () => {
  it('serializes a valid DossierDocument deterministically and validates round-trip', () => {
    const dossier = assembleDossier({ ...createValidDossierInput(), memo: null });
    const serialized1 = serializeCanonicalDossierDocument(dossier);
    const serialized2 = serializeCanonicalDossierDocument(dossier);

    expect(serialized1.contentType).toBe(CANONICAL_DOCUMENT_CONTENT_TYPE);
    expect(serialized1.sha256Hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(serialized1.sha256Hash).toBe(serialized2.sha256Hash);
    expect(serialized1.byteLength).toBe(serialized1.bytes.byteLength);
    expect(serialized1.bytes).toEqual(serialized2.bytes);

    const parsed = parseAndValidateCanonicalDossierDocument(
      serialized1.bytes,
      serialized1.sha256Hash,
    );
    expect(parsed).toEqual(dossier);
  });

  it('rejects tampered bytes when expectedSha256Hash mismatches', () => {
    const dossier = assembleDossier({ ...createValidDossierInput(), memo: null });
    const serialized = serializeCanonicalDossierDocument(dossier);
    const tampered = new Uint8Array(serialized.bytes);
    tampered[0] = tampered[0] === 0x7b ? 0x20 : 0x7b;

    expect(() => parseAndValidateCanonicalDossierDocument(tampered, serialized.sha256Hash)).toThrow(
      DossierHashError,
    );
  });

  it('rejects unsupported schema versions, invalid JSON, and extra/tampered fields', () => {
    const dossier = assembleDossier({ ...createValidDossierInput(), memo: null });
    const serialized = serializeCanonicalDossierDocument(dossier);

    expect(() => parseAndValidateCanonicalDossierDocument('{bad-json')).toThrow(
      DossierAssemblyIncompleteError,
    );

    const wrongSchema = JSON.stringify({
      ...JSON.parse(serialized.canonicalJson),
      schemaVersion: '9.9.9',
    });
    expect(() => parseAndValidateCanonicalDossierDocument(wrongSchema)).toThrow(
      UnsupportedDossierSchemaError,
    );

    const extraField = JSON.stringify({
      ...JSON.parse(serialized.canonicalJson),
      unexpectedField: 'tampered',
    });
    expect(() => parseAndValidateCanonicalDossierDocument(extraField)).toThrow(
      DossierAssemblyInconsistentError,
    );
  });

  it('computes distinct logical PDF hashes and content-addressed object keys', () => {
    const dossier = assembleDossier({ ...createValidDossierInput(), memo: null });
    const serialized = serializeCanonicalDossierDocument(dossier);

    const logical1 = computeLogicalPdfArtifactHash({
      dossierSchemaVersion: dossier.schemaVersion,
      canonicalDocumentHash: serialized.sha256Hash,
      rendererVersion: 'pdfkit@0.21.0/adapter@1.0.0',
      fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
    });
    const logical2 = computeLogicalPdfArtifactHash({
      dossierSchemaVersion: dossier.schemaVersion,
      canonicalDocumentHash: serialized.sha256Hash,
      rendererVersion: 'pdfkit@0.21.0/adapter@1.0.1',
      fontBundleVersion: 'dejavu-fonts-ttf@2.37.3',
    });

    expect(logical1).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(logical1).not.toBe(serialized.sha256Hash);
    expect(logical1).not.toBe(logical2);

    const userId = '10000000-0000-4000-8000-000000000001';
    const caseId = dossier.businessCase.caseId;
    const dossierId1 = '60000000-0000-4000-8000-000000000001';
    const dossierId2 = '60000000-0000-4000-8000-000000000002';

    const canonicalKey1 = buildCanonicalDocumentObjectKey({
      userId,
      caseId,
      dossierId: dossierId1,
      canonicalDocumentHash: serialized.sha256Hash,
    });
    const canonicalKey1Repeat = buildCanonicalDocumentObjectKey({
      userId: userId.toUpperCase(),
      caseId: caseId.toUpperCase(),
      dossierId: dossierId1.toUpperCase(),
      canonicalDocumentHash: serialized.sha256Hash,
    });
    const canonicalKey2 = buildCanonicalDocumentObjectKey({
      userId,
      caseId,
      dossierId: dossierId2,
      canonicalDocumentHash: serialized.sha256Hash,
    });

    const pdfBytesHash = computeSha256Prefixed(new Uint8Array([0x25, 0x50, 0x44, 0x46]));
    const pdfKey1 = buildPdfObjectKey({
      userId,
      caseId,
      dossierId: dossierId1,
      pdfBytesHash,
    });
    const pdfKey2 = buildPdfObjectKey({
      userId,
      caseId,
      dossierId: dossierId2,
      pdfBytesHash,
    });

    const canonHex = serialized.sha256Hash.slice('sha256:'.length);
    const pdfHex = pdfBytesHash.slice('sha256:'.length);

    expect(canonicalKey1).toBe(
      `dossiers/${userId}/${caseId}/${dossierId1}/canonical/${canonHex}.json`,
    );
    expect(canonicalKey1Repeat).toBe(canonicalKey1);
    expect(canonicalKey2).toBe(
      `dossiers/${userId}/${caseId}/${dossierId2}/canonical/${canonHex}.json`,
    );
    expect(canonicalKey1).not.toBe(canonicalKey2);

    expect(pdfKey1).toBe(`dossiers/${userId}/${caseId}/${dossierId1}/pdf/${pdfHex}.pdf`);
    expect(pdfKey2).toBe(`dossiers/${userId}/${caseId}/${dossierId2}/pdf/${pdfHex}.pdf`);
    expect(pdfKey1).not.toBe(pdfKey2);

    // Keys must contain only opaque UUIDs and SHA-256 hashes, never titles, emails, or evidence text
    for (const key of [canonicalKey1, pdfKey1]) {
      expect(key).not.toContain(dossier.businessCase.title);
      expect(key).not.toContain('@');
      expect(key).not.toContain('evidence');
      expect(key).toMatch(
        /^dossiers\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/(canonical|pdf)\/[0-9a-f]{64}\.(json|pdf)$/,
      );
    }

    // Rejects non-UUID / sensitive strings in key builder inputs
    expect(() =>
      buildCanonicalDocumentObjectKey({
        userId: 'author@example.com',
        caseId,
        dossierId: dossierId1,
        canonicalDocumentHash: serialized.sha256Hash,
      }),
    ).toThrow();
    expect(() =>
      buildPdfObjectKey({
        userId,
        caseId: '../Secret Case Title',
        dossierId: dossierId1,
        pdfBytesHash,
      }),
    ).toThrow();
  });
});
