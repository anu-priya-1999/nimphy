# STEP-021 Engineering Notes — Deterministic AI Evaluation Harness

- **Positive-class definitions:**
  - Case-level: `rejected` (`validateMemoDraftResult` returns `{ ok: false }`).
  - Issue-level: `issue_code_present` (binary presence per `(case ID, issue code)` pair across eligible validator-evaluation cases, not raw `MemoValidationIssue` occurrence counting).
  - Precondition checks: `precondition_error` cases are tracked separately (`preconditionMatches` / `preconditionCases`) and excluded from `exactIssueMatchEligibleCases`. Unexpected precondition failures fail evaluation and never count as exact issue matches.
- **Undefined-denominator policy:** `computeBinaryClassificationMetrics` returns `null` (formatted as `N/A`) for `precision` when `TP + FP === 0`, `recall` when `TP + FN === 0`, and `f1` when `2*TP + FP + FN === 0`, ensuring `NaN`, `Infinity`, and misleading `0.0000` values are never emitted. `exactIssueMatchRate` returns `null` (`N/A`) when `exactIssueMatchEligibleCases === 0`.
- **Unreachable defensive branch:** `DISCLAIMER_NOT_ACKNOWLEDGED` is unreachable through the public `validateMemoDraftResult` path because `MEMO_DRAFT_V1_SCHEMA` enforces `disclaimerAcknowledged: true` during schema validation; its zero-support metrics report `N/A`.
- **Validation & fail-closed guarantees:** `validateEvalCorpus` rejects empty corpora (`[]`), `evaluateMemoCase` validates single cases directly via `validateEvalCase`, and `scripts/run-ai-eval.mjs` (`runAiEvalCli`) exits nonzero on evaluation failure or runtime exception with compact per-case diagnostics.
- **How to add a new evaluation case:**
  1. Add a `MemoEvalCase` entry with a unique `id` to `MEMO_EVAL_CORPUS` in `packages/ai/src/eval/eval-corpus.ts`.
  2. Specify `category` from `MEMO_EVAL_CATEGORIES`, `input` (`'direct'` or `'fake_adapter'`), and `expected` (`'accepted'`, `'rejected'` with exact `issueCodes`, or `'precondition_error'`).
  3. Run `pnpm eval:ai` and `pnpm vitest run packages/ai/src/eval/memo-eval.test.ts`.
- **Offline guarantee:** Zero network calls, zero `Date.now()`, zero `Math.random()`, zero database access.
