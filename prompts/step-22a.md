# STEP-022A — Pure Dossier Assembly, Markdown Rendering & Content Hashing

## Scope Authorization

Authorized subset of STEP-022 inside `@nimphy/documents` (`packages/documents`):

1. Versioned, strongly typed, deeply frozen `DossierDocument` (`schemaVersion: '1.0.0'`).
2. Pure dossier assembly (`assembleDossier`) with cross-entity consistency checks (run/memo match, revision consistency, disclaimer enforcement, server-order sensitivity preservation, zero financial arithmetic).
3. Deterministic Markdown rendering (`renderDossierMarkdown`, `MARKDOWN_RENDERER_VERSION = '1.0.0'`) with reusable untrusted-text escaping (`normalizeUntrustedText`, `escapeMarkdownInline`, `escapeMarkdownParagraphs`, `renderSafeInlineCode`, `renderSafeCodeFence`), prototype-safe memo heading lookup, and structural `DossierDocument` boundary validation (`DossierRenderError`).
4. Canonical content hashing (`createDossierHashEnvelope`, `computeDossierContentHash`, `hashRenderedDossierMarkdown`, `assembleAndRenderDossierMarkdown`) delegating to `@nimphy/domain` (`hashCanonicalJson`).
5. Focused unit, Markdown security, and determinism tests.
6. Documentation of this partial foundation.

## Explicitly Deferred (Not Authorized in STEP-022A)

- Database migrations or `dossiers` / `memos` / `ai_invocations` persistence.
- Real AI provider integration, memo generation APIs/UI, EP-013 preview.
- Dossier cardinality/lifecycle (`OQ-003`), free-vs-paid content filtering (`OQ-004`), and entitlement scope / refund policy (`ADR-018`, `OQ-007`) or payments (STEP-024–029).
- Object storage (`ADR-013`), filesystem access, or PDF rendering (`ADR-012`).
- Resolution of `OQ-003`, `OQ-004`, `OQ-007`, `ADR-013`, `ADR-017`, or `ADR-018`.
