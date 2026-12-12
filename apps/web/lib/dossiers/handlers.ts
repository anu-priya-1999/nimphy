import {
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgDossierRepository,
  type CalculationRepository,
  type CaseRepository,
  type DossierRepository,
} from '@nimphy/persistence';
import { NextResponse } from 'next/server';
import type { ApiGuardOptions, ApiGuardResult } from '../auth/guards';
import { parseRunIdParam } from '../calculations/validation';
import { getServerDatabasePool } from '../db/server-db';
import type { AppLogger } from '../logging/logger';
import { executeAuthenticatedRequest } from '../logging/request-logger';
import { getDossierFreePreviewUseCase } from './use-cases';

export interface DossierRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
  readonly getCalcRepo?: () => CalculationRepository;
  readonly getCaseRepo?: () => CaseRepository;
  readonly getDossierRepo?: () => DossierRepository;
}

function resolveCalcRepo(deps?: DossierRouteDeps): CalculationRepository {
  return deps?.getCalcRepo
    ? deps.getCalcRepo()
    : createPgCalculationRepository(getServerDatabasePool());
}

function resolveCaseRepo(deps?: DossierRouteDeps): CaseRepository {
  return deps?.getCaseRepo ? deps.getCaseRepo() : createPgCaseRepository(getServerDatabasePool());
}

function resolveDossierRepo(deps?: DossierRouteDeps): DossierRepository {
  return deps?.getDossierRepo
    ? deps.getDossierRepo()
    : createPgDossierRepository(getServerDatabasePool());
}

/**
 * EP-013: GET /api/v1/runs/{runId}/dossier/preview
 */
export async function handleGetDossierPreview(
  request: Request,
  context: { readonly runId: string },
  deps?: DossierRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/runs/[runId]/dossier/preview',
    deps,
    async ({ user, correlationId }) => {
      const runId = parseRunIdParam(context.runId);
      const dto = await getDossierFreePreviewUseCase(
        {
          calcRepo: resolveCalcRepo(deps),
          caseRepo: resolveCaseRepo(deps),
          dossierRepo: resolveDossierRepo(deps),
        },
        {
          userId: user.id,
          runId,
        },
      );

      return NextResponse.json(dto, {
        status: 200,
        headers: {
          'x-correlation-id': correlationId,
        },
      });
    },
  );
}
