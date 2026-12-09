import { buildModelContext } from '../context/context-builder';
import { AiContextInvalidError, AiError, AiPromptInvalidError } from '../errors/ai-error';
import { FakeLlmAdapter, type FakeLlmBehavior } from '../fake/fake-llm-adapter';
import { MEMO_DRAFT_V1_TEMPLATE } from '../prompts/memo-draft-v1';
import { validateMemoDraftResult } from '../validator/memo-validator';
import {
  MEMO_VALIDATION_ISSUE_CODES,
  type MemoValidationIssue,
  type MemoValidationIssueCode,
} from '../validator/types';
import { MEMO_EVAL_CORPUS } from './eval-corpus';
import {
  MEMO_EVAL_CATEGORIES,
  MEMO_EVAL_CORPUS_VERSION,
  type BinaryClassificationMetrics,
  type CategoryEvalSummary,
  type IssueCodeMetrics,
  type MemoEvalCase,
  type MemoEvalCaseClassification,
  type MemoEvalCaseResult,
  type MemoEvalCategory,
  type MemoEvalReport,
  type RunMemoEvaluationOptions,
} from './types';

const VALID_CATEGORY_SET = new Set<string>(MEMO_EVAL_CATEGORIES);
const VALID_ISSUE_CODE_SET = new Set<string>(MEMO_VALIDATION_ISSUE_CODES);
const ISSUE_CODE_ORDER = new Map<MemoValidationIssueCode, number>(
  MEMO_VALIDATION_ISSUE_CODES.map((code, index) => [code, index]),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item)) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = deepClone(entry);
  }
  return copy as T;
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item);
    }
    return Object.freeze(value);
  }
  for (const entry of Object.values(value as Record<string, unknown>)) {
    deepFreeze(entry);
  }
  return Object.freeze(value);
}

function sortIssueCodes(
  codes: Iterable<MemoValidationIssueCode>,
): readonly MemoValidationIssueCode[] {
  const unique = Array.from(new Set(codes));
  unique.sort((a, b) => (ISSUE_CODE_ORDER.get(a) ?? 0) - (ISSUE_CODE_ORDER.get(b) ?? 0));
  return Object.freeze(unique);
}

function cloneBehavior(behavior: FakeLlmBehavior): FakeLlmBehavior {
  if (behavior.mode === 'fixed_response') {
    return {
      mode: 'fixed_response',
      response: deepClone(behavior.response),
    };
  }
  return { ...behavior };
}

