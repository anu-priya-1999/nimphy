# STEP-023 Implementation Record — PDF Generation, Immutable Artifacts & S3-Compatible Object Storage

## 1. Pure Ports & Canonical Serialization (`@nimphy/documents`)

`@nimphy/documents` remains pure and depends strictly on `@nimphy/domain`:

- **Ports (`packages/documents/src/ports/`):**
  - `PdfPort` (`renderDossierPdf(request: PdfRenderRequest): Promise<PdfRenderResult>`)
  - `DossierStoragePort` (`putImmutableObject`, `getObject`, `headObject`, `deleteObjectIdempotent`)
- **Canonical Serialization & Hash Separation (`packages/documents/src/canonical/canonical-document.ts`):**
  - `serializeCanonicalDossierDocument(dossier)` produces RFC 8785 canonical JSON UTF-8 bytes and `sha256Hash` (`sha256:<64-hex>`).
  - `parseAndValidateCanonicalDossierDocument(input, expectedSha256Hash?)` verifies the SHA-256 digest before parsing, validates `schemaVersion`, and re-runs `assembleDossier` + canonical round-trip equality.
  - **Three distinct hashes:**
    1. `canonicalDocumentHash`: SHA-256 of canonical `DossierDocument` UTF-8 bytes.
    2. `logicalArtifactHash`: SHA-256 of `{ artifactKind: 'pdf', dossierSchemaVersion, canonicalDocumentHash, rendererVersion, fontBundleVersion }`.
    3. `pdfBytesHash`: SHA-256 of exact rendered PDF bytes.
  - Tenant/case/dossier-version-scoped keys: `dossiers/<userId>/<caseId>/<dossierId>/canonical/<hex>.json` and `dossiers/<userId>/<caseId>/<dossierId>/pdf/<hex>.pdf` (validated via `@nimphy/domain` UUID parsers).

## 2. Server-Side PDFKit Adapter (`apps/web/lib/dossiers/pdfkit-adapter.ts`)

- Pinned `pdfkit@0.21.0` (`MIT`) and `@types/pdfkit@0.17.7` in `apps/web/package.json`, with `serverExternalPackages: ['pdfkit']` in `apps/web/next.config.mjs`.
- Locally bundled `dejavu-fonts-ttf@2.37.3` (`DejaVuSans.ttf`, `DejaVuSans-Bold.ttf`, `DejaVuSansMono.ttf`, `LICENSE`) in `apps/web/assets/fonts/dejavu-2.37.3/` for Unicode coverage (`€`, `£`, `¥`, `₹`, `—`, diacritics) without system-font dependencies.
- Controlled `CreationDate` and `ModDate` derived from `request.createdAtIso`, fixed `Creator`/`Producer` metadata, `compress: false`, repeated headers/footers with `Page X of Y`, and `normalizeUntrustedText` on all untrusted strings.
- Verified in `apps/web/lib/dossiers/pdfkit-adapter.test.ts` (including real PDF text extraction via `unpdf@3.1.0`, `MIT`) to produce byte-identical output across repeated renders with identical inputs and controlled timestamps, paginate large evidence tables, preserve `unitContribution: null` as `Unavailable`, and trigger zero network calls or HTML/JS evaluation.

## 3. S3-Compatible Object Storage (`apps/web/lib/dossiers/s3-storage-adapter.ts`)

- Pinned `@aws-sdk/client-s3@3.1189.0` (`Apache-2.0`).
- `S3DossierStorageAdapter` implements `DossierStoragePort`:
  - `putImmutableObject`: validates local SHA-256 against declared hash, checks `headObject` for idempotent reuse (`alreadyExisted: true`), and fails closed (`STORAGE_INTEGRITY_ERROR`) if an existing key has mismatched length or hash.
  - `getObject`: verifies SHA-256 on retrieval.
  - `headObject`: inspects existence, `ContentLength`, `ContentType`, and SHA-256 metadata.
  - `deleteObjectIdempotent`: idempotent `DeleteObjectCommand`.
- Non-local endpoints require `https:`. Production AWS S3 uses IAM roles (no hardcoded credentials).
- Optional local development via `docker-compose.yml` (`--profile storage`, `rustfs/rustfs:1.0.7`, named volume `nimphy_rustfs_data`, healthcheck, non-default credentials from `.env.local`).
- Tested against real RustFS `1.0.7` via `pnpm test:storage` (`scripts/run-storage-tests.mjs`, `tests/storage/rustfs-storage.storage.test.ts`, which fails closed unless an isolated local HTTP `DOSSIER_STORAGE_ENDPOINT` is configured).

## 4. Migration 006, Upload Recovery & Durable Purge (`packages/persistence`)

- **`public.dossier_artifacts`:** Links to `dossiers(id) ON DELETE CASCADE`, enforces `UNIQUE (dossier_id, artifact_kind)` and `UNIQUE (object_key)`, immutability trigger (`nimphy_enforce_dossier_artifact_immutability`), and `nimphy_app` `SELECT, INSERT` only.
- **`public.dossier_upload_intents`:** Records `case_id`, pre-allocated `target_dossier_id`, derived version-scoped object keys, and `uploading` intent with `lease_expires_at` before S3 writes via `preparePdfUploadIntent`; `generateDossierPdfArtifactsUseCase` reuses existing completed dossier versions or matching `'uploading'`/`'failed'` intents on crash/retry, marks `completed` atomically inside `createOrReusePdfDossierWithArtifactsForUser` (or `failed` if superseded by a concurrent winner), and `reconcileOrphanedDossierUploads` deletes unreferenced objects only when `isObjectKeyReferenced` is `false`.
- **`public.case_purge_jobs` & `public.case_purge_object_tasks`:** Mutable purge ledger separate from immutable `dossiers`/`dossier_artifacts`. `nimphy_prepare_case_purge`, `nimphy_record_case_purge_task_result`, `nimphy_record_case_purge_failure`, `nimphy_list_pending_deletion_cases`, and updated `nimphy_purge_business_case` (all `SECURITY DEFINER`, `EXECUTE` granted only to `nimphy_purge`) ensure external objects are deleted before PostgreSQL cascade deletion.
