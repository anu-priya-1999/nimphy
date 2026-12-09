# STEP-021 Implementation Record — Deterministic AI Evaluation Harness

- **Step:** STEP-021
- **Package:** `@nimphy/ai` (`packages/ai/src/eval/`)
- **Corpus Version:** `1.0.0` (32 synthetic cases across 9 categories)

---

## 1. Files Created & Modified

### Created

- `packages/ai/src/eval/types.ts` — Strongly typed evaluation model (`MemoEvalCase`, `MemoEvalInputSource`, `MemoEvalExpectedOutcome`, `MemoEvalCaseResult`, `BinaryClassificationMetrics`, `IssueCodeMetrics`, `CategoryEvalSummary`, `MemoEvalReport`).
- `packages/ai/src/eval/eval-corpus.ts` — Versioned, deeply frozen 32-case corpus (`MEMO_EVAL_CORPUS`) covering valid baselines, false-positive boundary probes, single-defect failures, multi-defect adversarial inputs, precondition contract checks, and `FakeLlmAdapter` integration.
- `packages/ai/src/eval/eval-runner.ts` — Pure, deterministic runner (`validateEvalCase`, `validateEvalCorpus`, `computeBinaryClassificationMetrics`, `evaluateMemoCase`, `runMemoEvaluation`, `formatMemoEvaluationSummary`).
- `packages/ai/src/eval/index.ts` — Public evaluation module exports.
- `packages/ai/src/eval/memo-eval.test.ts` — Focused unit & integration tests (11 tests).
- `scripts/run-ai-eval.mjs` — Offline CLI runner (`runAiEvalCli`) using `vitest/node` SSR module loading to execute `runMemoEvaluation()`, print `formatMemoEvaluationSummary()` with per-case failure diagnostics, and exit `0` on pass or `1` on failure/exception.
- `tests/run-ai-eval.test.ts` — CLI exit-code and diagnostic regression tests (3 tests).

### Modified

- `packages/ai/src/index.ts` — Re-exports the public evaluation API.
- `packages/ai/package.json` — Adds `"eval": "vitest run src/eval"`.
- `package.json` — Adds `"eval:ai": "node scripts/run-ai-eval.mjs"`.

---

## 2. Corpus Design & Discovery Notes

During initial corpus execution, the harness surfaced two exact STEP-020 behavioral facts without modifying any validator rules:

1. **Digits inside URLs (`eval-005`):** `validateMemoNumberGrounding` scans all user-visible text fields for numeric expressions without exempting URLs; therefore an `official_fact` URL containing `-1` (`#tier-1`) triggers `UNGROUNDED_NUMERIC_LITERAL`. Using a digit-free anchor (`#standard`) isolates `official_fact` URL/source grounding cleanly.
2. **Bracketed identifier boundary (`eval-018`):** Passing `fixedCosts[01]` when `context.missingEvidence` is `['fixedCosts[0]']` triggers three distinct, accurate findings: `UNGROUNDED_NUMERIC_LITERAL`, `MISSING_EVIDENCE_INCOMPLETE`, and `FABRICATED_MISSING_EVIDENCE`.

---

## 3. Audit Remediation Notes (F-01 through F-06)

1. **Undefined metric handling (F-01):** `computeBinaryClassificationMetrics` returns `null` (formatted as `N/A`) when `TP + FP === 0` (precision), `TP + FN === 0` (recall), or `2*TP + FP + FN === 0` (F1) instead of `0` / `0.0000`. F1 is computed directly from `2*TP / (2*TP + FP + FN)` so a nonzero denominator with one undefined component metric still computes `0` accurately without `NaN` or `Infinity`.
2. **Issue-code match-rate & presence semantics (F-02):** `exactIssueMatchRate` is computed over `exactIssueMatchEligibleCases` (`31` validator-evaluation cases, excluding expected `precondition_error` cases), and unexpected `precondition_error` outcomes fail evaluation and never count as exact issue matches. Issue-level metrics measure binary issue-code presence per `(case ID, issue code)` pair (32 true positives across the 31 eligible cases), not raw `MemoValidationIssue` occurrence counts.
3. **Direct `evaluateMemoCase` & empty-corpus validation (F-03, F-04):** `evaluateMemoCase` validates single-case definitions via `validateEvalCaseDefinition` before execution, and `validateEvalCorpus` rejects empty corpora (`corpus.length === 0`) with `AiContextInvalidError`.
4. **CLI failure diagnostics (F-05):** `formatMemoEvaluationSummary` emits compact deterministic per-case diagnostics (ID, category, expected/observed outcomes, unexpected/missed issue codes, observed error code), and `runAiEvalCli` exits `1` on failures or runtime exceptions.
5. **Unreachable defensive branch (F-06):** `DISCLAIMER_NOT_ACKNOWLEDGED` is unreachable through the public `validateMemoDraftResult` path because `MEMO_DRAFT_V1_SCHEMA` enforces `disclaimerAcknowledged: true` during schema validation; its zero-support metrics report `N/A`.

---

## 4. Verification

- `pnpm eval:ai`: 32/32 passed, 0 failed, `exactIssueMatchRate = 1.0000` (`31/31` eligible), `Precondition checks: 1/1 matched`, `FP = 0`, `FN = 0`, `DISCLAIMER_NOT_ACKNOWLEDGED` formatted as `P=N/A R=N/A F1=N/A`.
- `pnpm vitest run packages/ai/src/eval/memo-eval.test.ts tests/run-ai-eval.test.ts`: 14/14 passed.
