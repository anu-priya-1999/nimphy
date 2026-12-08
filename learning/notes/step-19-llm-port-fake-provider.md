# STEP-019 Engineering Notes — LLM Port & Deterministic Fake Provider

## Module Layout (`packages/ai/src/`)

- `errors/ai-error.ts`: `AiError` (extends `DomainError`), `AiProviderUnavailableError`, `AiOutputRejectedError`, `AiBudgetExceededError`, `AiRequestInvalidError`, `AiContextInvalidError`, `AiPromptInvalidError`, `AiNumberTokenError`.
- `port/`:
  - `types.ts`: `JsonSchema`, `LlmTokenUsage`, `LlmStructuredRequest<T>`, `LlmStructuredResponse<T>`, `LlmPort`.
  - `request-validator.ts`: `validateLlmRequest` (boundary checks on prompts, token/timeout bounds, temperature, correlationId, schema).
  - `schema-validator.ts`: `validateJsonSchemaValue`, `parseAndValidateStructuredOutput`.
- `tokens/number-token-registry.ts`: `NumberTokenRegistry`, `formatNumberToken`, `normalizeTokenKey`, `assertValidTokenKey`.
- `context/`:
  - `types.ts`: `ModelContextInput`, `SanitizedModelContext`, `BuiltModelContext`.
  - `context-builder.ts`: `buildModelContext`, `sanitizeUntrustedText`, `MAX_EVIDENCE_ITEMS`, `MAX_EVIDENCE_SUMMARY_LENGTH`.
- `prompts/`:
  - `types.ts`: `PromptTemplate<T>`, `RenderedPrompt<T>`, `PromptRenderOptions`.
  - `memo-draft-v1.ts`: `MEMO_DRAFT_V1_TEMPLATE` (`memo_draft@1.0.0`), `MEMO_DRAFT_V1_SCHEMA`, `MemoDraftOutput`.
  - `prompt-registry.ts`: `PromptRegistry`, `DEFAULT_PROMPT_REGISTRY`.
- `fake/fake-llm-adapter.ts`: `FakeLlmAdapter`, `FAKE_LLM_DEFAULT_MODEL_ID`, `FakeLlmBehavior`.

## Key Invariants

- `@nimphy/ai` imports **only** `@nimphy/domain` (verified by `pnpm arch:check`).
- Zero `Date.now()`, `Math.random()`, `fetch`, or database clients in `@nimphy/ai`.
- `NumberTokenRegistry` rejects duplicate keys (`AiNumberTokenError`) and cannot be mutated after `freeze()`.
- `buildModelContext` enforces currency consistency across all `MoneyInputDto` fields using `Money.fromJSON` from `@nimphy/domain`.
