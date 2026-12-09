import type { ModelContextInput } from '../context/types';
import type { FakeLlmBehavior } from '../fake/fake-llm-adapter';
import type { MemoValidationIssue, MemoValidationIssueCode } from '../validator/types';

export const MEMO_EVAL_CORPUS_VERSION = '1.0.0';

export const MEMO_EVAL_CATEGORIES = Object.freeze([
  'valid_baseline',
  'number_grounding',
  'token_references',
  'uncertainty_and_coverage',
  'prohibited_language',
  'external_sources',
  'schema_and_contract',
  'adversarial_multi_defect',
  'fake_adapter_integration',
] as const);

export type MemoEvalCategory = (typeof MEMO_EVAL_CATEGORIES)[number];

export type MemoEvalPreconditionErrorCode = 'AI_PROMPT_INVALID' | 'AI_CONTEXT_INVALID';

export type MemoEvalExpectedOutcome =
  | {
      readonly outcome: 'accepted';
    }
  | {
      readonly outcome: 'rejected';
      readonly issueCodes: readonly MemoValidationIssueCode[];
    }
  | {
      readonly outcome: 'precondition_error';
      readonly errorCode: MemoEvalPreconditionErrorCode;
    };

export type MemoEvalInputSource =
  | {
      readonly kind: 'direct';
      readonly contextInput: ModelContextInput;
      readonly rawOutput: unknown;
      readonly promptId?: string;
      readonly promptVersion?: string;
    }
  | {
      readonly kind: 'fake_adapter';
      readonly contextInput: ModelContextInput;
      readonly behavior: FakeLlmBehavior;
      readonly modelId?: string;
      readonly promptId?: string;
      readonly promptVersion?: string;
    };

export interface MemoEvalCase {
  readonly id: string;
  readonly description: string;
  readonly category: MemoEvalCategory;
  readonly input: MemoEvalInputSource;
  readonly expected: MemoEvalExpectedOutcome;
  readonly tags?: readonly string[];
  readonly notes?: string;
}

export type MemoEvalCaseClassification =
  | 'true_positive'
  | 'false_positive'
  | 'false_negative'
  | 'true_negative'
  | 'precondition_match'
  | 'precondition_mismatch';

export interface MemoEvalCaseResult {
  readonly id: string;
  readonly description: string;
  readonly category: MemoEvalCategory;
  readonly expectedOutcome: MemoEvalExpectedOutcome['outcome'];
  readonly observedOutcome: 'accepted' | 'rejected' | 'precondition_error';
  readonly expectedIssueCodes: readonly MemoValidationIssueCode[];
  readonly observedIssueCodes: readonly MemoValidationIssueCode[];
  readonly matchedExpectedIssueCodes: readonly MemoValidationIssueCode[];
  readonly unexpectedIssueCodes: readonly MemoValidationIssueCode[];
  readonly missedExpectedIssueCodes: readonly MemoValidationIssueCode[];
  readonly expectedErrorCode?: MemoEvalPreconditionErrorCode;
  readonly observedErrorCode?: string;
  readonly classification: MemoEvalCaseClassification;
  readonly passed: boolean;
  readonly issues: readonly MemoValidationIssue[];
}

export interface BinaryClassificationMetrics {
  readonly positiveClass: string;
  readonly truePositives: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly trueNegatives: number;
  /** Precision: `TP / (TP + FP)`, or `null` when `TP + FP === 0`. */
  readonly precision: number | null;
  /** Recall: `TP / (TP + FN)`, or `null` when `TP + FN === 0`. */
  readonly recall: number | null;
  /** F1 score: `(2 * TP) / (2 * TP + FP + FN)`, or `null` when `2 * TP + FP + FN === 0`. */
  readonly f1: number | null;
  readonly support: number;
  readonly predictedPositive: number;
}

export interface IssueCodeMetrics extends BinaryClassificationMetrics {
  readonly issueCode: MemoValidationIssueCode;
}

export interface CategoryEvalSummary {
  readonly category: MemoEvalCategory;
  readonly totalCases: number;
  readonly passedCases: number;
  readonly failedCases: number;
  readonly exactIssueMatchCases: number;
  readonly caseMetrics: BinaryClassificationMetrics;
  readonly falsePositiveCaseIds: readonly string[];
  readonly falseNegativeCaseIds: readonly string[];
  readonly failingCaseIds: readonly string[];
}

export interface MemoEvalReport {
  readonly corpusVersion: string;
  readonly totalCases: number;
  readonly passedCases: number;
  readonly failedCases: number;
  readonly preconditionCases: number;
  readonly preconditionMatches: number;
  readonly preconditionMismatches: number;
  /** Number of eligible validator-evaluation cases (excluding expected `precondition_error` cases). */
  readonly exactIssueMatchEligibleCases: number;
  /** Number of eligible cases with exact issue-code match and no unexpected precondition failure. */
  readonly exactIssueMatchCases: number;
  /** `exactIssueMatchCases / exactIssueMatchEligibleCases`, or `null` when `exactIssueMatchEligibleCases === 0`. */
  readonly exactIssueMatchRate: number | null;
  readonly passed: boolean;
  readonly caseMetrics: BinaryClassificationMetrics;
  /**
   * Micro-averaged binary issue-code presence metrics across `(case ID, issue code)` pairs
   * in eligible validator-evaluation cases (not raw `MemoValidationIssue` occurrence counts).
   */
  readonly issueMicroMetrics: BinaryClassificationMetrics;
  /**
   * Per-issue binary presence metrics across eligible validator-evaluation cases.
   * `DISCLAIMER_NOT_ACKNOWLEDGED` is an unreachable defensive branch under the canonical
   * `MEMO_DRAFT_V1_SCHEMA` public validation path (`disclaimerAcknowledged: true` is enforced
   * during schema validation), so its zero-support metrics report `null` (`N/A`).
   */
  readonly perIssueMetrics: readonly IssueCodeMetrics[];
  readonly categories: readonly CategoryEvalSummary[];
  readonly falsePositiveCaseIds: readonly string[];
  readonly falseNegativeCaseIds: readonly string[];
  readonly failingCaseIds: readonly string[];
  readonly cases: readonly MemoEvalCaseResult[];
}

export interface RunMemoEvaluationOptions {
  readonly corpus?: readonly MemoEvalCase[];
  readonly corpusVersion?: string;
}