function validateEvalCaseDefinition(evalCase: unknown, index?: number): string {
  const subject = index === undefined ? 'Evaluation case' : `Evaluation case at index ${index}`;
  if (!isPlainObject(evalCase)) {
    throw new AiContextInvalidError(`${subject} must be an object`);
  }

  if (!isNonEmptyString(evalCase['id'])) {
    throw new AiContextInvalidError(`${subject} must have a non-empty string id`);
  }
  const caseId = evalCase['id'];

  if (!isNonEmptyString(evalCase['description'])) {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" must have a non-empty description`,
    );
  }

  const category = evalCase['category'];
  if (typeof category !== 'string' || !VALID_CATEGORY_SET.has(category)) {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" has unsupported category "${String(category)}"`,
    );
  }

  if ('tags' in evalCase && evalCase['tags'] !== undefined) {
    if (
      !Array.isArray(evalCase['tags']) ||
      !evalCase['tags'].every((tag) => typeof tag === 'string')
    ) {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" tags must be an array of strings when provided`,
      );
    }
  }

  const input = evalCase['input'];
  if (!isPlainObject(input)) {
    throw new AiContextInvalidError(`Evaluation case "${caseId}" must define an input object`);
  }
  const kind = input['kind'];
  if (kind !== 'direct' && kind !== 'fake_adapter') {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" has unsupported input.kind "${String(kind)}"`,
    );
  }
  if (!isPlainObject(input['contextInput'])) {
    throw new AiContextInvalidError(`Evaluation case "${caseId}" must define input.contextInput`);
  }
  if (kind === 'direct' && !('rawOutput' in input)) {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" with input.kind="direct" must define input.rawOutput`,
    );
  }
  if (kind === 'fake_adapter' && !isPlainObject(input['behavior'])) {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" with input.kind="fake_adapter" must define input.behavior`,
    );
  }

  const expected = evalCase['expected'];
  if (!isPlainObject(expected)) {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" must define an expected outcome object`,
    );
  }

  const outcome = expected['outcome'];
  if (outcome === 'accepted') {
    if ('issueCodes' in expected && expected['issueCodes'] !== undefined) {
      if (!Array.isArray(expected['issueCodes']) || expected['issueCodes'].length > 0) {
        throw new AiContextInvalidError(
          `Evaluation case "${caseId}" with expected.outcome="accepted" cannot expect issueCodes`,
        );
      }
    }
    if ('errorCode' in expected && expected['errorCode'] !== undefined) {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" with expected.outcome="accepted" cannot expect errorCode`,
      );
    }
  } else if (outcome === 'rejected') {
    if ('errorCode' in expected && expected['errorCode'] !== undefined) {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" with expected.outcome="rejected" cannot expect errorCode`,
      );
    }
    const issueCodes = expected['issueCodes'];
    if (!Array.isArray(issueCodes) || issueCodes.length === 0) {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" with expected.outcome="rejected" must specify at least one expected issueCode`,
      );
    }
    const seenCodes = new Set<string>();
    for (const code of issueCodes) {
      if (typeof code !== 'string' || !VALID_ISSUE_CODE_SET.has(code)) {
        throw new AiContextInvalidError(
          `Evaluation case "${caseId}" references unknown expected issue code "${String(code)}"`,
        );
      }
      if (seenCodes.has(code)) {
        throw new AiContextInvalidError(
          `Evaluation case "${caseId}" lists duplicate expected issue code "${code}"`,
        );
      }
      seenCodes.add(code);
    }
  } else if (outcome === 'precondition_error') {
    if ('issueCodes' in expected && expected['issueCodes'] !== undefined) {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" with expected.outcome="precondition_error" cannot expect issueCodes`,
      );
    }
    const errorCode = expected['errorCode'];
    if (errorCode !== 'AI_PROMPT_INVALID' && errorCode !== 'AI_CONTEXT_INVALID') {
      throw new AiContextInvalidError(
        `Evaluation case "${caseId}" has unsupported expected.errorCode "${String(errorCode)}"`,
      );
    }
  } else {
    throw new AiContextInvalidError(
      `Evaluation case "${caseId}" has unsupported expected.outcome "${String(outcome)}"`,
    );
  }

  return caseId;
}

/**
 * Validates a single evaluation case definition before execution.
 */
export function validateEvalCase(evalCase: MemoEvalCase): void {
  validateEvalCaseDefinition(evalCase);
}

/**
 * Validates an evaluation corpus before execution so empty or broken definitions fail loudly
 * instead of producing misleading metrics.
 */
export function validateEvalCorpus(corpus: readonly MemoEvalCase[]): void {
  if (!Array.isArray(corpus)) {
    throw new AiContextInvalidError('Evaluation corpus must be an array');
  }
  if (corpus.length === 0) {
    throw new AiContextInvalidError('Evaluation corpus must contain at least one evaluation case');
  }

  const seenIds = new Set<string>();

  for (let idx = 0; idx < corpus.length; idx += 1) {
    const caseId = validateEvalCaseDefinition(corpus[idx], idx);
    if (seenIds.has(caseId)) {
      throw new AiContextInvalidError(`Duplicate evaluation case id "${caseId}"`);
    }
    seenIds.add(caseId);
  }
}

