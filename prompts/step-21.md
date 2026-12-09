# STEP-021 — Deterministic AI Evaluation Harness

- **Step:** STEP-021 (Deterministic AI Evaluation Harness)
- **Status:** Implemented — Awaiting Formal Owner Review (2026-12-09)
- **Authoritative Roadmap:** `docs/architecture/17-implementation-roadmap.md`
- **Architecture References:** `docs/architecture/09-ai-architecture.md` (§7, §11), `docs/architecture/12-testing-and-ai-evaluation.md` (§9), `docs/architecture/18-architecture-decision-records.md` (ADR-007)

---

## 1. Objective

Implement a deterministic, offline evaluation harness in `@nimphy/ai` (`packages/ai/src/eval/`) that measures the public STEP-020 memo validator (`validateMemoDraftResult`) against a versioned 32-case corpus of valid, false-positive boundary, single-defect, multi-defect adversarial, and `FakeLlmAdapter` integration cases.

---

## 2. Architecture & Package Boundaries

- Implemented inside `packages/ai/src/eval/` (`@nimphy/ai`), depending solely on `@nimphy/domain` and internal `@nimphy/ai` modules (`context`, `errors`, `fake`, `prompts`, `validator`).
- Zero network I/O, model-provider calls, database access, randomness, or wall-clock timestamps.
- Exercises only the public STEP-020 `validateMemoDraftResult` contract (never private validator helpers) and never weakens validator rules to improve evaluation scores.
- Deep-clones inputs prior to execution and returns deeply frozen `MemoEvalReport` structures.

---

## 3. Evaluation Model & Metrics

- **Corpus (`MEMO_EVAL_CORPUS`, `MEMO_EVAL_CORPUS_VERSION = '1.0.0'`):** 32 cases across 9 categories (`valid_baseline`, `number_grounding`, `token_references`, `uncertainty_and_coverage`, `prohibited_language`, `external_sources`, `schema_and_contract`, `adversarial_multi_defect`, `fake_adapter_integration`).
- **Fail-Loud Corpus Validation (`validateEvalCorpus`):** Rejects duplicate case IDs, empty IDs/descriptions, unknown categories, unknown or duplicate expected issue codes, invalid expected-outcome shapes, and missing input payloads with `AiContextInvalidError`.
- **Explicit Positive-Class Semantics:**
  - Case-level binary metrics: positive class is `'rejected'` (`validateMemoDraftResult` returns `ok: false`).
  - Issue-level binary metrics (per `MemoValidationIssueCode` and micro-averaged): positive class is `'issue_code_present'`.
  - Precondition contract cases (`expectedOutcome: 'precondition_error'`) are tracked separately (`preconditionMatches` / `preconditionMismatches`) so they do not distort binary TP/FP/FN/TN counts.
  - Zero denominators and empty categories evaluate to `0` without `NaN` or `Infinity`.

---

## 4. Local & CI Execution

- **Unit & Integration Suite:** `pnpm vitest run packages/ai/src/eval/memo-eval.test.ts` (or `pnpm --filter @nimphy/ai eval`)
- **CLI Summary Runner:** `pnpm eval:ai` (`node scripts/run-ai-eval.mjs`, exiting non-zero if any case fails)

---

## 5. Known Limitations & Non-Goals

- Measures deterministic rule-validation behavior on synthetic fixtures only; does not evaluate semantic fluency, real LLM provider quality, or model-as-judge rubrics.
- No real LLM provider adapters, prompt optimization, memo API routes, persistence migrations, or UI changes.
