import { CalcBudgetExceededError } from '../errors/calc-error';
import { BudgetedRationalContext, EVALUATOR_BUDGET_LIMITS } from './rational-budget';
import type { V2BatchResult, V2BatchScenarioRequest } from './types';
import { evaluateV2Waterfall } from './waterfall-evaluator';

/**
 * Evaluates a batch of v2 scenarios/routes under deterministic request-level budgets
 * (max 32 scenarios, max 16 distinct routes, max 16,384 total rational ops).
 */
export function evaluateV2Batch(requests: readonly V2BatchScenarioRequest[]): V2BatchResult {
  if (requests.length > EVALUATOR_BUDGET_LIMITS.MAX_SCENARIOS) {
    throw new CalcBudgetExceededError(
      'SCENARIO_LIMIT_EXCEEDED',
      `Scenario count ${requests.length} exceeds max ${EVALUATOR_BUDGET_LIMITS.MAX_SCENARIOS}`,
    );
  }

  const distinctRoutes = new Set(requests.map((r) => r.rulePack.routeId));
  if (distinctRoutes.size > EVALUATOR_BUDGET_LIMITS.MAX_ROUTES) {
    throw new CalcBudgetExceededError(
      'ROUTE_LIMIT_EXCEEDED',
      `Distinct route count ${distinctRoutes.size} exceeds max ${EVALUATOR_BUDGET_LIMITS.MAX_ROUTES}`,
    );
  }

  let totalOpsUsed = 0;
  const results = requests.map((req) => {
    const budget = new BudgetedRationalContext(totalOpsUsed);
    const result = evaluateV2Waterfall(req.input, req.rulePack, budget);
    totalOpsUsed = budget.getRequestOps();
    return {
      scenarioId: req.scenarioId,
      result,
    };
  });

  return {
    results,
    totalOpsUsed,
  };
}
