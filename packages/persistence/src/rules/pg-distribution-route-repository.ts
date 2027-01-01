import {
  isBusinessModel,
  isCoverageStatus,
  isFeeBasis,
  parsePlatformId,
  parseRouteId,
  validateDistributionRoute,
  type CoverageStatus,
  type DistributionRoute,
  type PlatformId,
  type RouteId,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import {
  type DistributionRouteRepository,
  RegistryValidationError,
  type UpsertDistributionRouteInput,
} from './types';

interface DistributionRouteRow {
  route_id: string;
  origin_platform_id: string;
  downstream_platform_id: string | null;
  hop_chain: string[];
  hop_count: number;
  business_model: string;
  fee_basis: string;
  coverage_status: string;
}

function mapRouteRow(row: DistributionRouteRow): DistributionRoute {
  if (!isBusinessModel(row.business_model)) {
    throw new RegistryValidationError(
      'INVALID_BUSINESS_MODEL',
      `Invalid business_model "${row.business_model}"`,
    );
  }
  if (!isFeeBasis(row.fee_basis)) {
    throw new RegistryValidationError('INVALID_FEE_BASIS', `Invalid fee_basis "${row.fee_basis}"`);
  }
  if (!isCoverageStatus(row.coverage_status)) {
    throw new RegistryValidationError(
      'INVALID_COVERAGE_STATUS',
      `Invalid coverage_status "${row.coverage_status}"`,
    );
  }

  return {
    routeId: parseRouteId(row.route_id),
    originPlatformId: parsePlatformId(row.origin_platform_id),
    downstreamPlatformId: row.downstream_platform_id
      ? parsePlatformId(row.downstream_platform_id)
      : null,
    hopChain: row.hop_chain.map((h) => parsePlatformId(h)),
    hopCount: row.hop_count,
    businessModel: row.business_model,
    feeBasis: row.fee_basis,
    coverageStatus: row.coverage_status,
  };
}

export class PgDistributionRouteRepository implements DistributionRouteRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  async upsertRoute(input: UpsertDistributionRouteInput): Promise<DistributionRoute> {
    const candidate: DistributionRoute = {
      routeId: input.routeId,
      originPlatformId: input.originPlatformId,
      downstreamPlatformId: input.downstreamPlatformId,
      hopChain: input.hopChain,
      hopCount: input.hopChain.length,
      businessModel: input.businessModel,
      feeBasis: input.feeBasis,
      coverageStatus: input.coverageStatus ?? 'discovered',
    };

    const issues = validateDistributionRoute(candidate);
    if (issues.length > 0) {
      throw new RegistryValidationError('INVALID_DISTRIBUTION_ROUTE', issues.join(' '));
    }

    const result = await this.queryClient.query<DistributionRouteRow>(
      `INSERT INTO public.distribution_routes (
         route_id,
         origin_platform_id,
         downstream_platform_id,
         hop_chain,
         hop_count,
         business_model,
         fee_basis,
         coverage_status
       ) VALUES ($1, $2, $3, $4::text[], $5, $6, $7, $8)
       ON CONFLICT (route_id) DO UPDATE SET
         origin_platform_id = EXCLUDED.origin_platform_id,
         downstream_platform_id = EXCLUDED.downstream_platform_id,
         hop_chain = EXCLUDED.hop_chain,
         hop_count = EXCLUDED.hop_count,
         business_model = EXCLUDED.business_model,
         fee_basis = EXCLUDED.fee_basis,
         coverage_status = EXCLUDED.coverage_status,
         updated_at = now()
       RETURNING *`,
      [
        candidate.routeId,
        candidate.originPlatformId,
        candidate.downstreamPlatformId,
        [...candidate.hopChain],
        candidate.hopCount,
        candidate.businessModel,
        candidate.feeBasis,
        candidate.coverageStatus,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to upsert distribution route');
    }
    return mapRouteRow(row);
  }

  async getRouteById(routeId: RouteId): Promise<DistributionRoute | null> {
    const result = await this.queryClient.query<DistributionRouteRow>(
      `SELECT * FROM public.distribution_routes WHERE route_id = $1 LIMIT 1`,
      [routeId],
    );
    const row = result.rows[0];
    return row ? mapRouteRow(row) : null;
  }

  async listRoutesForPlatform(platformId: PlatformId): Promise<readonly DistributionRoute[]> {
    const result = await this.queryClient.query<DistributionRouteRow>(
      `SELECT * FROM public.distribution_routes
       WHERE origin_platform_id = $1 OR $1 = ANY(hop_chain)
       ORDER BY route_id ASC`,
      [platformId],
    );
    return result.rows.map(mapRouteRow);
  }

  async updateRouteCoverageStatus(
    routeId: RouteId,
    coverageStatus: CoverageStatus,
  ): Promise<DistributionRoute> {
    const result = await this.queryClient.query<DistributionRouteRow>(
      `UPDATE public.distribution_routes
       SET coverage_status = $2, updated_at = now()
       WHERE route_id = $1
       RETURNING *`,
      [routeId, coverageStatus],
    );
    const row = result.rows[0];
    if (!row) {
      throw new RegistryValidationError('ROUTE_NOT_FOUND', `Route ${routeId} not found`);
    }
    return mapRouteRow(row);
  }
}

export function createPgDistributionRouteRepository(
  queryClient: DatabasePool | SqlQueryClient,
): DistributionRouteRepository {
  return new PgDistributionRouteRepository(queryClient);
}
