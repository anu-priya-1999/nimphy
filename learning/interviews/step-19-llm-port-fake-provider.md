# STEP-019 Interview Preparation — LLM Port & Deterministic Fake Provider

## Core Architecture & Design Questions

### 1. Why put `LlmPort` behind a vendor-independent interface with `JsonSchema` instead of using a vendor SDK's types directly?

- **Answer:** Principle P-10 (Reversibility) and ADR-007 require that third-party integrations sit behind explicit ports. `packages/ai` depends only on `@nimphy/domain`, keeping the core domain and tests completely free of vendor SDKs, HTTP clients, and API keys. Real vendor adapters (in STEP-021) will implement `LlmPort` and translate `JsonSchema` to provider-specific structured-output parameters without leaking vendor types into use-cases or tests.

### 2. How does `NumberTokenRegistry` make AI numeric grounding mechanically verifiable?

- **Answer:** Instead of asking the LLM to format currency or repeat raw numbers (where rounding drift or hallucinations are hard to distinguish from legitimate restatements), `buildModelContext` registers every engine output and input quantity into a request-scoped `NumberTokenRegistry` as `{{N:scenario.base.netContribution}} = 2747.00 USD`. The model cites tokens, and deterministic rendering substitutes canonical `Money.toString()` values. Any unresolvable token or duplicate key fails closed with `AiNumberTokenError`.

### 3. Why is `NumberTokenRegistry` request-scoped and frozen rather than a global or module-level singleton?

- **Answer:** A global registry would leak numeric values across concurrent requests or users and cause key collisions (`scenario.base.netContribution` is the same key for every case). Creating a fresh `NumberTokenRegistry` per `buildModelContext` call and calling `.freeze()` before returning guarantees strict request isolation and immutability.

### 4. What prompt-injection and data-leakage defenses are enforced in `buildModelContext`?

- **Answer:** Three layers:
  1. **Strict allowlisting:** `buildModelContext` explicitly picks only analytical fields (`asOf`, `ruleRef`, `scenarios`, `breakEven`, `sensitivity`, `provenanceMap`, `missingEvidence`, `evidenceItems`) so `userId`, `caseId`, `runId`, `email`, or secrets on caller objects are never serialized.
  2. **Untrusted text sanitization:** `sanitizeUntrustedText` strips control characters, escapes `<`/`>` (preventing breakout from `<UNTRUSTED_EVIDENCE_DATA>`), neutralizes `{{`/`}}` (preventing users from forging `{{N:...}}` tokens inside evidence notes), and runs `@nimphy/domain`'s `redactString` to scrub accidental emails or API keys.
  3. **Prompt framing + output validation:** Delimited data blocks are treated as untrusted data only, and `FakeLlmAdapter` / `LlmPort` outputs are untrusted until validated against `JsonSchema` (and in STEP-020, the full memo grounding validator).

### 5. Why does `FakeLlmAdapter` still run `validateLlmRequest` and `parseAndValidateStructuredOutput`?

- **Answer:** A fake adapter that blindly returns `T` hides contract bugs. By running the exact same request validator and JSON Schema validator on `fixed_response` and `deterministic` outputs, tests verify that malformed JSON, missing required fields, or `additionalProperties` violations fail closed with `AiOutputRejectedError`—matching the behavior expected of real adapters.