export function computeBinaryClassificationMetrics(
  positiveClass: string,
  counts: {
    readonly truePositives: number;
    readonly falsePositives: number;
    readonly falseNegatives: number;
    readonly trueNegatives: number;
  },
): BinaryClassificationMetrics {
  const { truePositives, falsePositives, falseNegatives, trueNegatives } = counts;
  const predictedPositive = truePositives + falsePositives;
  const support = truePositives + falseNegatives;
  const f1Denominator = 2 * truePositives + falsePositives + falseNegatives;

  const precision = predictedPositive === 0 ? null : truePositives / predictedPositive;
  const recall = support === 0 ? null : truePositives / support;
  const f1 = f1Denominator === 0 ? null : (2 * truePositives) / f1Denominator;

  return Object.freeze({
    positiveClass,
    truePositives,
    falsePositives,
    falseNegatives,
    trueNegatives,
    precision,
    recall,
    f1,
    support,
    predictedPositive,
  });
}

async function resolveValidatorInput(evalCase: MemoEvalCase): Promise<{
  readonly rawOutput: unknown;
  readonly promptId?: string;
  readonly promptVersion?: string;
  readonly builtContext: ReturnType<typeof buildModelContext>;
}> {
  const contextCopy = deepClone(evalCase.input.contextInput);
  const builtContext = buildModelContext(contextCopy);

  if (evalCase.input.kind === 'direct') {
    return {
      rawOutput: deepClone(evalCase.input.rawOutput),
      promptId: evalCase.input.promptId,
      promptVersion: evalCase.input.promptVersion,
      builtContext,
    };
  }

  const rendered = MEMO_DRAFT_V1_TEMPLATE.render(builtContext);
  const adapter = new FakeLlmAdapter({
    modelId: evalCase.input.modelId,
    behavior: cloneBehavior(evalCase.input.behavior),
  });
  const response = await adapter.generateStructured(rendered.toLlmRequest());
  return {
    rawOutput: response.output,
    promptId: evalCase.input.promptId ?? response.promptId,
    promptVersion: evalCase.input.promptVersion ?? response.promptVersion,
    builtContext,
  };
}

function classifyCaseOutcome(
  expectedOutcome: MemoEvalCase['expected']['outcome'],
  observedOutcome: MemoEvalCaseResult['observedOutcome'],
  expectedErrorCode: string | undefined,
  observedErrorCode: string | undefined,
): MemoEvalCaseClassification {
  if (expectedOutcome === 'precondition_error') {
    return observedOutcome === 'precondition_error' && observedErrorCode === expectedErrorCode
      ? 'precondition_match'
      : 'precondition_mismatch';
  }

  if (observedOutcome === 'precondition_error') {
    return expectedOutcome === 'rejected' ? 'false_negative' : 'false_positive';
  }

  if (expectedOutcome === 'rejected' && observedOutcome === 'rejected') {
    return 'true_positive';
  }
  if (expectedOutcome === 'accepted' && observedOutcome === 'rejected') {
    return 'false_positive';
  }
  if (expectedOutcome === 'rejected' && observedOutcome === 'accepted') {
    return 'false_negative';
  }
  return 'true_negative';
}

/**
 * Evaluates a single case against the public STEP-020 `validateMemoDraftResult` API.
 */
