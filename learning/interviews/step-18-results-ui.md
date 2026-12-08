# STEP-018 Technical Interview Preparation — Results UI

1. **How does the Results UI uphold P-01 (Deterministic core, probabilistic edge) and INV-01?**

   - All financial totals, break-even thresholds, sensitivity rankings, and exact rational traces are computed server-side in `@nimphy/calc-engine` and persisted in PostgreSQL. The React components only format integer minor-unit `Money` values via `formatMoneyDisplay` and never perform financial arithmetic or re-rank drivers.
   - Even for the SVG bar widths in `SensitivityChart`, only visual bar-length ratios (`Math.abs(delta.amountMinor) / maxAbsDeltaMinor`) are computed for layout; every displayed number is verbatim from the server DTO.

2. **Why does `/cases/[id]/runs/[runId]` verify both `getCalculationRunUseCase` and `revRow.revision.caseId === caseData.id`?**

   - `GET /api/v1/runs/{runId}` (EP-010) checks user ownership of the run, but the URL also contains `[id]` (the case ID). Without verifying that the run's `revisionId` belongs to `caseData.id`, a user could view their own run from Case A under Case B's URL. Checking `revRow.revision.caseId === caseData.id` and returning `notFound()` prevents cross-case URL confusion.

3. **Why is `?include=trace` lazy-loaded in `TraceViewer` instead of fetched on initial page render?**

   - Calculation traces contain full step-by-step rational arithmetic intermediates and per-driver scenario traces. Omitting `trace` on the initial SSR load keeps `/cases/[id]/runs/[runId]` fast and lightweight while letting users inspect the full audit trail on demand.

4. **Why must `BreakEvenCard` never show `0` units when `reachable === false`?**
   - When `unitContribution <= 0` (`ZERO_CONTRIBUTION` or `NEGATIVE_CONTRIBUTION`), break-even is mathematically undefined/unreachable. Showing `0 units` would falsely imply zero sales are needed to break even. The UI surfaces the exact `unreachableReason` and explains why no break-even point exists.
