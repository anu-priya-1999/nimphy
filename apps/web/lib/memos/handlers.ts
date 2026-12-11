import { FAKE_LLM_DEFAULT_MODEL_ID, type LlmPort } from '@nimphy/ai';
import { hashCanonicalJson } from '@nimphy/domain';
import {
  IdempotencyClaimLostError,
  createPgCalculationRepository,
  createPgCaseRepository,
  createPgIdempotencyRepository,
  createPgMemoRepository,
  createPgMemoRepositoryForTransaction,
  withTransaction,
  type CalculationRepository,
  type CaseRepository,
  type IdempotencyRepository,
  type MemoRepository,
} from '@nimphy/persistence';
import { NextResponse } from 'next/server';
import { ApiProblemError } from '../api/errors';
import { extractIdempotencyKey } from '../api/idempotency';
import { parseJsonObjectBody } from '../api/request';
import type { ApiGuardOptions, ApiGuardResult } from '../auth/guards';
import { getServerDatabasePool } from '../db/server-db';
import type { AppLogger } from '../logging/logger';
import { executeAuthenticatedRequest } from '../logging/request-logger';
import {
  DEFAULT_DAILY_AI_INVOCATION_CAP,
  DEFAULT_MEMO_CLAIM_LEASE_MS,
  DEFAULT_MEMO_GENERATION_TIMEOUT_MS,
  executeMemoSynthesisWithLlm,
  getLatestMemoForRunUseCase,
  getMemoUseCase,
  persistSynthesizedMemo,
  prepareMemoGenerationInput,
} from './use-cases';
import { parseMemoIdParam, parseRunIdForMemoParam, validateGenerateMemoBody } from './validation';

const EP011_ENDPOINT = 'POST /api/v1/runs/[runId]/memos';

export interface MemoRouteDeps {
  readonly requireUser?: (request: Request, options?: ApiGuardOptions) => Promise<ApiGuardResult>;
  readonly logger?: AppLogger;
  readonly getCalcRepo?: () => CalculationRepository;
  readonly getCaseRepo?: () => CaseRepository;
  readonly getMemoRepo?: () => MemoRepository;
  readonly getIdempotencyRepo?: () => IdempotencyRepository;
  readonly runInIdempotentTransaction?: <R>(
    fn: (memoRepo: MemoRepository, idempotencyRepo: IdempotencyRepository) => Promise<R>,
  ) => Promise<R>;
  readonly llmPort?: LlmPort;
  readonly nodeEnv?: string;
  readonly appEnv?: string;
  readonly allowDevFakeAdapter?: boolean;
  readonly dailyInvocationCap?: number;
  readonly claimLeaseMs?: number;
  readonly generationTimeoutMs?: number;
  readonly now?: () => Date;
}

function resolveCalcRepo(deps?: MemoRouteDeps): CalculationRepository {
  return deps?.getCalcRepo
    ? deps.getCalcRepo()
    : createPgCalculationRepository(getServerDatabasePool());
}

function resolveCaseRepo(deps?: MemoRouteDeps): CaseRepository {
  return deps?.getCaseRepo ? deps.getCaseRepo() : createPgCaseRepository(getServerDatabasePool());
}

function resolveMemoRepo(deps?: MemoRouteDeps): MemoRepository {
  return deps?.getMemoRepo ? deps.getMemoRepo() : createPgMemoRepository(getServerDatabasePool());
}

function resolveIdempotencyRepo(deps?: MemoRouteDeps): IdempotencyRepository {
  return deps?.getIdempotencyRepo
    ? deps.getIdempotencyRepo()
    : createPgIdempotencyRepository(getServerDatabasePool());
}

