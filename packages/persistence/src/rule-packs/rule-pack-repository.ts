import {
  isBookFormat,
  isBookFormatV2,
  isBusinessModel,
  isContractualEligibility,
  isCoverageStatus,
  isPublishingCurrency,
  parseCurrencyCode,
  parsePlatformId,
  parseRouteId,
  parseRulePackId,
  parseSourceId,
  parseTerritoryCode,
  type BookFormat,
  type BookFormatV2,
  type PublishingCurrencyCode,
  type RulePackId,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import type {
  FindRulePacksCriteria,
  FindRulePacksV2Criteria,
  PublishRulePackDbInput,
  PublishRulePackV2DbInput,
  RulePackDbStatus,
  RulePackRecord,
  RulePackRepository,
  RulePackV2Record,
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
       WHERE schema_version = 1
         AND marketplace = $1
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

  async findRulePacksV2ByCriteria(
    criteria: FindRulePacksV2Criteria,
  ): Promise<readonly RulePackV2Record[]> {
    const conditions = [
      'schema_version = 2',
      'platform_id = $1',
      'territory = $2',
      'format = $3',
      'currency = $4',
      'status = $5',
      'coverage_status = $6',
      'effective_from <= $7::date',
      '(effective_to IS NULL OR effective_to >= $7::date)',
    ];
    const params: unknown[] = [
      criteria.platformId,
      criteria.territory,
      criteria.format,
      criteria.currency,
      criteria.status ?? 'published',
      criteria.coverageStatus ?? 'production_supported',
      criteria.asOf,
    ];

    if (criteria.routeId) {
      params.push(criteria.routeId);
      conditions.push(`route_id = $${params.length}`);
    }
    if (criteria.businessModel) {
      params.push(criteria.businessModel);
      conditions.push(`business_model = $${params.length}`);
    }
    if (criteria.variantKey) {
      params.push(criteria.variantKey);
      conditions.push(`variant_key = $${params.length}`);
    }

    const result = await this.queryClient.query<RulePackV2Row>(
      `SELECT
         id,
         schema_version,
         pack_key,
         version,
         marketplace,
         platform_id,
         route_id,
         territory,
         format,
         currency,
         business_model,
         variant_key,
         eligibility_mode,
         dimensions,
         coverage_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         content,
         content_hash,
         source_id,
         source_ref,
         source_retrieved_at::text AS source_retrieved_at,
         supersedes_pack_id,
         status,
         created_at
       FROM public.rule_packs
       WHERE ${conditions.join(' AND ')}`,
      params,
    );

    return result.rows.map(mapRulePackV2Row);
  }

  async publishRulePackV2(input: PublishRulePackV2DbInput): Promise<RulePackV2Record> {
    const result = await this.queryClient.query<RulePackV2Row>(
      `SELECT
         id,
         schema_version,
         pack_key,
         version,
         marketplace,
         platform_id,
         route_id,
         territory,
         format,
         currency,
         business_model,
         variant_key,
         eligibility_mode,
         dimensions,
         coverage_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         content,
         content_hash,
         source_id,
         source_ref,
         source_retrieved_at::text AS source_retrieved_at,
         supersedes_pack_id,
         status,
         created_at
       FROM public.nimphy_publish_rule_pack_v2(
         $1, $2, $3, $4, $5, $6, $7, $8::char(3), $9, $10, $11, $12::jsonb, $13,
         $14::date, $15::date, $16::jsonb, $17, $18::uuid, $19, $20::date, $21::uuid, $22, $23
       )`,
      [
        input.packKey,
        input.version,
        input.marketplace,
        input.platformId,
        input.routeId,
        input.territory,
        input.format,
        input.currency,
        input.businessModel,
        input.variantKey,
        input.eligibilityMode,
        JSON.stringify(input.dimensions ?? {}),
        input.coverageStatus ?? 'production_supported',
        input.effectiveFrom,
        input.effectiveTo,
        JSON.stringify(input.content),
        input.contentHash,
        input.sourceId,
        input.sourceRef,
        input.sourceRetrievedAt,
        input.supersedesPackId ?? null,
        input.status ?? 'published',
        input.correlationId ?? null,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to publish v2 rule pack: no row returned');
    }
    return mapRulePackV2Row(row);
  }
}

interface RulePackV2Row extends RulePackRow {
  schema_version: number;
  platform_id: string;
  route_id: string;
  territory: string;
  business_model: string;
  variant_key: string;
  eligibility_mode: string;
  dimensions: Record<string, unknown>;
  coverage_status: string;
  source_id: string;
  supersedes_pack_id: string | null;
}

function toBookFormatV2(value: string): BookFormatV2 {
  if (!isBookFormatV2(value)) {
    throw new Error(`Invalid v2 book format "${value}" in rule_packs row`);
  }
  return value;
}

function toPublishingCurrency(value: string): PublishingCurrencyCode {
  const trimmed = value.trim();
  if (!isPublishingCurrency(trimmed)) {
    throw new Error(`Invalid publishing currency "${value}" in rule_packs row`);
  }
  return trimmed;
}

function mapRulePackV2Row(row: RulePackV2Row): RulePackV2Record {
  if (!isBusinessModel(row.business_model)) {
    throw new Error(`Invalid business_model "${row.business_model}" in rule_packs row`);
  }
  if (!isContractualEligibility(row.eligibility_mode)) {
    throw new Error(`Invalid eligibility_mode "${row.eligibility_mode}" in rule_packs row`);
  }
  if (!isCoverageStatus(row.coverage_status)) {
    throw new Error(`Invalid coverage_status "${row.coverage_status}" in rule_packs row`);
  }

  return {
    id: parseRulePackId(row.id),
    schemaVersion: 2,
    packKey: row.pack_key,
    version: row.version,
    marketplace: row.marketplace,
    platformId: parsePlatformId(row.platform_id),
    routeId: parseRouteId(row.route_id),
    territory: parseTerritoryCode(row.territory),
    format: toBookFormatV2(row.format),
    currency: toPublishingCurrency(row.currency),
    businessModel: row.business_model,
    variantKey: row.variant_key,
    eligibilityMode: row.eligibility_mode,
    dimensions: row.dimensions ?? {},
    coverageStatus: row.coverage_status,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    content: row.content,
    contentHash: row.content_hash,
    sourceId: parseSourceId(row.source_id),
    sourceRef: row.source_ref,
    sourceRetrievedAt: row.source_retrieved_at,
    supersedesPackId: row.supersedes_pack_id ? parseRulePackId(row.supersedes_pack_id) : null,
    status: row.status as RulePackDbStatus,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export function createPgRulePackRepository(
  queryClient: DatabasePool | SqlQueryClient,
): RulePackRepository {
  return new PgRulePackRepository(queryClient);
}
