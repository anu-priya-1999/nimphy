import {
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgRulePackRepository,
  createPgSubscriptionRepository,
  withTransaction,
  type CalculationRepository,
  type CaseRepository,
  type RulePackRepository,
  type SubscriptionRepository,
} from '@nimphy/persistence';
import { NextResponse } from 'next/server';
import { parseJsonObjectBody } from '../api/request';
import type { ApiGuardOptions, ApiGuardResult } from '../auth/guards';
import { parseCaseIdParam, parseRevisionNoParam } from '../cases/validation';
import { getServerDatabasePool } from '../db/server-db';
import type { AppLogger } from '../logging/logger';
import { executeAuthenticatedRequest } from '../logging/request-logger';
import { getCalculationRunUseCase, getRulePackUseCase, runCalculationUseCase } from './use-cases';
import {
  parseRulePackIdParam,
  parseRunIdParam,
  validateGetRunQuery,
  validateRunCalculationBody,
} from './validation';

export interface CalculationRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
  readonly getCaseRepo?: () => CaseRepository;
  readonly getRulePackRepo?: () => RulePackRepository;
  readonly getCalcRepo?: () => CalculationRepository;
  readonly getSubscriptionRepo?: () => SubscriptionRepository;
  readonly runInTransaction?: <R>(
    fn: (txCalcRepo: CalculationRepository) => Promise<R>,
  ) => Promise<R>;
}

function resolveCaseRepo(deps?: CalculationRouteDeps): CaseRepository {
  return deps?.getCaseRepo ? deps.getCaseRepo() : createPgCaseRepository(getServerDatabasePool());
}

function resolveRulePackRepo(deps?: CalculationRouteDeps): RulePackRepository {
  return deps?.getRulePackRepo
    ? deps.getRulePackRepo()
    : createPgRulePackRepository(getServerDatabasePool());
}

function resolveCalcRepo(deps?: CalculationRouteDeps): CalculationRepository {
  return deps?.getCalcRepo
    ? deps.getCalcRepo()
    : createPgCalculationRepository(getServerDatabasePool());
}

function resolveRunInTransaction(
  deps?: CalculationRouteDeps,
): <R>(fn: (txCalcRepo: CalculationRepository) => Promise<R>) => Promise<R> {
  if (deps?.runInTransaction) {
    return deps.runInTransaction;
  }
  return (fn) =>
    withTransaction(getServerDatabasePool(), (client) => fn(createPgCalculationRepository(client)));
}

function jsonWithCorrelation(body: unknown, status: number, correlationId: string): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      'x-correlation-id': correlationId,
    },
  });
}

/**
 * EP-009: POST /api/v1/cases/{caseId}/revisions/{n}/runs
 */
export async function handleRunCalculation(
  request: Request,
  context: { readonly caseId: string; readonly revisionNo: string },
  deps?: CalculationRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/cases/[caseId]/revisions/[n]/runs',
    deps,
    async ({ user, correlationId }) => {
      const caseId = parseCaseIdParam(context.caseId);
      const revisionNo = parseRevisionNoParam(context.revisionNo);
      const rawBody = await parseJsonObjectBody(request);
      const validated = validateRunCalculationBody(rawBody);

      const dto = await runCalculationUseCase(
        {
          caseRepo: resolveCaseRepo(deps),
          rulePackRepo: resolveRulePackRepo(deps),
          calcRepo: resolveCalcRepo(deps),
          subscriptionRepo: deps?.getSubscriptionRepo
            ? deps.getSubscriptionRepo()
            : deps?.getCaseRepo
              ? undefined
              : createPgSubscriptionRepository(getServerDatabasePool()),
          runInTransaction: resolveRunInTransaction(deps),
        },
        {
          userId: user.id,
          caseId,
          revisionNo,
          validated,
          correlationId,
        },
      );

      return jsonWithCorrelation(dto, 200, correlationId);
    },
  );
}

/**
 * EP-010: GET /api/v1/runs/{runId}
 */
export async function handleGetCalculationRun(
  request: Request,
  context: { readonly runId: string },
  deps?: CalculationRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/runs/[runId]',
    deps,
    async ({ user, correlationId }) => {
      const runId = parseRunIdParam(context.runId);
      const url = new URL(request.url);
      const query = validateGetRunQuery(url.searchParams);

      const dto = await getCalculationRunUseCase(
        {
          calcRepo: resolveCalcRepo(deps),
          caseRepo: resolveCaseRepo(deps),
        },
        {
          userId: user.id,
          runId,
          includeTrace: query.includeTrace,
        },
      );

      return jsonWithCorrelation(dto, 200, correlationId);
    },
  );
}

/**
 * EP-014: GET /api/v1/rule-packs/{packId}
 */
export async function handleGetRulePack(
  request: Request,
  context: { readonly packId: string },
  deps?: CalculationRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/rule-packs/[packId]',
    deps,
    async ({ correlationId }) => {
      const packId = parseRulePackIdParam(context.packId);
      const dto = await getRulePackUseCase(
        {
          rulePackRepo: resolveRulePackRepo(deps),
        },
        { packId },
      );

      return jsonWithCorrelation(dto, 200, correlationId);
    },
  );
}