export async function evaluateMemoCase(evalCase: MemoEvalCase): Promise<MemoEvalCaseResult> {
  validateEvalCaseDefinition(evalCase);

  const { rawOutput, promptId, promptVersion, builtContext } =
    await resolveValidatorInput(evalCase);

  const expectedIssueCodes =
    evalCase.expected.outcome === 'rejected' ? sortIssueCodes(evalCase.expected.issueCodes) : [];
  const expectedErrorCode =
    evalCase.expected.outcome === 'precondition_error' ? evalCase.expected.errorCode : undefined;

  let observedOutcome: MemoEvalCaseResult['observedOutcome'];
  let observedIssues: readonly MemoValidationIssue[] = [];
  let observedErrorCode: string | undefined;

  try {
    const result = validateMemoDraftResult({
      rawOutput,
      promptId,
      promptVersion,
      context: builtContext.context,
      tokenRegistry: builtContext.tokenRegistry,
    });
    if (result.ok) {
      observedOutcome = 'accepted';
    } else {
      observedOutcome = 'rejected';
      observedIssues = result.issues;
    }
  } catch (error) {
    if (error instanceof AiPromptInvalidError || error instanceof AiContextInvalidError) {
      observedOutcome = 'precondition_error';
      observedErrorCode = error.code;
    } else if (error instanceof AiError) {
      observedOutcome = 'precondition_error';
      observedErrorCode = error.code;
    } else {
      throw error;
    }
  }

  const observedIssueCodes = sortIssueCodes(observedIssues.map((issue) => issue.code));
  const expectedSet = new Set(expectedIssueCodes);
  const observedSet = new Set(observedIssueCodes);

  const matchedExpectedIssueCodes = expectedIssueCodes.filter((code) => observedSet.has(code));
  const unexpectedIssueCodes = observedIssueCodes.filter((code) => !expectedSet.has(code));
  const missedExpectedIssueCodes = expectedIssueCodes.filter((code) => !observedSet.has(code));

  const classification = classifyCaseOutcome(
    evalCase.expected.outcome,
    observedOutcome,
    expectedErrorCode,
    observedErrorCode,
  );

  let passed = false;
  if (evalCase.expected.outcome === 'accepted') {
    passed = observedOutcome === 'accepted' && observedIssueCodes.length === 0;
  } else if (evalCase.expected.outcome === 'rejected') {
    passed =
      observedOutcome === 'rejected' &&
      unexpectedIssueCodes.length === 0 &&
      missedExpectedIssueCodes.length === 0;
  } else {
    passed = observedOutcome === 'precondition_error' && observedErrorCode === expectedErrorCode;
  }

  return deepFreeze({
    id: evalCase.id,
    description: evalCase.description,
    category: evalCase.category,
    expectedOutcome: evalCase.expected.outcome,
    observedOutcome,
    expectedIssueCodes,
    observedIssueCodes,
    matchedExpectedIssueCodes,
    unexpectedIssueCodes,
    missedExpectedIssueCodes,
    ...(expectedErrorCode ? { expectedErrorCode } : {}),
    ...(observedErrorCode ? { observedErrorCode } : {}),
    classification,
    passed,
    issues: observedIssues.map((issue) => ({ ...issue })),
  });
}

function summarizeCaseCollection(
  positiveClass: string,
  results: readonly MemoEvalCaseResult[],
): BinaryClassificationMetrics {
  let truePositives = 0;
  let falsePositives = 0;
  let falseNegatives = 0;
  let trueNegatives = 0;

  for (const item of results) {
    if (item.classification === 'true_positive') {
      truePositives += 1;
    } else if (item.classification === 'false_positive') {
      falsePositives += 1;
    } else if (item.classification === 'false_negative') {
      falseNegatives += 1;
    } else if (item.classification === 'true_negative') {
      trueNegatives += 1;
    }
  }

  return computeBinaryClassificationMetrics(positiveClass, {
    truePositives,
    falsePositives,
    falseNegatives,
    trueNegatives,
  });
}

/**
 * Executes an offline, deterministic evaluation of the STEP-020 memo validator
 * against a versioned corpus and returns aggregate, per-category, and per-issue metrics.
 */