function runIdempotentTx<R>(
  deps: MemoRouteDeps | undefined,
  fn: (memoRepo: MemoRepository, idempotencyRepo: IdempotencyRepository) => Promise<R>,
): Promise<R> {
  if (deps?.runInIdempotentTransaction) {
    return deps.runInIdempotentTransaction(fn);
  }
  if (deps?.getMemoRepo || deps?.getIdempotencyRepo) {
    throw new Error(
      'MemoRouteDeps with custom repositories must provide runInIdempotentTransaction',
    );
  }
  return withTransaction(getServerDatabasePool(), async (client) =>
    fn(createPgMemoRepositoryForTransaction(client), createPgIdempotencyRepository(client)),
  );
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
 * EP-011: POST /api/v1/runs/{runId}/memos
 */
export async function handleGenerateMemo(
  request: Request,
  context: { readonly runId: string },
  deps?: MemoRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/runs/[runId]/memos',
    deps,
    async ({ user, correlationId }) => {
      const idempotencyKey = extractIdempotencyKey(request, true)!;
      const runId = parseRunIdForMemoParam(context.runId);
      const rawBody = await parseJsonObjectBody(request);
      const validated = validateGenerateMemoBody(rawBody);

      let requestHash: string;
      try {
        requestHash = hashCanonicalJson({ runId, body: rawBody });
      } catch {
        throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
          errors: [
            { path: 'body', code: 'ERR-VAL-002', message: 'Request payload is not serializable' },
          ],
        });
      }

      const calcRepo = resolveCalcRepo(deps);
      const caseRepo = resolveCaseRepo(deps);
      const poolMemoRepo = resolveMemoRepo(deps);
      const poolIdempotencyRepo = resolveIdempotencyRepo(deps);

      const prepared = await prepareMemoGenerationInput(
        {
          calcRepo,
          caseRepo,
          telemetryMemoRepo: poolMemoRepo,
          llmPort: deps?.llmPort,
          nodeEnv: deps?.nodeEnv,
          appEnv: deps?.appEnv,
          allowDevFakeAdapter: deps?.allowDevFakeAdapter,
        },
        {
          userId: user.id,
          runId,
          correlationId,
          promptVersion: validated.promptVersion,
        },
      );

      const now = deps?.now ? deps.now() : new Date();
      const dailyCap = deps?.dailyInvocationCap ?? DEFAULT_DAILY_AI_INVOCATION_CAP;
      const claimLeaseMs = deps?.claimLeaseMs ?? DEFAULT_MEMO_CLAIM_LEASE_MS;
      const requestedGenTimeoutMs = deps?.generationTimeoutMs ?? DEFAULT_MEMO_GENERATION_TIMEOUT_MS;
      const generationTimeoutMs = Math.min(requestedGenTimeoutMs, Math.max(1, claimLeaseMs - 1));
      const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

      // Phase 1: Short transaction to claim idempotency key (with bounded lease) and atomically check/reserve daily budget.
      // Never holds a transaction or advisory lock open while waiting for the LLM provider.
      type ClaimPhaseResult =
        | { readonly kind: 'replay'; readonly status: number; readonly body: unknown }
        | { readonly kind: 'budget_blocked' }
        | { readonly kind: 'claimed'; readonly claimGeneration: number | undefined };

      const claimResult = await runIdempotentTx<ClaimPhaseResult>(
        deps,
        async (txMemoRepo, txIdempotencyRepo) => {
          await txMemoRepo.acquireUserAiBudgetLock?.(user.id);

          const claim = await txIdempotencyRepo.claim({
            userId: user.id,
            endpoint: EP011_ENDPOINT,
            key: idempotencyKey,
            requestHash,
            leaseDurationMs: claimLeaseMs,
          });

          if (claim.status === 'conflict') {
            throw new ApiProblemError(
              'ERR-IDEM-001',
              claim.reason === 'payload_mismatch'
                ? 'Idempotency-Key reused with different request payload'
                : 'A request with this Idempotency-Key is already in progress',
            );
          }

          if (claim.status === 'replay') {
            return {
              kind: 'replay',
              status: claim.responseStatus,
              body: claim.responseBody,
            };
          }

          const usedCount = txMemoRepo.countUserAiInvocationsAndInFlightSince
            ? await txMemoRepo.countUserAiInvocationsAndInFlightSince({
                userId: user.id,
                since,
                endpoint: EP011_ENDPOINT,
                excludeIdempotencyKey: idempotencyKey,
              })
            : await txMemoRepo.countUserAiInvocationsSince({
                userId: user.id,
                since,
              });

          if (usedCount >= dailyCap) {
            await txIdempotencyRepo.release({
              userId: user.id,
              endpoint: EP011_ENDPOINT,
              key: idempotencyKey,
              claimGeneration: claim.claimGeneration,
            });
            await txMemoRepo.recordAiInvocation({
              userId: user.id,
              modelId: FAKE_LLM_DEFAULT_MODEL_ID,
              promptVersion: prepared.promptTemplate.version,
              outcome: 'budget_blocked',
            });
            return { kind: 'budget_blocked' };
          }

          return { kind: 'claimed', claimGeneration: claim.claimGeneration };
        },
      );

      if (claimResult.kind === 'replay') {
        return jsonWithCorrelation(claimResult.body, claimResult.status, correlationId);
      }

      if (claimResult.kind === 'budget_blocked') {
        throw new ApiProblemError('ERR-AI-003', 'Daily AI memo generation limit reached');
      }

      // Phase 2 & Phase 3: Call LLM outside any transaction (with timeout < lease), then persist memo + fenced idempotency completion.
      // Any failure releases the in-flight idempotency claim (fenced by claimGeneration) while preserving failed/rejected telemetry.
      try {
        const synthesized = await executeMemoSynthesisWithLlm(
          {
            telemetryMemoRepo: poolMemoRepo,
            llmPort: prepared.llmPort,
            now: deps?.now,
            generationTimeoutMs,
          },
          {
            userId: user.id,
            runId,
            promptTemplate: prepared.promptTemplate,
            builtContext: prepared.builtContext,
            renderedPrompt: prepared.renderedPrompt,
          },
        );

        const createdMemo = await runIdempotentTx(deps, async (txMemoRepo, txIdempotencyRepo) => {
          const memo = await persistSynthesizedMemo(txMemoRepo, {
            userId: user.id,
            synthesized,
          });
          await txIdempotencyRepo.complete({
            userId: user.id,
            endpoint: EP011_ENDPOINT,
            key: idempotencyKey,
            responseStatus: 201,
            responseBody: memo,
            claimGeneration: claimResult.claimGeneration,
          });
          return memo;
        });

        return jsonWithCorrelation(createdMemo, 201, correlationId);
      } catch (err) {
        try {
          await poolIdempotencyRepo.release({
            userId: user.id,
            endpoint: EP011_ENDPOINT,
            key: idempotencyKey,
            claimGeneration: claimResult.claimGeneration,
          });
        } catch {
          // Preserve original error if idempotency release fails
        }
        if (err instanceof IdempotencyClaimLostError) {
          throw new ApiProblemError(
            'ERR-IDEM-001',
            'Idempotency claim expired or was superseded by a newer request',
          );
        }
        throw err;
      }
    },
  );
}

