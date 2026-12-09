# STEP-021 Technical Interview Preparation — Deterministic AI Evaluation Harness

1. **Why separate case-level metrics (`rejected` positive class) from issue-level metrics (`issue_code_present` positive class) and precondition checks?**
   Collapsing them into one score hides whether a validator caught a defect for the _right_ reason or missed an extra defect in a multi-defect draft. Separating case-level TP/FP/FN/TN from per-issue-code precision/recall/F1 and precondition contract checks (`AI_PROMPT_INVALID`) keeps every confusion matrix mathematically well-defined.

2. **Why store `ModelContextInput` instead of pre-built `NumberTokenRegistry` instances in `MEMO_EVAL_CORPUS`?**
   `NumberTokenRegistry` is a stateful request-scoped object. Storing pure `ModelContextInput` data and calling `buildModelContext(deepClone(contextInput))` per evaluation guarantees zero shared state and zero fixture mutation across repeated runs.

3. **How does the harness prevent misleadingly good metrics from broken evaluation definitions?**
   `validateEvalCorpus` fails closed with `AiContextInvalidError` on empty corpora (`corpus.length === 0`), duplicate case IDs, empty IDs/descriptions, unknown categories, unknown or duplicate expected `MemoValidationIssueCode`s, `accepted` cases with expected issue codes or error codes, or `rejected` cases with empty issue-code lists. `evaluateMemoCase` also runs the same single-case validation directly so malformed cases cannot pass when called outside `runMemoEvaluation`.

4. **Why do zero-support metrics like `DISCLAIMER_NOT_ACKNOWLEDGED` report `N/A` instead of `0.0000`?**
   When `TP + FP === 0`, `TP + FN === 0`, or `2*TP + FP + FN === 0`, precision, recall, and F1 are mathematically undefined (`null`), not `0`. Reporting `0.0000` would falsely imply detection failure when no positive or predicted examples exist; `DISCLAIMER_NOT_ACKNOWLEDGED` is an unreachable defensive branch under canonical `MEMO_DRAFT_V1_SCHEMA` (`disclaimerAcknowledged: true` is enforced at schema validation), so `N/A` accurately reflects zero support.

5. **What does a 1.0000 F1 on this corpus establish — and what does it NOT establish?**
   It establishes that the deterministic STEP-020 validator enforces its documented schema, number-grounding, token-reference, coverage, prohibited-language, and external-source rules consistently without regressions on the 32 synthetic cases (`31` eligible validator cases + `1` precondition contract check). It does **not** establish semantic fluency, real LLM provider quality, or coverage of non-English / implicit metaphors.
