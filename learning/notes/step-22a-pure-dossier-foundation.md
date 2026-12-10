# STEP-022A Engineering Notes: Pure Dossier Foundation

- **Module:** `@nimphy/documents` (`packages/documents`, M-06)
- **Versions:**
  - `DOSSIER_SCHEMA_VERSION = '1.0.0'`
  - `MARKDOWN_RENDERER_VERSION = '1.0.0'`
- **Dependencies:** `@nimphy/domain` only.
- **Key Exports:**
  - Assembly: `assembleDossier(input)` -> deeply frozen `DossierDocument`
  - Escaping: `normalizeUntrustedText`, `escapeMarkdownInline`, `escapeMarkdownParagraphs`, `renderSafeInlineCode`, `renderSafeCodeFence`
  - Rendering: `renderDossierMarkdown(dossier)` -> `{ schemaVersion, rendererVersion, markdown }` (with direct `DossierDocument` boundary validation and prototype-safe heading lookup)
  - Hashing: `createDossierHashEnvelope`, `computeDossierContentHash`, `hashRenderedDossierMarkdown`, `assembleAndRenderDossierMarkdown`
  - Errors: `DocumentError`, `DossierAssemblyIncompleteError`, `DossierAssemblyInconsistentError`, `UnsupportedDossierSchemaError`, `DossierRenderError`, `DossierHashError`
- **Security Posture:**
  - All user-controlled text and `sourceRef` values are escaped (including GFM email `@` and bare-domain autolinks); no clickable links are emitted for untrusted URLs.
  - Inline code spans and fenced code blocks dynamically size delimiters beyond any backtick run in the content.
  - Optional `schemaVersion` and `evidenceItems` fail closed on explicit `null` and default only on `undefined`.
  - Zero network, filesystem, environment, clock, or random dependencies.
- **Remaining STEP-022 Blockers:** `OQ-003` (dossier cardinality/lifecycle), `OQ-004` (free-vs-paid boundary), `ADR-013` (dossier storage), `ADR-017` (AI provider/model), `ADR-018`/`OQ-007` (entitlement scope and refund policy, deferred to STEP-024/028/029), and memo/dossier persistence + EP-013 preview.
