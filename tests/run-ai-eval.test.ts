// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  MEMO_EVAL_CORPUS,
  formatMemoEvaluationSummary,
  runMemoEvaluation,
  type MemoEvalCase,
} from '@nimphy/ai';
import { runAiEvalCli } from '../scripts/run-ai-eval.mjs';

describe('AI Evaluation CLI Runner (scripts/run-ai-eval.mjs)', () => {
  it('exits 0 and prints the summary on a passing evaluation', async () => {
    const logs: string[] = [];
    const errors: unknown[][] = [];
    const validCase = MEMO_EVAL_CORPUS[0]!;

    const exitCode = await runAiEvalCli({
      runMemoEvaluation: () => runMemoEvaluation({ corpus: [validCase] }),
      formatMemoEvaluationSummary,
      log: (msg: string) => logs.push(msg),
      errorLog: (...args: unknown[]) => errors.push(args),
    });

    expect(exitCode).toBe(0);
    expect(errors).toEqual([]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('Cases: 1/1 passed (0 failed)');
    expect(logs[0]).toContain('Failing case IDs: none');
  });

  it('exits nonzero and prints failing case ID and diagnostic reasons on failure', async () => {
    const logs: string[] = [];
    const errors: unknown[][] = [];
    const baseInvalid = JSON.parse(
      JSON.stringify(
        MEMO_EVAL_CORPUS.find((c) => c.id === 'eval-007-ungrounded-currency-and-grouped-number')!,
      ),
    ) as MemoEvalCase;

    const failingCase: MemoEvalCase = {
      ...baseInvalid,
      id: 'cli-failing-case',
      expected: {
        outcome: 'rejected',
        issueCodes: ['MEMO_SCHEMA_INVALID'],
      },
    };

    const exitCode = await runAiEvalCli({
      runMemoEvaluation: () => runMemoEvaluation({ corpus: [failingCase] }),
      formatMemoEvaluationSummary,
      log: (msg: string) => logs.push(msg),
      errorLog: (...args: unknown[]) => errors.push(args),
    });

    expect(exitCode).toBe(1);
    expect(errors).toEqual([]);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('Failing case IDs: cli-failing-case');
    expect(logs[0]).toContain('Failure diagnostics:');
    expect(logs[0]).toContain(
      'cli-failing-case [number_grounding]: expected=rejected observed=rejected unexpectedIssues=[UNGROUNDED_NUMERIC_LITERAL] missedExpectedIssues=[MEMO_SCHEMA_INVALID]',
    );
  });

  it('exits nonzero and does not convert runtime exceptions to success', async () => {
    const logs: string[] = [];
    const errors: unknown[][] = [];

    const exitCode = await runAiEvalCli({
      runMemoEvaluation: async () => {
        throw new Error('simulated evaluation crash');
      },
      formatMemoEvaluationSummary,
      log: (msg: string) => logs.push(msg),
      errorLog: (...args: unknown[]) => errors.push(args),
    });

    expect(exitCode).toBe(1);
    expect(logs).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.[0]).toBe('AI evaluation harness failed:');
  });
});
