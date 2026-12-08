# STEP-019 Implementation Record — LLM Port & Deterministic Fake Provider

- **Step:** STEP-019 (LLM Port & Fake Provider)
- **Status:** Implemented & Verified (2026-12-08)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`
- **Architecture References:** `docs/architecture/09-ai-architecture.md`, `docs/architecture/11-security-and-privacy-architecture.md` (TH-07, TH-08, TH-15), `docs/architecture/18-architecture-decision-records.md` (ADR-007)

## Summary of Changes

1. **Typed AI Error Hierarchy (`packages/ai/src/errors/ai-error.ts`):**

   - Defined `AiError` extending `DomainError` (`@nimphy/domain`) with centralized `redactString` scrubbing on error messages.
   - Added `AiProviderUnavailableError` (`AI_UNAVAILABLE`), `AiOutputRejectedError` (`AI_OUTPUT_REJECTED`), `AiBudgetExceededError` (`AI_BUDGET_EXCEEDED`), `AiRequestInvalidError` (`AI_REQUEST_INVALID`), `AiContextInvalidError` (`AI_CONTEXT_INVALID`), `AiPromptInvalidError` (`AI_PROMPT_INVALID`), and `AiNumberTokenError` (`AI_NUMBER_TOKEN_ERROR`).

2. **Vendor-Independent `LlmPort` & Boundary Validation (`packages/ai/src/port/`):**

   - `LlmPort` exposes `generateStructured<T>(request: LlmStructuredRequest<T>): Promise<LlmStructuredResponse<T>>`.
   - `validateLlmRequest` fails closed with `AiRequestInvalidError` on empty prompts/identifiers, non-positive `maxOutputTokens`/`timeoutMs`, invalid `temperature`, invalid `correlationId`, or malformed `JsonSchema`.
   - `validateJsonSchemaValue` and `parseAndValidateStructuredOutput` validate raw JSON strings or parsed objects against `JsonSchema` (`object`, `array`, `string`, `number`, `integer`, `boolean`, `null`, `enum`, `const`, `additionalProperties: false`, bounds) and optional caller `parseOutput`, throwing `AiOutputRejectedError` on any violation.

3. **Request-Scoped `NumberTokenRegistry` (`packages/ai/src/tokens/number-token-registry.ts`):**

   - Maps domain money, integer counts, percentages, and decimals to canonical `{{N:<key>}}` tokens.
   - Reuses `Money.fromJSON`, `Money.toString()`, and `Money.toDecimalString()` from `@nimphy/domain` with zero floating-point math.
   - Enforces key format validation, duplicate-key collision rejection (`AiNumberTokenError`), `freeze()` request-boundary sealing, and strict `substituteTokens()`.

4. **Pure Allowlisted Context Builder (`packages/ai/src/context/`):**

   - `buildModelContext(input)` is pure, deterministic, and strictly allowlisted: it never reads or forwards `userId`, `caseId`, `revisionId`, `runId`, `email`, or secrets.
   - `sanitizeUntrustedText` strips ASCII control characters, neutralizes `{{` / `}}` (preventing token spoofing) and `<` / `>` (preventing delimiter escape from `<UNTRUSTED_EVIDENCE_DATA>`), applies `@nimphy/domain`'s `redactString`, and deterministically truncates evidence summaries (`MAX_EVIDENCE_SUMMARY_LENGTH = 400`, `MAX_EVIDENCE_ITEMS = 20`).

5. **Versioned Prompt Templates (`packages/ai/src/prompts/`):**

   - `PromptRegistry` keys templates by `${id}@${version}` with strict SemVer `X.Y.Z` validation, duplicate rejection, and highest-SemVer resolution when version is omitted.
   - `MEMO_DRAFT_V1_TEMPLATE` (`memo_draft@1.0.0`) encodes `AIR-01` through `AIR-11`, delimited `<CALCULATION_CONTEXT>` and `<UNTRUSTED_EVIDENCE_DATA>` blocks, and `MEMO_DRAFT_V1_SCHEMA`.

6. **Deterministic `FakeLlmAdapter` (`packages/ai/src/fake/fake-llm-adapter.ts`):**
   - Implements `LlmPort` with zero network, zero clock, and zero randomness.
   - Supports `deterministic`, `fixed_response`, `fail_unavailable`, `fail_budget`, `fail_output_rejected`, and `sequence` modes for repeatable unit/integration tests and retry-path testing.
   - Enforces `validateLlmRequest`, `parseAndValidateStructuredOutput`, and `maxOutputTokens` budget checks.

## Explicit Non-Goals Respected

- No real LLM vendor SDK, network calls, or API keys added.
- No AI generation API endpoints, UI, persistence migrations, or memo generation workflows added.
- No changes to authentication, authorization, payments, or STEP-018 calculation/results code.
