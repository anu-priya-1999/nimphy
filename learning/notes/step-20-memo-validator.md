# STEP-020 Engineering Notes — Deterministic Memo Validator

- **Module:** `packages/ai/src/validator/` (`@nimphy/ai`)
- **Entrypoints:** `validateMemoDraft(input)` (throws `AiOutputRejectedError` with `details.issues`) and `validateMemoDraftResult(input)` (returns `MemoValidationResult`).
- **Invariants:**
  - Pure & deterministic: same `(rawOutput, promptId, promptVersion, context, tokenRegistry)` yields identical `ValidatedMemoDraft` or identical ordered `issues`. Canonical schema identity is bound to `promptId@promptVersion` (`memo_draft@1.0.0` → `MEMO_DRAFT_V1_SCHEMA`) with no caller schema override.
  - Non-mutating: caller-owned `rawOutput`, `context`, and `tokenRegistry` are never mutated; returned `ValidatedMemoDraft` is deep-cloned and deep-frozen.
  - Safe errors: `AiError` scrubs messages via `redactString`, and `MemoValidationIssue` never includes raw secrets or raw evidence text.
- **Key Design Choices:**
  - Reuse `parseAndValidateStructuredOutput` and `MEMO_DRAFT_V1_SCHEMA` rather than duplicating JSON Schema validation.
  - Collect all semantic issues across number grounding, prohibited language, coverage, and external-source grounding in a fixed order so STEP-021 retry orchestration receives complete, deterministic feedback.
  - Restrict trusted URLs to exact canonicalized URLs from `official_fact` `evidenceSummaries` (rejecting credentials and preserving fragments/queries) and restrict named source attributions to exact normalized `context.ruleRef.packKey` identity matching (failing closed on free-text summary words or untrusted `user_input` evidence; deterministic source identity checking only, not semantic verification).
