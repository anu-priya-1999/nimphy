# STEP-019 — LLM Port & Deterministic Fake Provider

- **Step:** STEP-019 (LLM Port & Fake Provider)
- **Status:** Implemented — Awaiting Formal Owner Review (2026-12-08)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`
- **Architecture References:** `docs/architecture/09-ai-architecture.md`, `docs/architecture/11-security-and-privacy-architecture.md` (TH-07, TH-08, TH-15), `docs/architecture/18-architecture-decision-records.md` (ADR-007)

---

## 1. Objective

Implement the foundational AI boundary in `packages/ai` (`@nimphy/ai`, Module M-05) consisting of a vendor-independent `LlmPort`, typed `AiError` hierarchy, request-scoped `NumberTokenRegistry`, pure allowlisted `buildModelContext` context builder with untrusted-text sanitization, versioned `PromptRegistry` (`memo_draft@1.0.0`), and a deterministic `FakeLlmAdapter`—with zero network I/O, zero vendor SDKs, and zero clock or randomness dependencies.

---

## 2. Architecture Requirements

1. **Strict Dependency Boundary:**
   - `@nimphy/ai` imports **only** `@nimphy/domain` (`packages/ai/package.json`).
   - Zero imports from `@nimphy/calc-engine`, `@nimphy/rules`, `@nimphy/persistence`, `@nimphy/web`, React, database drivers, HTTP clients, or LLM vendor SDKs.
2. **Determinism & Purity (P-01, P-09):**
   - Zero `Date.now()`, `Math.random()`, `fetch`, filesystem I/O, or module-level mutable state.
   - All numeric formatting and money conversions reuse `@nimphy/domain` (`Money.fromJSON`, `Money.toString()`, `Money.toDecimalString()`) with zero floating-point arithmetic.
3. **Reversibility (P-10, ADR-007):**
   - All LLM interactions sit behind `LlmPort` using a vendor-independent `JsonSchema` subset so real provider adapters (STEP-021) can be plugged in without changing domain or use-case contracts.
4. **Typed AI Error Hierarchy (`packages/ai/src/errors/ai-error.ts`):**
   - `AiError` extends `DomainError` (`@nimphy/domain`) and scrubs error messages with `redactString`.
   - Exported codes (`AI_ERROR_CODES`):
     - `AI_UNAVAILABLE` (`AiProviderUnavailableError`)
     - `AI_OUTPUT_REJECTED` (`AiOutputRejectedError`)
     - `AI_BUDGET_EXCEEDED` (`AiBudgetExceededError`)
     - `AI_REQUEST_INVALID` (`AiRequestInvalidError`)
     - `AI_CONTEXT_INVALID` (`AiContextInvalidError`)
     - `AI_PROMPT_INVALID` (`AiPromptInvalidError`)
     - `AI_NUMBER_TOKEN_ERROR` (`AiNumberTokenError`)

---

## 3. Port & Fake-Adapter Contracts

1. **Port Interface (`packages/ai/src/port/types.ts`):**
   - `LlmPort` exposes `generateStructured<T>(request: LlmStructuredRequest<T>): Promise<LlmStructuredResponse<T>>`.
   - `JsonSchema` defines a strict, vendor-independent subset (`object`, `array`, `string`, `number`, `integer`, `boolean`, `null`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const`, `minLength`, `maxLength`, `minItems`, `maxItems`, `minimum`, `maximum`).
   - `LlmStructuredResponse<T>` returns `{ output, usage: LlmTokenUsage, modelId, promptId, promptVersion }`.
2. **Boundary Validation (`packages/ai/src/port/request-validator.ts`, `schema-validator.ts`):**
   - `validateLlmRequest` fails closed with `AiRequestInvalidError` on non-object requests, empty `promptId` / `promptVersion` / `system` / `user`, non-positive or non-safe-integer `maxOutputTokens` / `timeoutMs`, out-of-range `temperature` (must be finite `0..2`), invalid `correlationId` (`isValidCorrelationId`), or malformed `JsonSchema`.
   - `validateJsonSchemaValue` and `parseAndValidateStructuredOutput` parse raw JSON strings (rejecting empty or malformed JSON), validate structure/constraints (including `additionalProperties: false`), run optional `parseOutput`, and throw `AiOutputRejectedError` on any violation.
3. **Deterministic Fake Adapter (`packages/ai/src/fake/fake-llm-adapter.ts`):**
   - `FakeLlmAdapter` implements `LlmPort` (default `FAKE_LLM_DEFAULT_MODEL_ID = 'fake-deterministic-v1'`).
   - Supports `deterministic`, `fixed_response`, `fail_unavailable`, `fail_budget`, `fail_output_rejected`, and `sequence` modes, plus call recording (`getRecordedCalls()`, `resetCalls()`).
   - Enforces `validateLlmRequest`, `parseAndValidateStructuredOutput`, and `maxOutputTokens` budget checks (`AiBudgetExceededError`) so tests exercise real boundary validation.

---

## 4. Request-Scoped Number-Token Registry

- `NumberTokenRegistry` (`packages/ai/src/tokens/number-token-registry.ts`) is instantiated per context-build request and maps numeric values to canonical `{{N:<key>}}` tokens:
  - `registerMoney` (via `Money.fromJSON` / `Money.toString()` / `Money.toDecimalString()`)
  - `registerInteger` (safe integers)
  - `registerPercent` (exact decimal strings)
  - `registerDecimal` (exact decimal strings)
- Enforces key format (`NUMBER_TOKEN_KEY_MAX_LENGTH = 128`, `NUMBER_TOKEN_KEY_REGEX`, rejecting leading/trailing `.` and `..` via `assertValidTokenKey`), rejects duplicate-key collisions (`AiNumberTokenError`), supports `freeze()` sealing against post-build mutation, and provides `substituteTokens(text, { strict?: boolean })` (defaulting to `strict: true`).

