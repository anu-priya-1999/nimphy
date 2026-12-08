import { DomainError, redactString } from '@nimphy/domain';

/**
 * Typed error codes for the AI module (M-05, doc 05, doc 07 §5, doc 09 §12).
 */
export const AI_ERROR_CODES = Object.freeze([
  'AI_UNAVAILABLE',
  'AI_OUTPUT_REJECTED',
  'AI_BUDGET_EXCEEDED',
  'AI_REQUEST_INVALID',
  'AI_CONTEXT_INVALID',
  'AI_PROMPT_INVALID',
  'AI_NUMBER_TOKEN_ERROR',
] as const);

export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

/**
 * Base error class for all failures originating in @nimphy/ai.
 * Extends DomainError and scrubs sensitive patterns from error messages.
 */
export abstract class AiError extends DomainError {
  declare readonly code: AiErrorCode;

  constructor(message: string, code: AiErrorCode, details?: Record<string, unknown>) {
    super(redactString(message), code, details);
  }
}

/**
 * Thrown when the underlying LLM provider is unreachable, times out, or returns a transient 5xx error.
 * Maps to ERR-AI-001 (503).
 */
export class AiProviderUnavailableError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_UNAVAILABLE', details);
  }
}

/**
 * Thrown when model output is malformed JSON, fails schema validation, or violates output contracts.
 * Maps to ERR-AI-002 (502).
 */
export class AiOutputRejectedError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_OUTPUT_REJECTED', details);
  }
}

/**
 * Thrown when an AI invocation exceeds token or cost budgets.
 * Maps to ERR-AI-003 (429).
 */
export class AiBudgetExceededError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_BUDGET_EXCEEDED', details);
  }
}

/**
 * Thrown when an LlmStructuredRequest fails boundary validation before reaching a provider.
 */
export class AiRequestInvalidError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_REQUEST_INVALID', details);
  }
}

/**
 * Thrown when context builder inputs are missing, malformed, or fail boundary invariants.
 */
export class AiContextInvalidError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_CONTEXT_INVALID', details);
  }
}

/**
 * Thrown when a prompt template ID or version is unknown, malformed, or cannot be rendered.
 */
export class AiPromptInvalidError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_PROMPT_INVALID', details);
  }
}

/**
 * Thrown on number-token registration collisions, invalid token keys, or unresolvable tokens.
 */
export class AiNumberTokenError extends AiError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'AI_NUMBER_TOKEN_ERROR', details);
  }
}
