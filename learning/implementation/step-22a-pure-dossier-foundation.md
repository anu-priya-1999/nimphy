# STEP-022A Implementation Record: Pure Dossier Assembly, Markdown Rendering & Content Hashing

**Status:** Partial STEP-022 Foundation — Implemented & Audit-Remediated (awaiting remaining STEP-022 prerequisites and owner decisions: `OQ-003` dossier cardinality/lifecycle, `OQ-004` free-vs-paid boundary, `ADR-013` dossier storage, `ADR-017` AI provider/model, `ADR-018`/`OQ-007` entitlement scope and refund policy, and memo persistence/provider integration).

## 1. Package Structure & Dependency Boundary

Implemented strictly inside `packages/documents` (`@nimphy/documents`, Module M-06):

- `packages/documents/src/errors/`: Typed error hierarchy extending `DomainError` (`DossierAssemblyIncompleteError`, `DossierAssemblyInconsistentError`, `UnsupportedDossierSchemaError`, `DossierRenderError`, `DossierHashError`).
- `packages/documents/src/dossier/`: Versioned contracts (`DOSSIER_SCHEMA_VERSION = '1.0.0'`) and pure `assembleDossier(input)` function.
- `packages/documents/src/markdown/`: Reusable escaping utilities (`normalizeUntrustedText`, `escapeMarkdownInline`, `escapeMarkdownParagraphs`, `renderSafeInlineCode`, `renderSafeCodeFence`) and deterministic `renderDossierMarkdown(dossier)` (`MARKDOWN_RENDERER_VERSION = '1.0.0'`) with structural boundary validation and prototype-safe heading lookup.
- `packages/documents/src/hash/`: Versioned `DossierContentHashEnvelope`, `createDossierHashEnvelope`, `computeDossierContentHash`, `hashRenderedDossierMarkdown`, and `assembleAndRenderDossierMarkdown`.

**Dependency boundary:** `@nimphy/documents` depends **only** on `@nimphy/domain`. It has zero imports from `@nimphy/web`, `@nimphy/persistence`, `@nimphy/ai`, database drivers, AI SDKs, network, filesystem, clock, or randomness.

## 2. Input Contracts & Assembly Invariants

- **Memo boundary:** `DossierMemoSnapshotInput` defines the minimum structural snapshot compatible with validated `memo_draft@1.0.0` output; callers at the application boundary must supply memo content that has already passed `validateMemoDraftResult` (`validationStatus: 'passed'`, `disclaimerAcknowledged: true`).
- **Authoritative vs. presentation separation:** Authoritative data (`identity`, `businessCase`, `ruleRef`, `memo`, `scenarios`, `breakEven`, `sensitivity`, `provenance`, `evidenceItems`, `missingEvidence`, `estimatesAndAssumptions`, `uncertainties`, `questionsToInvestigate`, `disclaimer`, `trace`) is separated from `presentation` metadata (`sectionOrder`, `sectionTitles`, `memoHeadingLabels`, `illustrativeNotice`).
- **Enforced invariants:**
  - `memo.runId === run.runId` (memo cannot belong to a different run).
  - `businessCase.revisionId === run.revisionId`, optional `memo.revisionId === run.revisionId`, and every `evidenceItems[i].revisionId === run.revisionId` (no cross-revision mixing).
  - Scenario monetary values and server-provided sensitivity driver order are preserved verbatim without recomputation or reordering.
  - `missingEvidence` cannot be omitted; `disclaimer` must include `SCENARIO_DISCLAIMER_TEXT`.
  - Caller-owned input objects are never mutated; returned `DossierDocument` is deeply frozen.
  - Optional `schemaVersion` and `evidenceItems` default only on `undefined` and fail closed on explicit `null`.

## 3. Markdown Escaping & Security Behavior

Every user-controlled field, memo narrative, evidence summary, and source reference is treated as untrusted text:

- Control characters, zero-width/bidi override characters, and lone UTF-16 surrogates are normalized/stripped.
- HTML tags (`<`, `>`), Markdown links/images (`[`, `]`, `(`, `)`, `!`), backticks, headings (`#`), blockquotes (`>`), list markers (`-`, `+`, `1.`), table pipes (`|`), and URL schemes / GFM autolinks (`:`, `@`, `www.`, bare domains) are escaped.
- `escapeMarkdownParagraphs` preserves `\n\n` paragraph boundaries while collapsing single newlines to spaces so untrusted lines cannot inject headings, lists, blockquotes, or reference definitions.
- `renderSafeInlineCode` selects a backtick delimiter strictly longer than any backtick run in the content (with space padding when starting/ending with backticks) and avoids prose escaping inside code spans so characters like `_`, `:`, `(`, and `)` remain literal.
- `renderSafeCodeFence` uses a backtick fence strictly longer than any backtick run in the trace JSON to prevent code-fence breakout.
- `renderDossierMarkdown` validates direct `DossierDocument` inputs at the boundary (`DossierRenderError`) and resolves memo heading labels using `Object.hasOwn` + string type checks to prevent `Object.prototype` lookup (`toString`, `constructor`, `valueOf`).
- User-controlled `sourceRef` values are rendered as escaped plain text, never as clickable links, with zero remote fetches.

## 4. Content Hash Envelope & Determinism

`DossierContentHashEnvelope` accounts for:

- `dossierSchemaVersion` (`'1.0.0'`)
- `rendererVersion` (`'1.0.0'`)
- `format` (`'markdown'`)
- `markdown` (canonical LF-delimited Markdown string)

`computeDossierContentHash` delegates to `@nimphy/domain`'s `hashCanonicalJson`, producing `sha256:<64-hex>`. The hash proves content identity under the canonical envelope and bit-for-bit reproducibility; it does not establish factual truth or external source authenticity.

## 5. Intentionally Deferred

Database migrations (`dossiers`, `memos`, `ai_invocations`), real AI provider adapters (`ADR-017`), memo APIs/UI, EP-013 preview, dossier cardinality/lifecycle (`OQ-003`), free-vs-paid filtering (`OQ-004`), object storage (`ADR-013`), PDF rendering (`ADR-012`), and entitlement scope / refund policy (`ADR-018`, `OQ-007`) remain deferred to full STEP-022 / STEP-023 / STEP-024+.

_(Future integration note: STEP-013 calculation runs may emit `unitContributionMinor: null` when break-even is unreachable, whereas `DossierBreakEvenInput` requires a `DossierMoneyInput`; this adapter boundary remains a documented future integration concern.)_
