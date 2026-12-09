# STEP-020 — Deterministic Memo Validator

- **Step:** STEP-020 (Memo Validator)
- **Status:** Implemented — Awaiting Formal Owner Review (2026-12-08)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`
- **Architecture References:** `docs/architecture/09-ai-architecture.md` (§2, §7), `docs/architecture/12-testing-and-ai-evaluation.md` (§9), `docs/architecture/11-security-and-privacy-architecture.md` (TH-07, TH-08, TH-15), `docs/architecture/18-architecture-decision-records.md` (ADR-007)

---

## 1. Objective

Implement a deterministic, pure, fail-closed validator in `@nimphy/ai` (`packages/ai/src/validator/`) for AI-generated Business Case Memo drafts (`memo_draft@1.0.0`). The validator acts as the trust boundary between untrusted structured model output and any future accepted memo.

---

## 2. Architecture & Package Boundaries

- Implemented inside `packages/ai/src/validator/` (`@nimphy/ai`), depending solely on `@nimphy/domain` and internal `@nimphy/ai` modules (`port`, `prompts`, `tokens`, `context`, `errors`).
- Zero network I/O, filesystem I/O, database access, LLM vendor SDKs, clock calls (`Date.now()`), or randomness (`Math.random()`).
- Reuses `parseAndValidateStructuredOutput`, `MEMO_DRAFT_V1_SCHEMA`, `NumberTokenRegistry`, `SanitizedModelContext`, and `AiOutputRejectedError` without duplicating schema validators, registries, or error hierarchies.
- Does not mutate caller-owned `rawOutput`, `context`, or `tokenRegistry`, and returns a deeply frozen `ValidatedMemoDraft`.

---

## 3. Public Validator Contracts

- `validateMemoDraft(input: MemoValidatorInput): ValidatedMemoDraft`
  - Accepts `{ rawOutput, promptId?, promptVersion?, context, tokenRegistry }` (canonical schema identity is bound to `promptId@promptVersion` — `memo_draft@1.0.0` uses `MEMO_DRAFT_V1_SCHEMA` with no caller schema override).
  - Validates preconditions (`AiPromptInvalidError` on unsupported prompt identity; `AiContextInvalidError` on malformed context, `context.ruleRef`, or registry).
  - Throws `AiOutputRejectedError` with deterministic, safe `details.issues` (`MemoValidationIssue[]`) on any schema or semantic violation.
- `validateMemoDraftResult(input: MemoValidatorInput): MemoValidationResult`
  - Non-throwing discriminated union (`{ ok: true, value } | { ok: false, issues, error }`).
- Deterministic issue codes (`MEMO_VALIDATION_ISSUE_CODES`):
  - `MEMO_SCHEMA_INVALID`, `EMPTY_TEXT_FIELD`
  - `MALFORMED_NUMBER_TOKEN`, `UNGROUNDED_NUMBER_TOKEN`, `UNGROUNDED_NUMERIC_LITERAL`
  - `UNKNOWN_NUMBER_REF`, `UNREFERENCED_INLINE_TOKEN`, `UNUSED_NUMBER_REF`
  - `PROHIBITED_LANGUAGE`
  - `MISSING_UNCERTAINTY_COVERAGE`, `MISSING_EVIDENCE_INCOMPLETE`, `FABRICATED_MISSING_EVIDENCE`
  - `DISCLAIMER_NOT_ACKNOWLEDGED`
  - `UNSUPPORTED_EXTERNAL_URL`, `UNSUPPORTED_EXTERNAL_SOURCE`

---

## 4. Validation Rules Enforced

1. **Schema & Bounds (`MEMO_DRAFT_V1_SCHEMA`):**
   - Validates JSON string or object via `parseAndValidateStructuredOutput`, enforcing required keys, `MEMO_DRAFT_HEADINGS` enum, `additionalProperties: false`, length bounds, `disclaimerAcknowledged: true`, and non-whitespace strings.
2. **Number Grounding & Token Resolution (AIR-01, AIR-04, AIR-05):**
   - Inspects every user-visible text field (`summary`, section `heading` and `paragraphs[].text`, `uncertainties`, `missingEvidenceNotes`, `questionsToInvestigate`).
   - Rejects malformed `{{...}}` / dangling brace tokens (`MALFORMED_NUMBER_TOKEN`) and unknown `{{N:...}}` tokens (`UNGROUNDED_NUMBER_TOKEN`).
   - Enforces `numberRefs` format, registry resolution (`UNKNOWN_NUMBER_REF`), and bidirectional consistency with inline tokens (`UNREFERENCED_INLINE_TOKEN`, `UNUSED_NUMBER_REF`).
   - NFKC-normalizes text and rejects ungrounded integers, decimals, leading decimals, signed/negative numbers, grouped thousands, percentages, currency symbols/codes, dates, ranges, and Unicode digits (`UNGROUNDED_NUMERIC_LITERAL`).
   - Allows only exact `context.missingEvidence` identifiers inside `missingEvidenceNotes` (e.g., `fixedCosts[0]`) and the narrow editorial whitelist (`"3 scenarios"` without monetary, percentage, decimal, date, or unit context).
3. **Prohibited Language (AIR-08):**
   - Applies normalized (`NFKC`, zero-width/soft-hyphen stripped) deterministic rules (`PROHIBITED_LANGUAGE_RULES`) for direct guarantees and outcome promises, with clause-local negation/caveat awareness (`"not guaranteed"`, `"rather than guaranteed"`) and without rejecting harmless modal `"will"` phrasing.
4. **Coverage & Disclaimer (AIR-03, AIR-09, AIR-10):**
   - Requires non-empty `uncertainties` whenever `context.hasUncertainty` or any `estimate`/`assumption` provenance entry is present.
   - Requires `missingEvidenceNotes` to cover every `context.missingEvidence` field identifier and rejects fabricated references.
   - Requires `disclaimerAcknowledged === true`.
5. **External-Source Grounding (AIR-07):**
   - Normalizes text (`NFKC`, zero-width/soft-hyphen stripping) before scanning URLs and named external sources. Rejects credential-bearing URLs, preserves fragments and query strings in exact canonical identity comparison against URLs in `official_fact` `evidenceSummaries`, and enforces exact normalized source identity matching against `context.ruleRef.packKey` (failing closed on free-text `official_fact` summary words or untrusted `user_input`/`estimate`/`assumption` evidence). Performs deterministic source identity checking, not semantic verification.

---

## 5. Explicit Non-Goals (Deferred Work)

- No real LLM provider adapters, network calls, or API keys (STEP-021).
- No provider retry orchestration, memo API routes, persistence migrations, budgets, kill switches, or UI (STEP-021).
- No ≥30-case provider evaluation harness (`eval/ai/`) (STEP-021).
- No dossier rendering or PDF export (STEP-022/023).

---

## 6. Verification Commands & Required Docs

- Commands: `pnpm vitest run packages/ai`, `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm arch:check`, `pnpm format:check`, `git diff --check`.
- Docs: `docs/DESIGN.md`, `docs/architecture/09-ai-architecture.md`, `docs/architecture/12-testing-and-ai-evaluation.md`, `prompts/step-20.md`, `learning/*/step-20-memo-validator.md`.