export async function runMemoEvaluation(
  options: RunMemoEvaluationOptions = {},
): Promise<MemoEvalReport> {
  const corpus = options.corpus ?? MEMO_EVAL_CORPUS;
  const corpusVersion = options.corpusVersion ?? MEMO_EVAL_CORPUS_VERSION;

  validateEvalCorpus(corpus);

  const results: MemoEvalCaseResult[] = [];
  for (const evalCase of corpus) {
    results.push(await evaluateMemoCase(evalCase));
  }

  const totalCases = results.length;
  const passedCases = results.filter((r) => r.passed).length;
  const failedCases = totalCases - passedCases;

  const preconditionResults = results.filter((r) => r.expectedOutcome === 'precondition_error');
  const preconditionCases = preconditionResults.length;
  const preconditionMatches = preconditionResults.filter(
    (r) => r.classification === 'precondition_match',
  ).length;
  const preconditionMismatches = preconditionCases - preconditionMatches;

  const caseMetrics = summarizeCaseCollection('rejected', results);

  // Per-issue-code and micro-averaged issue metrics across all non-precondition cases
  const issueEvalCases = results.filter((r) => r.expectedOutcome !== 'precondition_error');
  let microTp = 0;
  let microFp = 0;
  let microFn = 0;
  let microTn = 0;

  const perIssueMetrics: IssueCodeMetrics[] = [];
  for (const issueCode of MEMO_VALIDATION_ISSUE_CODES) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;

    for (const item of issueEvalCases) {
      const expectedHas = item.expectedIssueCodes.includes(issueCode);
      const observedHas = item.observedIssueCodes.includes(issueCode);
      if (expectedHas && observedHas) {
        tp += 1;
      } else if (!expectedHas && observedHas) {
        fp += 1;
      } else if (expectedHas && !observedHas) {
        fn += 1;
      } else {
        tn += 1;
      }
    }

    microTp += tp;
    microFp += fp;
    microFn += fn;
    microTn += tn;

    const base = computeBinaryClassificationMetrics(`issue:${issueCode}`, {
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      trueNegatives: tn,
    });
    perIssueMetrics.push({
      issueCode,
      ...base,
    });
  }

  const issueMicroMetrics = computeBinaryClassificationMetrics('issue_code_present', {
    truePositives: microTp,
    falsePositives: microFp,
    falseNegatives: microFn,
    trueNegatives: microTn,
  });

  const exactIssueMatchEligibleCases = issueEvalCases.length;
  const exactIssueMatchCases = issueEvalCases.filter(isExactIssueMatch).length;
  const exactIssueMatchRate =
    exactIssueMatchEligibleCases === 0 ? null : exactIssueMatchCases / exactIssueMatchEligibleCases;

  const categories: CategoryEvalSummary[] = MEMO_EVAL_CATEGORIES.map(
    (category: MemoEvalCategory) => {
      const catResults = results.filter((r) => r.category === category);
      const catPassed = catResults.filter((r) => r.passed).length;
      const catExact = catResults.filter(isExactIssueMatch).length;
      return {
        category,
        totalCases: catResults.length,
        passedCases: catPassed,
        failedCases: catResults.length - catPassed,
        exactIssueMatchCases: catExact,
        caseMetrics: summarizeCaseCollection('rejected', catResults),
        falsePositiveCaseIds: catResults
          .filter((r) => r.classification === 'false_positive')
          .map((r) => r.id),
        falseNegativeCaseIds: catResults
          .filter((r) => r.classification === 'false_negative')
          .map((r) => r.id),
        failingCaseIds: catResults.filter((r) => !r.passed).map((r) => r.id),
      };
    },
  );

  const falsePositiveCaseIds = results
    .filter((r) => r.classification === 'false_positive')
    .map((r) => r.id);
  const falseNegativeCaseIds = results
    .filter((r) => r.classification === 'false_negative')
    .map((r) => r.id);
  const failingCaseIds = results.filter((r) => !r.passed).map((r) => r.id);

  return deepFreeze({
    corpusVersion,
    totalCases,
    passedCases,
    failedCases,
    preconditionCases,
    preconditionMatches,
    preconditionMismatches,
    exactIssueMatchEligibleCases,
    exactIssueMatchCases,
    exactIssueMatchRate,
    passed: failedCases === 0,
    caseMetrics,
    issueMicroMetrics,
    perIssueMetrics,
    categories,
    falsePositiveCaseIds,
    falseNegativeCaseIds,
    failingCaseIds,
    cases: results,
  });
}

