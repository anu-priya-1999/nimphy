# STEP-020 Technical Interview Preparation — Deterministic Memo Validator

1. **Why is the validator deterministic and LLM-free instead of using an "LLM-as-a-judge" for grounding or policy?**

   - An LLM judge is probabilistic, adds latency and cost, and can be fooled by the same prompt-injection or formatting tricks as the generator. Deterministic rules over symbolic `{{N:...}}` tokens, JSON Schema, normalized lexical patterns, and allowlisted `SanitizedModelContext` fields guarantee reproducible, fail-closed enforcement with zero network/clock/randomness dependencies.

2. **How does symbolic token grounding (`{{N:...}}`) prevent numeric hallucination and currency conversion?**

   - The context builder registers every engine-computed number into a request-scoped, frozen `NumberTokenRegistry`. The validator masks only tokens that exist in that registry and rejects any remaining numeric literals (integers, decimals, grouped thousands, percentages, currencies, dates, ranges, Unicode digits). Even if the model writes `{{N:scenario.base.netContribution}} ($2,747.00)`, the unmasked `$2,747.00` triggers `UNGROUNDED_NUMERIC_LITERAL`. Final rendering substitutes canonical values directly from the registry.

3. **Why does `missingEvidenceNotes` mask `context.missingEvidence` identifiers, and how do you prevent abuse?**

   - Real context field identifiers such as `fixedCosts[0]` contain digits. Masking exact `context.missingEvidence` identifiers with identifier-boundary regexes **only** inside `missingEvidenceNotes` avoids false positives on `fixedCosts[0]` without opening a loophole for numeric literals in `summary`, `sections`, `uncertainties`, or `questionsToInvestigate`, and without allowing arbitrary numbers in `missingEvidenceNotes`.

4. **How does the prohibited-language scanner handle caveats like `"not guaranteed"` without letting cross-sentence tricks slip through?**

   - `normalizeForPolicyScan` applies NFKC normalization, strips zero-width/soft-hyphen characters (`\u200B-\u200D`, `\uFEFF`, `\u00AD`), and collapses whitespace. Negation/caveat detection scans backward from the match only up to the nearest clause boundary (`[.;!?—:]`), so `"This is not a failure; it is guaranteed to earn money"` still fails.

5. **What are the explicit limits of the prohibited-language and external-source checks?**
   - Lexical/phrase rules in English cannot catch every implicit metaphor or non-English promise. Similarly, external-source grounding normalizes text (`NFKC`, zero-width/soft-hyphen stripping), hardens URL canonicalization (rejecting credentials and preserving fragments/query strings for exact matching against `official_fact` URLs), and checks named attributions by exact normalized identity against `context.ruleRef.packKey`. Because STEP-019 `SanitizedEvidenceSummary` provides free-text summaries without a dedicated structured publisher field, named external sources not matching `ruleRef.packKey` fail closed; this is deterministic source identity checking, not semantic claim verification against external web pages.
