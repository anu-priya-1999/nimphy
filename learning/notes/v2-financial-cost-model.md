# Learning Note: Version 2 Financial Cost Model & Engine `0.2.0`

## 1. Why v2 Was Needed

In `inputsSchemaVersion: 1`, `unitProductionCost` was captured in the UI and stored on `case_revisions`, but:

- It was ambiguous whether `unitProductionCost` meant a replacement for the Rule Pack's platform print/delivery cost or an extra per-unit expense on top of it.
- `apps/web/lib/calculations/use-cases.ts` did not pass `unitProductionCost` into `@nimphy/calc-engine`, so user-entered per-unit costs were ignored during calculation.

Version 2 (`inputsSchemaVersion: 2`) resolves this ambiguity by separating per-unit and fixed costs into four explicit categories.

---

## 2. The Four Cost Categories

| Category                         | Schema Field (v2)                 | Source                        | Affected by `costVariancePercent`?         | Included in Per-Unit Variable Cost? |
| -------------------------------- | --------------------------------- | ----------------------------- | ------------------------------------------ | ----------------------------------- |
| **Rule Pack Platform Cost**      | _(derived from active Rule Pack)_ | `printCost` or `deliveryCost` | Yes (when used as effective platform cost) | Yes (unless overridden)             |
| **Platform Cost Override**       | `platformCostOverride` (optional) | User input                    | Yes (replaces Rule Pack cost)              | Yes (replaces Rule Pack cost)       |
| **Additional Per-Unit Expenses** | `additionalUnitCosts[]`           | User input                    | **No**                                     | Yes (additive)                      |
| **Fixed Expenses**               | `fixedCosts[]`                    | User input                    | **No**                                     | **No** (break-even only)            |

---

## 3. Calculation Formulas (`@nimphy/calc-engine` `0.2.0`)

All arithmetic uses exact `BigInt` `Rational` values and Rule Pack rounding rules (`per_unit` vs `per_total`, `rounding.mode`):

1. **Effective Platform Cost:**
   $$\text{effectivePlatformCost} = \begin{cases} \text{platformCostOverride} & \text{if supplied} \\ \text{rulePackPlatformCost} & \text{otherwise} \end{cases}$$
2. **Varied Platform Cost:**
   $$\text{variedPlatformCost} = \text{effectivePlatformCost} \times \frac{100 + \text{costVariancePercent}}{100}$$
3. **Total Variable Cost per Unit:**
   $$\text{totalVariableCostPerUnit} = \text{variedPlatformCost} + \sum_{i} \text{additionalUnitCosts}[i]$$
4. **Unit Contribution:**
   $$\text{unitContribution} = \text{grossRoyaltyPerUnit} - \text{totalVariableCostPerUnit}$$
5. **Break-Even Units:**
   $$Q_{\text{be}} = \left\lceil \frac{\sum_j \text{fixedCosts}[j]}{\text{unitContribution}} \right\rceil \quad (\text{when } \text{unitContribution} > 0)$$

---

## 4. Practical Examples: Preventing Double Counting

### Example A: Printer Quote Override vs. Rule Pack Cost

- **Scenario:** A 200-page paperback has a Rule Pack print cost of `\$3.25` (`325` cents). The author gets an offset printer quote of `\$2.80` (`280` cents) and enters it as `platformCostOverride`.
- **Double-Counting Bug (Avoided):** Adding `325 + 280 = 605` cents would charge the author for printing twice.
- **v2 Behavior:** `platformCostOverride` (`280`) **replaces** `325`. The trace records `effectivePlatformCostSource: "override"`, `rulePackPlatformCostDecimalString: "325"`, and `effectivePlatformCostDecimalString: "280"`.

### Example B: Fulfillment Fee + Cost Variance

- **Scenario:** Using the `280` cent override, the author adds a `\$1.50` (`150` cents) fulfillment fee in `additionalUnitCosts` and tests a `+20%` `costVariancePercent` stress scenario.
- **Double-Counting / Over-Variance Bug (Avoided):** Applying `+20%` to `(280 + 150)` would inflate the fixed-rate fulfillment fee to `180` cents (`696` total instead of `486`).
- **v2 Behavior:** Variance applies **only** to `effectivePlatformCost`: `280 * 1.20 = 336` cents, plus unvaried `150` cents = `486` cents per unit.

### Example C: Fixed Editing Cost vs. Per-Unit Cost

- **Scenario:** Editing costs `\$900.00` (`90000` cents) in `fixedCosts`.
- **Double-Counting Bug (Avoided):** Adding `fixedCosts` into per-unit variable cost would charge `\$900` on every single book sold.
- **v2 Behavior:** `fixedCosts` is excluded from `totalVariableCostPerUnit` and used solely as the numerator in `calculateBreakEven`.

---

## 5. Backward Compatibility & Evidence Integrity

