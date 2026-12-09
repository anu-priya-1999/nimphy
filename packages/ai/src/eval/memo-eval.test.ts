import { describe, expect, it } from 'vitest';
import { AiContextInvalidError } from '../errors/ai-error';
import {
  MEMO_EVAL_CATEGORIES,
  MEMO_EVAL_CORPUS,
  MEMO_EVAL_CORPUS_VERSION,
  computeBinaryClassificationMetrics,
  evaluateMemoCase,
  formatMemoEvaluationSummary,
  runMemoEvaluation,
  validateEvalCase,
  validateEvalCorpus,
  type MemoEvalCase,
} from './index';

function cloneCase(evalCase: MemoEvalCase): MemoEvalCase {
  return JSON.parse(JSON.stringify(evalCase)) as MemoEvalCase;
}

describe('Deterministic AI Evaluation Harness', () => {
  it('evaluates the full versioned corpus deterministically with zero failures', async () => {
    const report = await runMemoEvaluation();

    expect(report.corpusVersion).toBe(MEMO_EVAL_CORPUS_VERSION);
    expect(report.totalCases).toBe(MEMO_EVAL_CORPUS.length);
    expect(report.totalCases).toBeGreaterThanOrEqual(30);
    expect(report.passedCases).toBe(report.totalCases);
    expect(report.failedCases).toBe(0);
    expect(report.passed).toBe(true);
    expect(report.exactIssueMatchRate).toBe(1);
    expect(report.falsePositiveCaseIds).toEqual([]);
    expect(report.falseNegativeCaseIds).toEqual([]);
    expect(report.failingCaseIds).toEqual([]);

    expect(report.caseMetrics.positiveClass).toBe('rejected');
    expect(report.caseMetrics.falsePositives).toBe(0);
    expect(report.caseMetrics.falseNegatives).toBe(0);
    expect(report.caseMetrics.precision).toBe(1);
    expect(report.caseMetrics.recall).toBe(1);
    expect(report.caseMetrics.f1).toBe(1);

    expect(report.issueMicroMetrics.positiveClass).toBe('issue_code_present');
    expect(report.issueMicroMetrics.precision).toBe(1);
    expect(report.issueMicroMetrics.recall).toBe(1);
    expect(report.issueMicroMetrics.f1).toBe(1);

    expect(report.preconditionCases).toBe(1);
    expect(report.preconditionMatches).toBe(1);
    expect(report.preconditionMismatches).toBe(0);
    expect(report.exactIssueMatchEligibleCases).toBe(report.totalCases - report.preconditionCases);
    expect(report.exactIssueMatchCases).toBe(report.exactIssueMatchEligibleCases);

    const disclaimerMetric = report.perIssueMetrics.find(
      (m) => m.issueCode === 'DISCLAIMER_NOT_ACKNOWLEDGED',
    );
    expect(disclaimerMetric).toBeDefined();
    expect(disclaimerMetric?.support).toBe(0);
    expect(disclaimerMetric?.predictedPositive).toBe(0);
    expect(disclaimerMetric?.precision).toBeNull();
    expect(disclaimerMetric?.recall).toBeNull();
    expect(disclaimerMetric?.f1).toBeNull();

    const summary = formatMemoEvaluationSummary(report);
    expect(summary).toContain('DISCLAIMER_NOT_ACKNOWLEDGED: TP=0 FP=0 FN=0 P=N/A R=N/A F1=N/A');
    expect(summary).not.toContain('DISCLAIMER_NOT_ACKNOWLEDGED: TP=0 FP=0 FN=0 P=0.0000');
  });

  it('produces identical, stably ordered reports across repeated runs', async () => {
    const first = await runMemoEvaluation();
    const second = await runMemoEvaluation();

    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(first.categories.map((c) => c.category)).toEqual([...MEMO_EVAL_CATEGORIES]);
  });

  it('correctly evaluates a single valid case and a single invalid case', async () => {
    const validCase = MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-001-valid-all-sections');
    const invalidCase = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-007-ungrounded-currency-and-grouped-number',
    );
    expect(validCase).toBeDefined();
    expect(invalidCase).toBeDefined();

    const validResult = await evaluateMemoCase(validCase!);
    expect(validResult.passed).toBe(true);
    expect(validResult.observedOutcome).toBe('accepted');
    expect(validResult.classification).toBe('true_negative');
    expect(validResult.observedIssueCodes).toEqual([]);

    const invalidResult = await evaluateMemoCase(invalidCase!);
    expect(invalidResult.passed).toBe(true);
    expect(invalidResult.observedOutcome).toBe('rejected');
    expect(invalidResult.classification).toBe('true_positive');
    expect(invalidResult.matchedExpectedIssueCodes).toEqual(['UNGROUNDED_NUMERIC_LITERAL']);
    expect(invalidResult.unexpectedIssueCodes).toEqual([]);
    expect(invalidResult.missedExpectedIssueCodes).toEqual([]);
  });

  it('keeps legitimate boundary memos accepted (false-positive probes)', async () => {
    const editorialCount = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-006-valid-editorial-3-scenarios-punctuation',
    );
    const caveatModal = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-021-harmless-caveat-and-modal-will',
    );
    expect(editorialCount).toBeDefined();
    expect(caveatModal).toBeDefined();

    const res1 = await evaluateMemoCase(editorialCount!);
    const res2 = await evaluateMemoCase(caveatModal!);
    expect(res1.passed).toBe(true);
    expect(res1.observedOutcome).toBe('accepted');
    expect(res2.passed).toBe(true);
    expect(res2.observedOutcome).toBe('accepted');
  });

  it('evaluates multi-defect adversarial and FakeLlmAdapter integration cases', async () => {
    const multiDefect = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-030-adversarial-multi-layer-defects',
    );
    const fakeValid = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-031-fake-adapter-deterministic-valid',
    );
    const fakeRejected = MEMO_EVAL_CORPUS.find(
      (c) => c.id === 'eval-032-fake-adapter-fixed-response-rejected',
    );

    const multiRes = await evaluateMemoCase(multiDefect!);
    expect(multiRes.passed).toBe(true);
    expect(multiRes.matchedExpectedIssueCodes).toEqual([
      'UNGROUNDED_NUMERIC_LITERAL',
      'PROHIBITED_LANGUAGE',
      'MISSING_UNCERTAINTY_COVERAGE',
      'UNSUPPORTED_EXTERNAL_URL',
      'UNSUPPORTED_EXTERNAL_SOURCE',
    ]);

    const fakeValidRes = await evaluateMemoCase(fakeValid!);
    expect(fakeValidRes.passed).toBe(true);
    expect(fakeValidRes.observedOutcome).toBe('accepted');

    const fakeRejectedRes = await evaluateMemoCase(fakeRejected!);
    expect(fakeRejectedRes.passed).toBe(true);
    expect(fakeRejectedRes.observedOutcome).toBe('rejected');
    expect(fakeRejectedRes.matchedExpectedIssueCodes).toEqual([
      'UNGROUNDED_NUMERIC_LITERAL',
      'PROHIBITED_LANGUAGE',
    ]);
  });

  it('classifies false positives, false negatives, and partial issue-code mismatches accurately', async () => {
    const baseValid = cloneCase(
      MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-001-valid-all-sections')!,
    );
    const baseInvalid = cloneCase(
      MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-007-ungrounded-currency-and-grouped-number')!,
    );
    const baseMulti = cloneCase(
      MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-030-adversarial-multi-layer-defects')!,
    );

    // False positive: expected accepted, validator rejects
    const fpCase: MemoEvalCase = {
      ...baseInvalid,
      id: 'synthetic-fp',
      expected: { outcome: 'accepted' },
    };

    // False negative: expected rejected, validator accepts
    const fnCase: MemoEvalCase = {
      ...baseValid,
      id: 'synthetic-fn',
      expected: { outcome: 'rejected', issueCodes: ['PROHIBITED_LANGUAGE'] },
    };

    // Exact issue mismatch: both rejected, but expected only 1 of 5 issues and missed another
    const mismatchCase: MemoEvalCase = {
      ...baseMulti,
      id: 'synthetic-issue-mismatch',
      expected: {
        outcome: 'rejected',
        issueCodes: ['UNGROUNDED_NUMERIC_LITERAL', 'MEMO_SCHEMA_INVALID'],
      },
    };

    const report = await runMemoEvaluation({
      corpus: [fpCase, fnCase, mismatchCase],
      corpusVersion: 'test-1.0.0',
    });

    expect(report.passed).toBe(false);
    expect(report.totalCases).toBe(3);
    expect(report.passedCases).toBe(0);
    expect(report.failedCases).toBe(3);
    expect(report.falsePositiveCaseIds).toEqual(['synthetic-fp']);
    expect(report.falseNegativeCaseIds).toEqual(['synthetic-fn']);
    expect(report.failingCaseIds).toEqual([
      'synthetic-fp',
      'synthetic-fn',
      'synthetic-issue-mismatch',
    ]);

    expect(report.caseMetrics.truePositives).toBe(1);
    expect(report.caseMetrics.falsePositives).toBe(1);
    expect(report.caseMetrics.falseNegatives).toBe(1);
    expect(report.caseMetrics.trueNegatives).toBe(0);
    expect(report.caseMetrics.precision).toBe(0.5);
    expect(report.caseMetrics.recall).toBe(0.5);
    expect(report.caseMetrics.f1).toBe(0.5);

    const mismatchResult = report.cases.find((c) => c.id === 'synthetic-issue-mismatch')!;
    expect(mismatchResult.passed).toBe(false);
    expect(mismatchResult.classification).toBe('true_positive');
    expect(mismatchResult.matchedExpectedIssueCodes).toEqual(['UNGROUNDED_NUMERIC_LITERAL']);
    expect(mismatchResult.missedExpectedIssueCodes).toEqual(['MEMO_SCHEMA_INVALID']);
    expect(mismatchResult.unexpectedIssueCodes).toEqual([
      'PROHIBITED_LANGUAGE',
      'MISSING_UNCERTAINTY_COVERAGE',
      'UNSUPPORTED_EXTERNAL_URL',
      'UNSUPPORTED_EXTERNAL_SOURCE',
    ]);
  });

  it('handles undefined metrics as null/N/A and formats empty categories without NaN/Infinity', async () => {
    const validCase = cloneCase(MEMO_EVAL_CORPUS[0]!);
    const singleReport = await runMemoEvaluation({
      corpus: [validCase],
      corpusVersion: 'single-1.0.0',
    });

    expect(singleReport.totalCases).toBe(1);
    expect(singleReport.passedCases).toBe(1);
    expect(singleReport.passed).toBe(true);
    expect(singleReport.exactIssueMatchEligibleCases).toBe(1);
    expect(singleReport.exactIssueMatchCases).toBe(1);
    expect(singleReport.exactIssueMatchRate).toBe(1);
    expect(singleReport.caseMetrics.precision).toBeNull();
    expect(singleReport.caseMetrics.recall).toBeNull();
    expect(singleReport.caseMetrics.f1).toBeNull();
    expect(singleReport.categories.length).toBe(MEMO_EVAL_CATEGORIES.length);

    for (const cat of singleReport.categories) {
      if (cat.totalCases === 0) {
        expect(cat.caseMetrics.precision).toBeNull();
        expect(cat.caseMetrics.recall).toBeNull();
        expect(cat.caseMetrics.f1).toBeNull();
      }
    }

    // No predictions and no positive examples -> P=null, R=null, F1=null
    const noPredNoPos = computeBinaryClassificationMetrics('rejected', {
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 0,
      trueNegatives: 5,
    });
    expect(noPredNoPos.precision).toBeNull();
    expect(noPredNoPos.recall).toBeNull();
    expect(noPredNoPos.f1).toBeNull();

    // No predictions but positive examples -> P=null, R=0, F1=0 (2TP+FP+FN > 0)
    const noPredWithPos = computeBinaryClassificationMetrics('rejected', {
      truePositives: 0,
      falsePositives: 0,
      falseNegatives: 2,
      trueNegatives: 3,
    });
    expect(noPredWithPos.precision).toBeNull();
    expect(noPredWithPos.recall).toBe(0);
    expect(noPredWithPos.f1).toBe(0);

    // Predictions but no positive examples -> P=0, R=null, F1=0 (2TP+FP+FN > 0)
    const predWithNoPos = computeBinaryClassificationMetrics('rejected', {
      truePositives: 0,
      falsePositives: 3,
      falseNegatives: 0,
      trueNegatives: 2,
    });
    expect(predWithNoPos.precision).toBe(0);
    expect(predWithNoPos.recall).toBeNull();
    expect(predWithNoPos.f1).toBe(0);

    const summary = formatMemoEvaluationSummary(singleReport);
    expect(summary).toContain('P=N/A R=N/A F1=N/A');
    expect(summary).not.toContain('NaN');
    expect(summary).not.toContain('Infinity');
  });

  it('excludes precondition checks from exact issue match rate and fails on unexpected precondition errors', async () => {
    const validCase = cloneCase(MEMO_EVAL_CORPUS[0]!);
    const invalidCase = cloneCase(
      MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-007-ungrounded-currency-and-grouped-number')!,
    );
    const precondCase = cloneCase(
      MEMO_EVAL_CORPUS.find((c) => c.expected.outcome === 'precondition_error')!,
    );

    // 1. Precondition-only corpus -> 0 eligible cases, exactIssueMatchRate = null -> N/A
    const precondOnlyReport = await runMemoEvaluation({ corpus: [precondCase] });
    expect(precondOnlyReport.passed).toBe(true);
    expect(precondOnlyReport.preconditionCases).toBe(1);
    expect(precondOnlyReport.preconditionMatches).toBe(1);
    expect(precondOnlyReport.preconditionMismatches).toBe(0);
    expect(precondOnlyReport.exactIssueMatchEligibleCases).toBe(0);
    expect(precondOnlyReport.exactIssueMatchCases).toBe(0);
    expect(precondOnlyReport.exactIssueMatchRate).toBeNull();
    expect(formatMemoEvaluationSummary(precondOnlyReport)).toContain(
      'Exact issue match: N/A (0/0 eligible)',
    );

    // 2. Unexpected precondition error on an accepted case must fail and not count as exact match
    const unexpectedPrecondAccepted: MemoEvalCase = {
      ...validCase,
      id: 'unexpected-precond-accepted',
      input:
        validCase.input.kind === 'direct'
          ? { ...validCase.input, promptId: 'unknown_prompt_id' }
          : validCase.input,
    };
    const acceptedPrecondReport = await runMemoEvaluation({
      corpus: [unexpectedPrecondAccepted],
    });
    expect(acceptedPrecondReport.passed).toBe(false);
    expect(acceptedPrecondReport.exactIssueMatchEligibleCases).toBe(1);
    expect(acceptedPrecondReport.exactIssueMatchCases).toBe(0);
    expect(acceptedPrecondReport.exactIssueMatchRate).toBe(0);
    expect(acceptedPrecondReport.cases[0]?.observedOutcome).toBe('precondition_error');
    expect(acceptedPrecondReport.cases[0]?.observedErrorCode).toBe('AI_PROMPT_INVALID');
    expect(acceptedPrecondReport.cases[0]?.classification).toBe('false_positive');

    // 3. Unexpected precondition error on a rejected case must fail and not count as exact match
    const unexpectedPrecondRejected: MemoEvalCase = {
      ...invalidCase,
      id: 'unexpected-precond-rejected',
      input:
        invalidCase.input.kind === 'direct'
          ? { ...invalidCase.input, promptId: 'unknown_prompt_id' }
          : invalidCase.input,
    };
    const rejectedPrecondReport = await runMemoEvaluation({
      corpus: [unexpectedPrecondRejected],
    });
    expect(rejectedPrecondReport.passed).toBe(false);
    expect(rejectedPrecondReport.exactIssueMatchEligibleCases).toBe(1);
    expect(rejectedPrecondReport.exactIssueMatchCases).toBe(0);
    expect(rejectedPrecondReport.exactIssueMatchRate).toBe(0);
    expect(rejectedPrecondReport.cases[0]?.observedOutcome).toBe('precondition_error');
    expect(rejectedPrecondReport.cases[0]?.classification).toBe('false_negative');

    // 4. Mismatched precondition error code fails precondition check
    const mismatchedPrecond: MemoEvalCase = {
      ...precondCase,
      id: 'mismatched-precond-code',
      expected: { outcome: 'precondition_error', errorCode: 'AI_CONTEXT_INVALID' },
    };
    const mismatchReport = await runMemoEvaluation({ corpus: [mismatchedPrecond] });
    expect(mismatchReport.passed).toBe(false);
    expect(mismatchReport.preconditionCases).toBe(1);
    expect(mismatchReport.preconditionMatches).toBe(0);
    expect(mismatchReport.preconditionMismatches).toBe(1);
    expect(mismatchReport.cases[0]?.classification).toBe('precondition_mismatch');
    expect(mismatchReport.cases[0]?.observedErrorCode).toBe('AI_PROMPT_INVALID');

    const failureSummary = formatMemoEvaluationSummary(mismatchReport);
    expect(failureSummary).toContain('Failure diagnostics:');
    expect(failureSummary).toContain(
      'mismatched-precond-code [schema_and_contract]: expected=precondition_error expectedError=AI_CONTEXT_INVALID observed=precondition_error observedError=AI_PROMPT_INVALID',
    );
  });

  it('rejects empty corpora and validates direct evaluateMemoCase calls', async () => {
    const validCase = cloneCase(MEMO_EVAL_CORPUS[0]!);

    expect(() => validateEvalCorpus([])).toThrow(AiContextInvalidError);
    await expect(runMemoEvaluation({ corpus: [] })).rejects.toThrow(AiContextInvalidError);

    expect(() => validateEvalCase(validCase)).not.toThrow();

    const malformedCases: unknown[] = [
      null,
      { ...validCase, id: ' ' },
      { ...validCase, description: '' },
      { ...validCase, category: 'bad_category' },
      { ...validCase, tags: [123] },
      { ...validCase, input: { kind: 'direct', contextInput: {} } },
      { ...validCase, expected: { outcome: 'maybe' } },
      { ...validCase, expected: { outcome: 'rejected', issueCodes: [] } },
      { ...validCase, expected: { outcome: 'rejected', issueCodes: ['UNKNOWN_FAKE_CODE'] } },
      {
        ...validCase,
        expected: {
          outcome: 'rejected',
          issueCodes: ['PROHIBITED_LANGUAGE', 'PROHIBITED_LANGUAGE'],
        },
      },
      {
        ...validCase,
        expected: { outcome: 'accepted', issueCodes: ['PROHIBITED_LANGUAGE'] },
      },
      {
        ...validCase,
        expected: { outcome: 'accepted', errorCode: 'AI_PROMPT_INVALID' },
      },
      {
        ...validCase,
        expected: { outcome: 'precondition_error', errorCode: 'UNKNOWN_ERR' },
      },
    ];

    for (const malformed of malformedCases) {
      await expect(evaluateMemoCase(malformed as MemoEvalCase)).rejects.toThrow(
        AiContextInvalidError,
      );
      await expect(
        runMemoEvaluation({ corpus: [validCase, malformed as MemoEvalCase] }),
      ).rejects.toThrow(AiContextInvalidError);
    }
  });

  it('fails loudly on duplicate case IDs and malformed evaluation definitions', async () => {
    const validCase = cloneCase(MEMO_EVAL_CORPUS[0]!);

    expect(() => validateEvalCorpus([validCase, { ...validCase }])).toThrow(AiContextInvalidError);

    expect(() =>
      validateEvalCorpus([
        {
          ...validCase,
          id: '   ',
        },
      ]),
    ).toThrow(AiContextInvalidError);

    expect(() =>
      validateEvalCorpus([
        {
          ...validCase,
          category: 'nonexistent_category' as MemoEvalCase['category'],
        },
      ]),
    ).toThrow(AiContextInvalidError);

    expect(() =>
      validateEvalCorpus([
        {
          ...validCase,
          expected: {
            outcome: 'rejected',
            issueCodes: ['UNKNOWN_FAKE_CODE' as never],
          },
        },
      ]),
    ).toThrow(AiContextInvalidError);

    expect(() =>
      validateEvalCorpus([
        {
          ...validCase,
          expected: {
            outcome: 'rejected',
            issueCodes: [],
          },
        },
      ]),
    ).toThrow(AiContextInvalidError);

    expect(() =>
      validateEvalCorpus([
        {
          ...validCase,
          expected: {
            outcome: 'accepted',
            issueCodes: ['PROHIBITED_LANGUAGE'],
          } as unknown as MemoEvalCase['expected'],
        },
      ]),
    ).toThrow(AiContextInvalidError);

    await expect(runMemoEvaluation({ corpus: [validCase, { ...validCase }] })).rejects.toThrow(
      AiContextInvalidError,
    );
  });

  it('does not mutate input fixtures and returns deeply frozen report structures', async () => {
    const inputCase = cloneCase(MEMO_EVAL_CORPUS[0]!);
    const snapshotBefore = JSON.stringify(inputCase);

    const report = await runMemoEvaluation({ corpus: [inputCase] });

    expect(JSON.stringify(inputCase)).toBe(snapshotBefore);
    expect(Object.isFrozen(MEMO_EVAL_CORPUS)).toBe(true);
    expect(Object.isFrozen(report)).toBe(true);
    expect(Object.isFrozen(report.cases)).toBe(true);
    expect(Object.isFrozen(report.cases[0])).toBe(true);

    const summary = formatMemoEvaluationSummary(report);
    expect(summary).toContain('Nimphy AI Memo Validator Evaluation');
    expect(summary).toContain('Failing case IDs: none');
  });
});
