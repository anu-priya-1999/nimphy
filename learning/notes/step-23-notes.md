# STEP-023 Technical Revision Notes

## Key Contracts & Files

- **Pure Ports & Canonical Serialization:** `packages/documents/src/ports/` (`PdfPort`, `DossierStoragePort`), `packages/documents/src/canonical/canonical-document.ts` (`serializeCanonicalDossierDocument`, `parseAndValidateCanonicalDossierDocument`, `computeLogicalPdfArtifactHash`, `buildCanonicalDocumentObjectKey`, `buildPdfObjectKey`).
- **PDFKit Adapter:** `apps/web/lib/dossiers/pdfkit-adapter.ts` (`pdfkit@0.21.0`, `dejavu-fonts-ttf@2.37.3` in `apps/web/assets/fonts/dejavu-2.37.3/`).
- **S3/RustFS Adapter:** `apps/web/lib/dossiers/s3-storage-adapter.ts` (`@aws-sdk/client-s3@3.1189.0`).
- **Use-Case & Reconciliation:** `apps/web/lib/dossiers/generate-pdf-use-case.ts` (`generateDossierPdfArtifactsUseCase`, `reconcileOrphanedDossierUploads`, `loadAndVerifyCanonicalDossierFromStorage`).
- **Migration 006:** `packages/persistence/migrations/006_dossier_artifacts_and_lifecycle.sql` (`dossier_artifacts`, `dossier_upload_intents`, `case_purge_jobs`, `case_purge_object_tasks`, `nimphy_prepare_case_purge`, `nimphy_record_case_purge_task_result`, `nimphy_record_case_purge_failure`, `nimphy_list_pending_deletion_cases`, updated `nimphy_purge_business_case`).
- **Purge Orchestrator:** `packages/persistence/src/cases/case-purge.ts` (`purgePendingBusinessCaseWithArtifacts`, `runPendingCasePurgeSweep`).

## Pitfalls & Rules

- Never import `pdfkit`, `@aws-sdk/client-s3`, or `node:*` into `@nimphy/documents`.
- Never overload `dossiers.storage_key` for dual artifacts or mutate `dossiers`/`dossier_artifacts` for purge retries.
- Never allow `nimphy_purge` direct `SELECT` on `business_cases` (use `SECURITY DEFINER` functions).
- Never use `http://` for non-local `DOSSIER_STORAGE_ENDPOINT` or commit credentials.

## Verification Commands

```powershell
docker compose --profile storage up -d   # optional local RustFS
pnpm test:storage                        # isolated RustFS integration tests
pnpm test:db                             # isolated PostgreSQL + Migration 006 + purge tests
pnpm test                                # unit & adapter tests
pnpm build                               # Next.js production build with serverExternalPackages
```
