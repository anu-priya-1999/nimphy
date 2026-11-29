import {
  isBookFormat,
  parseCurrencyCode,
  parseRulePackId,
  type BookFormat,
  type RulePackId,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  FindRulePacksCriteria,
  PublishRulePackDbInput,
  RulePackDbStatus,
  RulePackRecord,
  RulePackRepository,
} from './types';

interface RulePackRow {
  id: string;
  pack_key: string;
  version: string;
  marketplace: string;
  format: string;
  currency: string;
  effective_from: string;
  effective_to: string | null;
  content: Record<string, unknown>;
  content_hash: string;
  source_ref: string;
  source_retrieved_at: string;
  status: string;
  created_at: Date | string;
}

function toBookFormat(value: string): BookFormat {
  if (!isBookFormat(value)) {
    throw new Error(`Invalid book format "${value}" in rule_packs row`);
  }
  return value;
}

function mapRulePackRow(row: RulePackRow): RulePackRecord {
  return {
    id: parseRulePackId(row.id),
    packKey: row.pack_key,
    version: row.version,
    marketplace: row.marketplace,
    format: toBookFormat(row.format),
    currency: parseCurrencyCode(row.currency),
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    content: row.content,
    contentHash: row.content_hash,
    sourceRef: row.source_ref,
    sourceRetrievedAt: row.source_retrieved_at,
    status: row.status as RulePackDbStatus,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export class PgRulePackRepository implements RulePackRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  async findRulePacksByCriteria(
    criteria: FindRulePacksCriteria,
  ): Promise<readonly RulePackRecord[]> {
    const targetStatus = criteria.status ?? 'published';
    const result = await this.queryClient.query<RulePackRow>(
      `SELECT
         id,
         pack_key,
         version,
         marketplace,
         format,
         currency,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         content,
         content_hash,
         source_ref,
         source_retrieved_at::text AS source_retrieved_at,
         status,
         created_at
       FROM public.rule_packs
       WHERE marketplace = $1
         AND format = $2
         AND currency = $3
         AND status = $4
         AND effective_from <= $5::date
         AND (effective_to IS NULL OR effective_to >= $5::date)`,
      [criteria.marketplace, criteria.format, criteria.currency, targetStatus, criteria.asOf],
    );

    return result.rows.map(mapRulePackRow);
  }

  async getRulePackById(
    packId: RulePackId,
    options?: { readonly allowedStatuses?: readonly RulePackDbStatus[] },
  ): Promise<RulePackRecord | null> {
    const allowedStatuses = options?.allowedStatuses;
    const result = allowedStatuses
      ? await this.queryClient.query<RulePackRow>(
          `SELECT
             id,
             pack_key,
             version,
             marketplace,
             format,
             currency,
             effective_from::text AS effective_from,
             effective_to::text AS effective_to,
             content,
             content_hash,
             source_ref,
             source_retrieved_at::text AS source_retrieved_at,
             status,
             created_at
           FROM public.rule_packs
           WHERE id = $1 AND status = ANY($2::text[])
           LIMIT 1`,
          [packId, [...allowedStatuses]],
        )
      : await this.queryClient.query<RulePackRow>(
          `SELECT
             id,
             pack_key,
             version,
             marketplace,
             format,
             currency,
             effective_from::text AS effective_from,
             effective_to::text AS effective_to,
             content,
             content_hash,
             source_ref,
             source_retrieved_at::text AS source_retrieved_at,
             status,
             created_at
           FROM public.rule_packs
           WHERE id = $1
           LIMIT 1`,
          [packId],
        );

    const row = result.rows[0];
    return row ? mapRulePackRow(row) : null;
  }

  async publishRulePack(input: PublishRulePackDbInput): Promise<RulePackRecord> {
    const result = await this.queryClient.query<RulePackRow>(
      `SELECT
         id,
         pack_key,
         version,
         marketplace,
         format,
         currency,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         content,
         content_hash,
         source_ref,
         source_retrieved_at::text AS source_retrieved_at,
         status,
         created_at
       FROM public.nimphy_publish_rule_pack(
         $1, $2, $3, $4, $5::char(3), $6::date, $7::date, $8::jsonb, $9, $10, $11::date, $12, $13
       )`,
      [
        input.packKey,
        input.version,
        input.marketplace,
        input.format,
        input.currency,
        input.effectiveFrom,
        input.effectiveTo,
        JSON.stringify(input.content),
        input.contentHash,
        input.sourceRef,
        input.sourceRetrievedAt,
        input.status ?? 'published',
        input.correlationId ?? null,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to publish rule pack: no row returned');
    }
    return mapRulePackRow(row);
  }
}

export function createPgRulePackRepository(
  queryClient: DatabasePool | SqlQueryClient,
): RulePackRepository {
  return new PgRulePackRepository(queryClient);
}