/**
 * Helper GET for latest memo on a run: GET /api/v1/runs/{runId}/memos
 */
export async function handleGetLatestMemoForRun(
  request: Request,
  context: { readonly runId: string },
  deps?: MemoRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/runs/[runId]/memos',
    deps,
    async ({ user, correlationId }) => {
      const runId = parseRunIdForMemoParam(context.runId);
      const memo = await getLatestMemoForRunUseCase(
        {
          calcRepo: resolveCalcRepo(deps),
          memoRepo: resolveMemoRepo(deps),
        },
        {
          userId: user.id,
          runId,
        },
      );
      return jsonWithCorrelation({ memo }, 200, correlationId);
    },
  );
}

/**
 * EP-012: GET /api/v1/memos/{memoId}
 */
export async function handleGetMemo(
  request: Request,
  context: { readonly memoId: string },
  deps?: MemoRouteDeps,
): Promise<NextResponse> {
  return executeAuthenticatedRequest(
    request,
    '/api/v1/memos/[memoId]',
    deps,
    async ({ user, correlationId }) => {
      const memoId = parseMemoIdParam(context.memoId);
      const memo = await getMemoUseCase(
        { memoRepo: resolveMemoRepo(deps) },
        { userId: user.id, memoId },
      );
      return jsonWithCorrelation(memo, 200, correlationId);
    },
  );
}
