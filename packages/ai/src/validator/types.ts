import type { SanitizedModelContext } from '../context/types';
import type { AiOutputRejectedError } from '../errors/ai-error';
import type { MemoDraftOutput } from '../prompts/memo-draft-v1';
import type { NumberTokenRegistry } from '../tokens/number-token-registry';

/**
 * Deterministic validation issue codes for AI-generated memo drafts (doc 09 §7).
 */
export const MEMO_VALIDATION_ISSUE_CODES = Object.freeze([
  'MEMO_SCHEMA_INVALID',
  'EMPTY_TEXT_FIELD',
  'MALFORMED_NUMBER_TOKEN',
  'UNGROUNDED_NUMBER_TOKEN',
  'UNGROUNDED_NUMERIC_LITERAL',
  'UNKNOWN_NUMBER_REF',
  'UNREFERENCED_INLINE_TOKEN',
  'UNUSED_NUMBER_REF',
  'PROHIBITED_LANGUAGE',
  'MISSING_UNCERTAINTY_COVERAGE',
  'MISSING_EVIDENCE_INCOMPLETE',
  'FABRICATED_MISSING_EVIDENCE',
  'DISCLAIMER_NOT_ACKNOWLEDGED',
  'UNSUPPORTED_EXTERNAL_URL',
  'UNSUPPORTED_EXTERNAL_SOURCE',
] as const);

export type MemoValidationIssueCode = (typeof MEMO_VALIDATION_ISSUE_CODES)[number];

/**
 * Structured, safe validation issue without raw secrets or unnecessary evidence text.
 */
export interface MemoValidationIssue {
  readonly code: MemoValidationIssueCode;
  readonly path: string;
  readonly message: string;
}

/**
 * Input contract for deterministic memo draft validation.
 */
export interface MemoValidatorInput {
  readonly rawOutput: unknown;
  readonly promptId?: string;
  readonly promptVersion?: string;
  readonly context: SanitizedModelContext;
  readonly tokenRegistry: NumberTokenRegistry;
}

/**
 * Validated, deeply frozen memo draft bound to its prompt identity.
 */
export interface ValidatedMemoDraft {
  readonly promptId: string;
  readonly promptVersion: string;
  readonly draft: MemoDraftOutput;
}

/**
 * Non-throwing validation result variant for callers that inspect issues directly.
 */
export type MemoValidationResult =
  | {
      readonly ok: true;
      readonly value: ValidatedMemoDraft;
    }
  | {
      readonly ok: false;
      readonly issues: readonly MemoValidationIssue[];
      readonly error: AiOutputRejectedError;
    };