function isExactIssueMatch(result: MemoEvalCaseResult): boolean {
  return (
    result.expectedOutcome !== 'precondition_error' &&
    result.observedOutcome !== 'precondition_error' &&
    result.unexpectedIssueCodes.length === 0 &&
    result.missedExpectedIssueCodes.length === 0
  );
}

function formatRatio(value: number | null): string {
  return value === null ? 'N/A' : value.toFixed(4);
}

/**
 * Formats a deterministic, human-readable summary of a `MemoEvalReport`.
 */
export function formatMemoEvaluationSummary(report: MemoEvalReport): string {
  const lines: string[] = [
    `Nimphy AI Memo Validator Evaluation (corpus v${report.corpusVersion})`,
    `Cases: ${report.passedCases}/${report.totalCases} passed (${report.failedCases} failed) | Exact issue match: ${formatRatio(report.exactIssueMatchRate)} (${report.exactIssueMatchCases}/${report.exactIssueMatchEligibleCases} eligible)`,
    `Case-level (positive="rejected"): TP=${report.caseMetrics.truePositives} FP=${report.caseMetrics.falsePositives} FN=${report.caseMetrics.falseNegatives} TN=${report.caseMetrics.trueNegatives} P=${formatRatio(report.caseMetrics.precision)} R=${formatRatio(report.caseMetrics.recall)} F1=${formatRatio(report.caseMetrics.f1)}`,
    `Issue-code presence (micro, per (case, issueCode), positive="issue_code_present"): TP=${report.issueMicroMetrics.truePositives} FP=${report.issueMicroMetrics.falsePositives} FN=${report.issueMicroMetrics.falseNegatives} P=${formatRatio(report.issueMicroMetrics.precision)} R=${formatRatio(report.issueMicroMetrics.recall)} F1=${formatRatio(report.issueMicroMetrics.f1)}`,
    `Precondition checks: ${report.preconditionMatches}/${report.preconditionCases} matched`,
    '',
    'Categories:',
  ];

  for (const cat of report.categories) {
    lines.push(
      `  - ${cat.category}: ${cat.passedCases}/${cat.totalCases} passed (TP=${cat.caseMetrics.truePositives} FP=${cat.caseMetrics.falsePositives} FN=${cat.caseMetrics.falseNegatives} TN=${cat.caseMetrics.trueNegatives})`,
    );
  }

  lines.push('');
  lines.push('Per-issue presence metrics (per (case, issueCode)):');
  for (const issue of report.perIssueMetrics) {
    lines.push(
      `  - ${issue.issueCode}: TP=${issue.truePositives} FP=${issue.falsePositives} FN=${issue.falseNegatives} P=${formatRatio(issue.precision)} R=${formatRatio(issue.recall)} F1=${formatRatio(issue.f1)}`,
    );
  }

  if (report.failingCaseIds.length > 0) {
    lines.push('');
    lines.push(`Failing case IDs: ${report.failingCaseIds.join(', ')}`);
    lines.push('Failure diagnostics:');
    for (const failed of report.cases) {
      if (failed.passed) {
        continue;
      }
      const unexpected =
        failed.unexpectedIssueCodes.length > 0 ? failed.unexpectedIssueCodes.join(', ') : 'none';
      const missed =
        failed.missedExpectedIssueCodes.length > 0
          ? failed.missedExpectedIssueCodes.join(', ')
          : 'none';
      const expectedErrorPart = failed.expectedErrorCode
        ? ` expectedError=${failed.expectedErrorCode}`
        : '';
      const observedErrorPart = failed.observedErrorCode
        ? ` observedError=${failed.observedErrorCode}`
        : '';
      lines.push(
        `  - ${failed.id} [${failed.category}]: expected=${failed.expectedOutcome}${expectedErrorPart} observed=${failed.observedOutcome}${observedErrorPart} unexpectedIssues=[${unexpected}] missedExpectedIssues=[${missed}]`,
      );
    }
  } else {
    lines.push('');
    lines.push('Failing case IDs: none');
  }

  return lines.join('\n');
}