---

## 5. Context Sanitization & Pure Allowlisted Builder

- `buildModelContext(input: ModelContextInput): BuiltModelContext` (`packages/ai/src/context/context-builder.ts`) is pure and deterministic:
  - Explicitly allowlists analytical fields (`asOf`, `ruleRef`, `scenarios`, `breakEven`, `sensitivity`, `provenanceMap`, `missingEvidence`, `evidenceItems`) and never reads or forwards `userId`, `caseId`, `revisionId`, `runId`, `email`, or secrets.
  - Validates `asOf` (`YYYY-MM-DD`), `ruleRef` (`isBookFormat`, `isSupportedCurrency`), currency consistency across all `MoneyInputDto` fields, scenario ordering flags, and provenance (`isProvenance`, `isUncertain`), attaching `SCENARIO_DISCLAIMER_TEXT`.
  - Creates a fresh `NumberTokenRegistry`, registers all scenario, break-even, and sensitivity numbers, and calls `registry.freeze()`.
- `sanitizeUntrustedText` strips ASCII control characters, neutralizes `{{` / `}}` (`{ {` / `} }`) to prevent `{{N:...}}` token spoofing, escapes `<` / `>` (`&lt;` / `&gt;`) to prevent escaping `<UNTRUSTED_EVIDENCE_DATA>`, applies `@nimphy/domain`'s `redactString`, and deterministically truncates (`MAX_EVIDENCE_SUMMARY_LENGTH = 400`, `MAX_EVIDENCE_ITEMS = 20`, `MAX_SHORT_LABEL_LENGTH = 120`).
- Serializes delimited `<CALCULATION_CONTEXT>` and `<UNTRUSTED_EVIDENCE_DATA>` prompt blocks.

---

## 6. Versioned Prompts

- `PromptRegistry` (`packages/ai/src/prompts/prompt-registry.ts`) stores `PromptTemplate<T>` entries keyed by `${id}@${version}` with strict SemVer `X.Y.Z` validation, duplicate rejection, `freeze()` sealing, and highest-SemVer resolution when `version` is omitted (`DEFAULT_PROMPT_REGISTRY` is pre-populated and frozen).
- `MEMO_DRAFT_V1_TEMPLATE` (`memo_draft@1.0.0`, `packages/ai/src/prompts/memo-draft-v1.ts`):
  - Encodes `AIR-01` through `AIR-11` and explicit `<UNTRUSTED_EVIDENCE_DATA>` security-boundary instructions in `SYSTEM_PROMPT_V1`.
  - Defines `MEMO_DRAFT_V1_SCHEMA` (`summary`, `sections` with `MEMO_DRAFT_HEADINGS`, `uncertainties`, `missingEvidenceNotes`, `questionsToInvestigate`, and `disclaimerAcknowledged: { type: 'boolean', const: true }`, with `additionalProperties: false`).
  - Renders `RenderedPrompt<MemoDraftOutput>` with `toLlmRequest()` (`DEFAULT_MAX_OUTPUT_TOKENS = 1500`, `DEFAULT_TIMEOUT_MS = 15000`, default `temperature = 0`).

---

## 7. Security Constraints

- **Prompt Injection Defense (TH-07):** Delimit calculation context (`<CALCULATION_CONTEXT>`) from user-supplied evidence (`<UNTRUSTED_EVIDENCE_DATA>`), escape `<`/`>`, neutralize `{{`/`}}`, and instruct the model to treat evidence strictly as data.
- **Data Minimization & Redaction (TH-08, TH-15):** Exclude all tenant/user identifiers and secrets from `ModelContextInput`, scrub untrusted text and `AiError` messages with `redactString`, and never embed raw unredacted secrets in error details.
- **Fail-Closed Boundaries:** Reject invalid requests, contexts, prompts, number tokens, and schema-violating outputs before returning control to callers.

---

## 8. Explicit Non-Goals (Deferred Work)

- **No Real Vendor Adapters:** No OpenAI, Anthropic, Gemini, or other real LLM vendor SDKs, HTTP clients, network calls, or API keys (deferred to STEP-021).
- **No Memo Grounding Validator:** Full `AIR-01`–`AIR-11` post-generation memo validation and token/provenance grounding checks are deferred to STEP-020.
- **No API Endpoints, Persistence, or UI:** No AI generation routes, database migrations, or memo UI workflows.

---

## 9. Acceptance Criteria

- `@nimphy/ai` exports all error classes, port contracts/validators, `NumberTokenRegistry`, `buildModelContext`/`sanitizeUntrustedText`, `PromptRegistry`/`MEMO_DRAFT_V1_TEMPLATE`, and `FakeLlmAdapter` via `packages/ai/src/index.ts`.
- `@nimphy/ai` depends solely on `@nimphy/domain` and passes `pnpm arch:check` and `pnpm typecheck`.
- Unit and integration tests cover `AiError`, `NumberTokenRegistry`, `buildModelContext`, `PromptRegistry`, and `FakeLlmAdapter` (all modes and validation failures).
- All verification checks pass with zero errors/warnings, and `docs/DESIGN.md` plus `prompts/step-19.md` and `learning/*/step-19-llm-port-fake-provider.md` are complete.

---

## 10. Verification Commands

- `pnpm test`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm arch:check`

---

## 11. Required Learning Documentation

- `prompts/step-19.md`
- `learning/implementation/step-19-llm-port-fake-provider.md`
- `learning/interviews/step-19-llm-port-fake-provider.md`
- `learning/notes/step-19-llm-port-fake-provider.md`
- `docs/DESIGN.md`
