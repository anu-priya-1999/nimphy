# STEP-022A Interview Preparation: Pure Dossier Assembly, Markdown Rendering & Content Hashing

1. **Why separate `DossierDocument` (authoritative data + `presentation` metadata) from Markdown rendering?**

   - Keeping assembly pure and structured allows future renderers (e.g., PDF in STEP-023 or preview filtering in EP-013) to consume the same validated, cross-checked, deeply frozen dossier structure without duplicating consistency checks or business rules.

2. **How does STEP-022A preserve the M-06 boundary without importing `@nimphy/ai` or `@nimphy/persistence`?**

   - `@nimphy/documents` depends only on `@nimphy/domain`. It defines a minimal structural `DossierMemoSnapshotInput` compatible with `memo_draft@1.0.0` so the application layer (`M-04`/`apps/web`) passes validated memo snapshots across the boundary without creating a compile-time dependency between `documents` and `ai`.

3. **How do you prevent Markdown/HTML injection while preserving readable multi-paragraph text?**

   - `escapeMarkdownParagraphs` normalizes line endings and strips control/bidi characters, splits on `\n{2,}` to preserve paragraph breaks, collapses single `\n` to spaces (eliminating line-start injection vectors like `#`, `>`, `-`, `1.`, `[ref]:`), and escapes HTML (`<`, `>`), Markdown metacharacters, and autolink triggers (`:`, `www.`).

4. **Why include both `dossierSchemaVersion` and `rendererVersion` in `DossierContentHashEnvelope`?**

   - Identical domain inputs rendered by two different renderer versions (e.g., `1.0.0` vs `1.0.1`) or schema versions must have distinct artifact identities even if formatting changes are subtle, and `hashCanonicalJson` from `@nimphy/domain` guarantees canonical RFC 8785 serialization before SHA-256 hashing.

5. **What does the dossier `contentHash` prove — and what does it not prove?**

   - It proves byte-for-byte content identity of the rendered Markdown under `(dossierSchemaVersion, rendererVersion, format)`. It does **not** verify factual accuracy of user inputs, estimates, or external source references.

6. **Why does `renderSafeInlineCode` avoid `escapeMarkdownInline` and why must memo heading lookup use `Object.hasOwn`?**
   - Inside CommonMark inline code spans, backslashes are literal, so prose escaping corrupts identifiers (`_` becomes `\_`) while failing to stop backtick breakout; `renderSafeInlineCode` dynamically chooses a delimiter longer than any internal backtick run. Similarly, indexing a plain object with an untrusted `section.heading` such as `toString`, `constructor`, or `valueOf` resolves `Object.prototype` functions unless guarded with `Object.hasOwn` and a string type check.
