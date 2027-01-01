import {
  isBookFormatV2,
  isBusinessModel,
  isPlatformRegistryStatus,
  isProviderRole,
  isPublishingCurrency,
  parsePlatformId,
  parseTerritoryCode,
  type BookFormatV2,
  type BusinessModel,
  type PlatformId,
  type PlatformRegistryRecord,
  type PlatformRegistryStatus,
  type ProviderRole,
  type PublishingCurrencyCode,
  type TerritoryCode,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import {
  type PlatformRegistryRepository,
  RegistryValidationError,
  type UpsertPlatformRegistryInput,
} from './types';

interface PlatformRegistryRow {
  platform_id: string;
  display_name: string;
  owner_entity: string;
  provider_roles: string[];
  supported_formats: string[];
  supported_territories: string[];
  supported_currencies: string[];
  supported_business_models: string[];
  configuration_metadata: Record<string, unknown>;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapPlatformRow(row: PlatformRegistryRow): PlatformRegistryRecord {
  const providerRoles: ProviderRole[] = row.provider_roles.map((role) => {
    if (!isProviderRole(role)) {
      throw new RegistryValidationError('INVALID_PROVIDER_ROLE', `Invalid provider role "${role}"`);
    }
    return role;
  });

  const supportedFormats: BookFormatV2[] = row.supported_formats.map((fmt) => {
    if (!isBookFormatV2(fmt)) {
      throw new RegistryValidationError('INVALID_FORMAT', `Invalid book format "${fmt}"`);
    }
    return fmt;
  });

  const supportedTerritories: TerritoryCode[] = row.supported_territories.map((t) =>
    parseTerritoryCode(t),
  );

  const supportedCurrencies: PublishingCurrencyCode[] = row.supported_currencies.map((c) => {
    const trimmed = c.trim();
    if (!isPublishingCurrency(trimmed)) {
      throw new RegistryValidationError('INVALID_CURRENCY', `Invalid publishing currency "${c}"`);
    }
    return trimmed;
  });

  const supportedBusinessModels: BusinessModel[] = row.supported_business_models.map((bm) => {
    if (!isBusinessModel(bm)) {
      throw new RegistryValidationError('INVALID_BUSINESS_MODEL', `Invalid business model "${bm}"`);
    }
    return bm;
  });

  if (!isPlatformRegistryStatus(row.status)) {
    throw new RegistryValidationError('INVALID_STATUS', `Invalid platform status "${row.status}"`);
  }

  return {
    platformId: parsePlatformId(row.platform_id),
    displayName: row.display_name,
    ownerEntity: row.owner_entity,
    providerRoles,
    supportedFormats,
    supportedTerritories,
    supportedCurrencies,
    supportedBusinessModels,
    configurationMetadata: row.configuration_metadata ?? {},
    status: row.status,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at : new Date(row.updated_at),
  };
}

export class PgPlatformRegistryRepository implements PlatformRegistryRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  async upsertPlatform(input: UpsertPlatformRegistryInput): Promise<PlatformRegistryRecord> {
    if (input.providerRoles.length === 0) {
      throw new RegistryValidationError(
        'EMPTY_PROVIDER_ROLES',
        'Platform registry entry must declare at least one providerRole',
      );
    }
    if (input.supportedFormats.length === 0) {
      throw new RegistryValidationError(
        'EMPTY_FORMATS',
        'Platform registry entry must declare at least one supportedFormat',
      );
    }
    if (input.supportedTerritories.length === 0) {
      throw new RegistryValidationError(
        'EMPTY_TERRITORIES',
        'Platform registry entry must declare at least one supportedTerritory',
      );
    }
    if (input.supportedCurrencies.length === 0) {
      throw new RegistryValidationError(
        'EMPTY_CURRENCIES',
        'Platform registry entry must declare at least one supportedCurrency',
      );
    }
    if (input.supportedBusinessModels.length === 0) {
      throw new RegistryValidationError(
        'EMPTY_BUSINESS_MODELS',
        'Platform registry entry must declare at least one supportedBusinessModel',
      );
    }

    const result = await this.queryClient.query<PlatformRegistryRow>(
      `INSERT INTO public.platform_registry (
         platform_id,
         display_name,
         owner_entity,
         provider_roles,
         supported_formats,
         supported_territories,
         supported_currencies,
         supported_business_models,
         configuration_metadata,
         status
       ) VALUES ($1, $2, $3, $4::text[], $5::text[], $6::text[], $7::char(3)[], $8::text[], $9::jsonb, $10)
       ON CONFLICT (platform_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         owner_entity = EXCLUDED.owner_entity,
         provider_roles = EXCLUDED.provider_roles,
         supported_formats = EXCLUDED.supported_formats,
         supported_territories = EXCLUDED.supported_territories,
         supported_currencies = EXCLUDED.supported_currencies,
         supported_business_models = EXCLUDED.supported_business_models,
         configuration_metadata = EXCLUDED.configuration_metadata,
         status = EXCLUDED.status,
         updated_at = now()
       RETURNING *`,
      [
        input.platformId,
        input.displayName,
        input.ownerEntity,
        [...input.providerRoles],
        [...input.supportedFormats],
        [...input.supportedTerritories],
        [...input.supportedCurrencies],
        [...input.supportedBusinessModels],
        JSON.stringify(input.configurationMetadata ?? {}),
        input.status ?? 'active',
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to upsert platform registry entry');
    }
    return mapPlatformRow(row);
  }

  async getPlatformById(platformId: PlatformId): Promise<PlatformRegistryRecord | null> {
    const result = await this.queryClient.query<PlatformRegistryRow>(
      `SELECT * FROM public.platform_registry WHERE platform_id = $1 LIMIT 1`,
      [platformId],
    );
    const row = result.rows[0];
    return row ? mapPlatformRow(row) : null;
  }

  async listPlatforms(options?: {
    readonly status?: PlatformRegistryStatus;
  }): Promise<readonly PlatformRegistryRecord[]> {
    const result = options?.status
      ? await this.queryClient.query<PlatformRegistryRow>(
          `SELECT * FROM public.platform_registry WHERE status = $1 ORDER BY platform_id ASC`,
          [options.status],
        )
      : await this.queryClient.query<PlatformRegistryRow>(
          `SELECT * FROM public.platform_registry ORDER BY platform_id ASC`,
        );

    return result.rows.map(mapPlatformRow);
  }
}

export function createPgPlatformRegistryRepository(
  queryClient: DatabasePool | SqlQueryClient,
): PlatformRegistryRepository {
  return new PgPlatformRegistryRepository(queryClient);
}
