# STEP-020 Implementation Record — Deterministic Memo Validator

- **Step:** STEP-020 (Memo Validator)
- **Status:** Implemented & Audit-Remediated (F-01 through F-07) (2026-12-09)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`
- **Architecture References:** `docs/architecture/09-ai-architecture.md`, `docs/architecture/12-testing-and-ai-evaluation.md`, `docs/architecture/11-security-and-privacy-architecture.md`

## Summary of Changes

1. **Validator Contracts (`packages/ai/src/validator/types.ts`):**
   - Defined `MEMO_VALIDATION_ISSUE_CODES`, `MemoValidationIssue`, `MemoValidatorInput`, `ValidatedMemoDraft`, and `MemoValidationResult`.
2. **Number Grounding & Token Resolution (`packages/ai/src/validator/number-grounding.ts`):**
   - Implemented `validateMemoNumberGrounding` scanning all user-visible text fields after NFKC normalization.
   - Enforced `{{N:...}}` syntax and `NumberTokenRegistry` membership, bidirectional `numberRefs` consistency, narrow `"3 scenarios"` editorial whitelisting, `missingEvidence` identifier masking in `missingEvidenceNotes`, and rejection of ungrounded integers, decimals, grouped thousands, percentages, currencies, dates, ranges, and Unicode digits.
3. **Prohibited-Language Scanner (`packages/ai/src/validator/prohibited-language.ts`):**
   - Implemented `PROHIBITED_LANGUAGE_RULES`, `normalizeForPolicyScan` (NFKC + zero-width/soft-hyphen stripping), and `validateProhibitedLanguage` with clause-local negation/caveat detection.
4. **Coverage & External-Source Grounding (`packages/ai/src/validator/coverage-and-sources.ts`):**
   - Implemented `validateCoverageAndSources` enforcing `disclaimerAcknowledged === true`, non-empty `uncertainties` for `estimate`/`assumption` provenance, exact identifier-boundary `missingEvidence` coverage (rejecting incomplete or fabricated notes), and `official_fact`-only external URL/source grounding.
5. **Public Entrypoint (`packages/ai/src/validator/memo-validator.ts`, `packages/ai/src/index.ts`):**
   - Exported `validateMemoDraft` (throws `AiOutputRejectedError` with frozen `details.issues`), `validateMemoDraftResult`, and policy constants.
6. **Audit Remediation (F-01 through F-07, 2026-12-09):**
   - **F-01:** Removed public `schema` override from `MemoValidatorInput`; bound `memo_draft@1.0.0` strictly to `MEMO_DRAFT_V1_SCHEMA` in `CANONICAL_MEMO_SCHEMAS`.
   - **F-02:** Removed ungrounded hexadecimal digest from `FakeLlmAdapter` (`buildDeterministicMemoDraft`) summary text so fake adapter outputs pass `validateMemoDraftResult` deterministically.
   - **F-03:** Replaced unsafe bidirectional substring matching in `isSourceGrounded` with exact normalized source identity matching against `context.ruleRef.packKey` only (never trusting short marketplace codes, generic kinds, or free-text `official_fact` summary words).
   - **F-04:** Applied `normalizeForPolicyScan` (NFKC, zero-width/soft-hyphen stripping) before URL and named-source scanning in `coverage-and-sources.ts`.
   - **F-05:** Hardened `normalizeUrl` to reject credential-bearing URLs (`username`/`password`/`@`), preserve fragments and query strings in exact identity comparisons, and fail closed on malformed or non-HTTP(S) URLs.
   - **F-06:** Permitted ordinary sentence punctuation (`.`, `,`, `;`, `:`, etc.) after `"3 scenarios"` while preserving rejection of numeric, currency, percentage, range, and date-like continuations.
   - **F-07:** Validated `context.ruleRef` (and all nested fields, plus `hasUncertainty`, `provenance`, `missingEvidence`, and `evidenceSummaries` shapes) in `assertValidatorPreconditions` with `AiContextInvalidError`.
7. **Tests & Documentation:**
   - Added F-01–F-07 regression tests and cross-feature integration tests in `packages/ai/src/validator/memo-validator.test.ts` (58 validator tests; 92 total `@nimphy/ai` tests).
   - Updated `docs/architecture/09-ai-architecture.md`, `docs/architecture/12-testing-and-ai-evaluation.md`, `docs/DESIGN.md`, `prompts/step-20.md`, and STEP-020 learning docs.

## Explicit Non-Goals Respected

- No real LLM vendor SDK, network calls, provider retry orchestration, API routes, persistence, budgets, or UI added.
- No STEP-021 evaluation harness or ≥30-case provider dataset added.
- No changes to STEP-018 results UI or STEP-019 contracts.
