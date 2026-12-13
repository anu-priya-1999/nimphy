# STEP-023 Interview Preparation — PDF Rendering, Object Storage & Cross-System Consistency

## 1. Why PDFKit Behind `PdfPort` Instead of Headless Chromium (HTML-to-PDF)?

- **Model Answer:** Headless Chromium interprets HTML/CSS/JS, creating SSRF, XSS-to-local-file-read, and heavy container memory/cold-start risks. PDFKit behind `PdfPort` renders programmatically with zero HTML/JS evaluation, locally bundled `.ttf` fonts, and no outbound network access, while `PdfPort` keeps `@nimphy/documents` pure and allows swapping renderers later.
- **Follow-up:** _How do you handle Unicode and deterministic output in PDFKit?_ Bundle `dejavu-fonts-ttf@2.37.3` locally, pass controlled `CreationDate`/`ModDate` from immutable run metadata (never `Date.now()`), and test repeat-render byte equality.

## 2. Why Separate `canonicalDocumentHash`, `logicalArtifactHash`, and `pdfBytesHash`?

- **Model Answer:** `canonicalDocumentHash` proves identity of the underlying RFC 8785 `DossierDocument`. `logicalArtifactHash` binds that canonical document to a specific `rendererVersion` and `fontBundleVersion` so renderer/font upgrades allocate a new dossier version. `pdfBytesHash` verifies exact byte integrity of the stored PDF binary in S3/RustFS.

## 3. How Do You Maintain Consistency Between PostgreSQL and S3/RustFS Without Distributed Transactions?

- **Model Answer:** Two-phase transactional outbox (`dossier_upload_intents`) + content-addressed immutable keys:
  1. Persist `uploading` intent with a lease in PostgreSQL.
  2. Upload objects to S3/RustFS (idempotent by content-addressed key) and verify via `HEAD`.
  3. Atomically insert/reuse `dossiers` + `dossier_artifacts` (under `pg_advisory_xact_lock`) and mark intent `completed`.
  4. Background/on-demand orphan reconciliation (`reconcileOrphanedDossierUploads`) cleans up `failed` or lease-expired intents **only** after verifying `isObjectKeyReferenced` is `false` across `dossier_artifacts`, `dossiers.storage_key`, and active intents.
- **Trade-off:** Requires periodic orphan reconciliation, but avoids two-phase commit (2PC) locks across external HTTP storage and prevents dangling DB references.

## 4. How Does Durable Case Purge Work Without Violating Table Immutability?

- **Model Answer:** PostgreSQL `ON DELETE CASCADE` cannot delete S3 objects, and `dossiers`/`dossier_artifacts` are strictly immutable (`UPDATE` rejected by trigger). Therefore, `006` adds separate mutable ledger tables (`case_purge_jobs`, `case_purge_object_tasks`) managed via `SECURITY DEFINER` functions executable only by `nimphy_purge`. `nimphy_prepare_case_purge` snapshots all `object_key`s before any row deletion, `purgePendingBusinessCaseWithArtifacts` deletes each object idempotently and records per-task status, and `nimphy_purge_business_case` refuses to cascade-delete `business_cases` until all external object tasks are `deleted`.
