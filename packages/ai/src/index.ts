/**
 * @nimphy/ai
 * AI prompt building, provider port, number-token registry, and deterministic fake adapter (M-05).
 * Conforms to doc 09 (AI Architecture) and ADR-007.
 */

export const AI_MODULE_NAME = 'ai';
export const AI_MODULE_VERSION = '0.1.0';

// Errors
export {
  AI_ERROR_CODES,
  type AiErrorCode,
  AiError,
  AiProviderUnavailableError,
  AiOutputRejectedError,
  AiBudgetExceededError,
  AiRequestInvalidError,
  AiContextInvalidError,
  AiPromptInvalidError,
  AiNumberTokenError,
} from './errors';

// Port & Validation Contracts
export {
  type JsonSchemaType,
  type JsonSchema,
  type LlmTokenUsage,
  type LlmStructuredRequest,
  type LlmStructuredResponse,
  type LlmPort,
  validateJsonSchemaValue,
  parseAndValidateStructuredOutput,
  validateLlmRequest,
} from './port';

// Number Token Registry
export {
  NUMBER_TOKEN_KEY_MAX_LENGTH,
  NUMBER_TOKEN_KEY_REGEX,
  NUMBER_TOKEN_EXACT_REGEX,
  NUMBER_TOKEN_GLOBAL_REGEX,
  type NumberTokenKind,
  type NumberTokenEntry,
  type MoneyInputDto,
  assertValidTokenKey,
  formatNumberToken,
  normalizeTokenKey,
  NumberTokenRegistry,
} from './tokens';

// Pure Context Builder
export {
  type ContextRuleRefInput,
  type ContextScenarioInput,
  type ContextScenarioOrderingInput,
  type ContextScenariosInput,
  type BreakEvenUnreachableReason,
  type ContextBreakEvenInput,
  type ContextSensitivityDriverInput,
  type ContextSensitivityInput,
  type ContextEvidenceItemInput,
  type ModelContextInput,
  type SanitizedEvidenceSummary,
  type SanitizedProvenanceEntry,
  type SanitizedModelContext,
  type BuiltModelContext,
  MAX_EVIDENCE_ITEMS,
  MAX_EVIDENCE_SUMMARY_LENGTH,
  MAX_SHORT_LABEL_LENGTH,
  sanitizeUntrustedText,
  buildModelContext,
} from './context';

// Versioned Prompt Templates & Registry
export {
  type PromptRenderOptions,
  type RenderedPrompt,
  type PromptTemplate,
  MEMO_DRAFT_PROMPT_ID,
  MEMO_DRAFT_V1_VERSION,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_TIMEOUT_MS,
  MEMO_DRAFT_HEADINGS,
  type MemoDraftHeading,
  type MemoDraftParagraph,
  type MemoDraftSection,
  type MemoDraftOutput,
  MEMO_DRAFT_V1_SCHEMA,
  MEMO_DRAFT_V1_TEMPLATE,
  type PromptVersionMetadata,
  PromptRegistry,
  DEFAULT_PROMPT_REGISTRY,
} from './prompts';

// Deterministic Fake Adapter
export {
  FAKE_LLM_DEFAULT_MODEL_ID,
  type FakeLlmBehavior,
  type FakeLlmAdapterOptions,
  type FakeLlmRecordedCall,
  FakeLlmAdapter,
} from './fake';

// Deterministic Memo Validator
export {
  MEMO_VALIDATION_ISSUE_CODES,
  type MemoValidationIssueCode,
  type MemoValidationIssue,
  type MemoValidatorInput,
  type ValidatedMemoDraft,
  type MemoValidationResult,
  TRIVIAL_NUMBER_WHITELIST_DESCRIPTION,
  PROHIBITED_LANGUAGE_RULES,
  type ProhibitedLanguageRule,
  normalizeForPolicyScan,
  validateMemoDraft,
  validateMemoDraftResult,
} from './validator';

// Deterministic AI Evaluation Harness
export {
  MEMO_EVAL_CORPUS_VERSION,
  MEMO_EVAL_CATEGORIES,
  type MemoEvalCategory,
  type MemoEvalPreconditionErrorCode,
  type MemoEvalExpectedOutcome,
  type MemoEvalInputSource,
  type MemoEvalCase,
  type MemoEvalCaseClassification,
  type MemoEvalCaseResult,
  type BinaryClassificationMetrics,
  type IssueCodeMetrics,
  type CategoryEvalSummary,
  type MemoEvalReport,
  type RunMemoEvaluationOptions,
  MEMO_EVAL_CORPUS,
  validateEvalCorpus,
  computeBinaryClassificationMetrics,
  evaluateMemoCase,
  runMemoEvaluation,
  formatMemoEvaluationSummary,
} from './eval';