- **v1 → v2 Calculation Adapter (`resolveCalculationCostInputs`):** For `inputsSchemaVersion: 1`, legacy `unitProductionCost` maps to `platformCostOverrideMinor` and `additionalUnitCosts` defaults to `[]`. Historical `case_revisions` and `0.1.0` `calculation_runs` are never mutated.
- **v1 → v2 Form Adapter (`createInitialCaseInputsState`):** Opening a v1 revision pre-populates `platformCostOverride` (preserving amount, currency, provenance, and `evidenceRefs`). Saving creates a new `inputsSchemaVersion: 2` revision.
- **Evidence Compatibility:** Both `app/cases/[id]/inputs/page.tsx` and `app/cases/[id]/evidence/page.tsx` pass `inputsSchemaVersion` from `getRevisionUseCase`. `CaseEvidenceView` validates against `initialRevision.inputsSchemaVersion` so v1 revisions continue to use `unitProductionCost` while v2 revisions use `platformCostOverride` and `additionalUnitCosts[i]`.
- **Row Removal Safety:** `additionalUnitCosts` rows in `CaseInputsForm` are keyed by stable `clientId` (`auc-1`, `auc-2`, ...) carrying each row's `baselineAmountMinor`, `baselineCurrency`, and `evidenceRefs`. Removing row 0 never transfers its `evidenceRefs` to row 1.

---

## 6. Persisted Revision Runtime Validation & Data-Integrity Boundary

### Why TypeScript Type Assertions Are Not Enough for PostgreSQL `jsonb`

PostgreSQL `jsonb` columns (`case_revisions.inputs`) are untyped at runtime from TypeScript's perspective. A compile-time assertion such as `revision.inputs as unknown as ValidatedCaseInputsDto` is completely erased in the emitted JavaScript: it performs zero runtime checks and silently trusts whatever JSON structure is returned by the database driver. If a row was written by a buggy migration, manual SQL edit, or schema drift, unvalidated properties would flow directly into `computeMissingEvidenceFields`, Rule Pack selection, and `@nimphy/calc-engine`.

### Application-Boundary Validation & Execution Order

In `apps/web/lib/calculations/use-cases.ts`, `validatePersistedRevisionInputs` calls `validateSaveRevisionBodyResult({ inputsSchemaVersion: revision.inputsSchemaVersion, inputs: revision.inputs })` immediately after `caseRepo.getRevision` (and in `getCalculationRunUseCase` after `caseRepo.getRevisionByIdForUser`). This runs **before**:

- Accessing nested input properties (`listPrice`, `scenarios`, `marketplace`, `format`)
- Checking the calculation-time `listPrice` equality invariant
- Computing `missingEvidence`
- Performing idempotency lookups (`findRunByRequestIdentity`)
- Selecting or pinning Rule Packs (`getPinnedRulePackId`, `findRulePacksByCriteria`, `selectRulePack`)
- Invoking `@nimphy/calc-engine`

### Authoritative Schema-Version Dispatch & Mismatch Detection

- `validateSaveRevisionBodyResult` treats `revision.inputsSchemaVersion` as authoritative: only `1` and `2` are accepted; any other version (e.g., `3`, `0`) fails validation.
- Strict unknown-key checks (`V1_ALLOWED_INPUT_KEYS` vs `V2_ALLOWED_INPUT_KEYS`) reject v1 revisions containing v2-only fields (`platformCostOverride`, `additionalUnitCosts`) and reject v2 revisions containing legacy v1-only fields (`unitProductionCost`).
- `resolveCalculationCostInputs` accepts the validated `ValidatedSaveRevisionInput` discriminated union and dispatches strictly on `validatedRevision.inputsSchemaVersion === 2` vs `=== 1`, removing any JSON-field-presence fallback (`'additionalUnitCosts' in inputs`).

### Internal Data-Integrity Error Classification

Invalid persisted revision data is an internal data-integrity failure rather than a client request validation error (`422 ERR-VAL-001`). Accordingly, `validatePersistedRevisionInputs` throws `ApiProblemError('ERR-SYS-001', 'Persisted revision inputs failed schema validation')`, which `mapErrorToResponse` maps to HTTP `500` with `code: 'ERR-SYS-001'`, `title: 'Unexpected error'`, and the request's `correlationId` (in both body and `x-correlation-id` header) without exposing raw `inputs` contents, field-level DB values, or internal database details.

### Preserving v1 and v2 Compatibility

- Valid `inputsSchemaVersion: 1` revisions continue to pass validation, map legacy `unitProductionCost` to `platformCostOverrideMinor` with `additionalUnitCosts: []`, and produce identical calculation results and traces.
- Valid `inputsSchemaVersion: 2` revisions continue to pass validation and consume `platformCostOverride` and `additionalUnitCosts` directly.
