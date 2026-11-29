import {
  isBookFormat,
  parseCurrencyCode,
  parseRevisionId,
  parseRulePackId,
  parseRunId,
  type BookFormat,
  type RevisionId,
  type RulePackId,
} from '@nimphy/domain';
import { writeAuditEvent } from '../audit/audit-writer';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  CalculationRepository,
  CalculationRunRecord,
  CalculationRunRuleRef,
  CalculationRunWithRulePack,
  FindRunByRequestIdentityInput,
  GetRunByIdForUserInput,
  InsertCalculationRunInput,
  InsertCalculationRunResult,
  PinRulePackSelectionInput,
} from './types';

interface CalculationRunRow {
  id: string;
  revision_id: string;
  rule_pack_id: string;
  engine_version: string;
  request_params_hash: string;
  scenario_params: Record<string, unknown>;
  results: Record<string, unknown>;
  trace: Record<string, unknown>;
  results_hash: string;
  created_at: Date | string;
}

interface CalculationRunJoinedRow extends CalculationRunRow {
  rp_pack_key: string;
  rp_version: string;
  rp_content_hash: string;
  rp_marketplace: string;
  rp_format: string;
  rp_currency: string;
}

function mapCalculationRunRow(row: CalculationRunRow): CalculationRunRecord {
  return {
    id: parseRunId(row.id),
    revisionId: parseRevisionId(row.revision_id),
    rulePackId: parseRulePackId(row.rule_pack_id),
    engineVersion: row.engine_version,
    requestParamsHash: row.request_params_hash,
    scenarioParams: row.scenario_params,
    results: row.results,
    trace: row.trace,
    resultsHash: row.results_hash,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

function toBookFormat(value: string): BookFormat {
  if (!isBookFormat(value)) {
    throw new Error(`Invalid book format "${value}" in rule_packs row`);
  }
  return value;
}

function mapRuleRef(row: CalculationRunJoinedRow): CalculationRunRuleRef {
  return {
    id: parseRulePackId(row.rule_pack_id),
    packKey: row.rp_pack_key,
    version: row.rp_version,
    contentHash: row.rp_content_hash,
    marketplace: row.rp_marketplace,
    format: toBookFormat(row.rp_format),
    currency: parseCurrencyCode(row.rp_currency),
  };
}

export class PgCalculationRepository implements CalculationRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  async findRunByRequestIdentity(
    input: FindRunByRequestIdentityInput,
  ): Promise<CalculationRunWithRulePack | null> {
    const result = await this.queryClient.query<CalculationRunJoinedRow>(
      `SELECT
         cr.id,
         cr.revision_id,
         cr.rule_pack_id,
         cr.engine_version,
         cr.request_params_hash,
         cr.scenario_params,
         cr.results,
         cr.trace,
         cr.results_hash,
         cr.created_at,
         rp.pack_key AS rp_pack_key,
         rp.version AS rp_version,
         rp.content_hash AS rp_content_hash,
         rp.marketplace AS rp_marketplace,
         rp.format AS rp_format,
         rp.currency AS rp_currency
       FROM public.calculation_runs cr
       INNER JOIN public.rule_packs rp ON rp.id = cr.rule_pack_id
       WHERE cr.revision_id = $1
         AND cr.engine_version = $2
         AND cr.request_params_hash = $3
       LIMIT 1`,
      [input.revisionId, input.engineVersion, input.requestParamsHash],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      run: mapCalculationRunRow(row),
      ruleRef: mapRuleRef(row),
    };
  }

  async getPinnedRulePackId(revisionId: RevisionId): Promise<RulePackId | null> {
    const result = await this.queryClient.query<{ rule_pack_id: string }>(
      `SELECT rule_pack_id
       FROM public.revision_rule_pack_selections
       WHERE revision_id = $1
       LIMIT 1`,
      [revisionId],
    );

    const row = result.rows[0];
    return row ? parseRulePackId(row.rule_pack_id) : null;
  }

  async pinRulePackSelection(input: PinRulePackSelectionInput): Promise<RulePackId> {
    await this.queryClient.query(
      `INSERT INTO public.revision_rule_pack_selections (revision_id, rule_pack_id, selected_as_of)
       VALUES ($1, $2, $3::date)
       ON CONFLICT (revision_id) DO NOTHING`,
      [input.revisionId, input.rulePackId, input.selectedAsOf],
    );

    const result = await this.queryClient.query<{ rule_pack_id: string }>(
      `SELECT rule_pack_id
       FROM public.revision_rule_pack_selections
       WHERE revision_id = $1
       LIMIT 1`,
      [input.revisionId],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error(
        `Failed to resolve pinned Rule Pack selection for revision "${input.revisionId}"`,
      );
    }

    return parseRulePackId(row.rule_pack_id);
  }

  async insertCalculationRunIfAbsent(
    input: InsertCalculationRunInput,
  ): Promise<InsertCalculationRunResult> {
    const insertRes = await this.queryClient.query<CalculationRunRow>(
      `INSERT INTO public.calculation_runs (
         revision_id,
         rule_pack_id,
         engine_version,
         request_params_hash,
         scenario_params,
         results,
         trace,
         results_hash
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)
       ON CONFLICT (revision_id, engine_version, request_params_hash) DO NOTHING
       RETURNING
         id,
         revision_id,
         rule_pack_id,
         engine_version,
         request_params_hash,
         scenario_params,
         results,
         trace,
         results_hash,
         created_at`,
      [
        input.revisionId,
        input.rulePackId,
        input.engineVersion,
        input.requestParamsHash,
        JSON.stringify(input.scenarioParams),
        JSON.stringify(input.results),
        JSON.stringify(input.trace),
        input.resultsHash,
      ],
    );

    const row = insertRes.rows[0];
    if (!row) {
      return { inserted: false };
    }

    const run = mapCalculationRunRow(row);

    await writeAuditEvent(this.queryClient, {
      actorUserId: input.actorUserId,
      actorKind: 'user',
      action: 'calculation.run_completed',
      entityType: 'calculation_run',
      entityId: run.id,
      correlationId: input.correlationId,
      details: {
        revision_id: run.revisionId,
        rule_pack_id: run.rulePackId,
        engine_version: run.engineVersion,
        results_hash: run.resultsHash,
      },
    });

    return { inserted: true, run };
  }

  async getRunByIdForUser(
    input: GetRunByIdForUserInput,
  ): Promise<CalculationRunWithRulePack | null> {
    const result = await this.queryClient.query<CalculationRunJoinedRow>(
      `SELECT
         cr.id,
         cr.revision_id,
         cr.rule_pack_id,
         cr.engine_version,
         cr.request_params_hash,
         cr.scenario_params,
         cr.results,
         cr.trace,
         cr.results_hash,
         cr.created_at,
         rp.pack_key AS rp_pack_key,
         rp.version AS rp_version,
         rp.content_hash AS rp_content_hash,
         rp.marketplace AS rp_marketplace,
         rp.format AS rp_format,
         rp.currency AS rp_currency
       FROM public.calculation_runs cr
       INNER JOIN public.case_revisions rev ON rev.id = cr.revision_id
       INNER JOIN public.business_cases bc ON bc.id = rev.case_id
       INNER JOIN public.rule_packs rp ON rp.id = cr.rule_pack_id
       WHERE cr.id = $1
         AND bc.user_id = $2
         AND bc.status <> 'pending_deletion'
       LIMIT 1`,
      [input.runId, input.userId],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      run: mapCalculationRunRow(row),
      ruleRef: mapRuleRef(row),
    };
  }
}

export function createPgCalculationRepository(
  queryClient: DatabasePool | SqlQueryClient,
): CalculationRepository {
  return new PgCalculationRepository(queryClient);
}
