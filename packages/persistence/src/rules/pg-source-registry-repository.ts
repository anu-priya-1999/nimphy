import {
  isSourceAuthorityType,
  isSourceLicensingStatus,
  isSourceType,
  parsePlatformId,
  parseSourceId,
  type PlatformId,
  type SourceId,
  type SourceRegistryRecord,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import {
  type RegisterSourceInput,
  RegistryValidationError,
  type SourceRegistryRepository,
} from './types';

interface SourceRegistryRow {
  source_id: string;
  platform_id: string;
  authority_type: string;
  source_type: string;
  first_party_url: string | null;
  license_type: string;
  licensing_status: string;
  retrieved_at: string;
  last_verified_at: string;
  next_review_due_at: string | null;
  effective_from: string;
  effective_to: string | null;
  superseded_by_source_id: string | null;
  verification_notes: string | null;
  created_at: Date | string;
}

function mapSourceRow(row: SourceRegistryRow): SourceRegistryRecord {
  if (!isSourceAuthorityType(row.authority_type)) {
    throw new RegistryValidationError(
      'INVALID_AUTHORITY_TYPE',
      `Invalid source authority_type "${row.authority_type}"`,
    );
  }
  if (!isSourceType(row.source_type)) {
    throw new RegistryValidationError(
      'INVALID_SOURCE_TYPE',
      `Invalid source_type "${row.source_type}"`,
    );
  }
  if (!isSourceLicensingStatus(row.licensing_status)) {
    throw new RegistryValidationError(
      'INVALID_LICENSING_STATUS',
      `Invalid licensing_status "${row.licensing_status}"`,
    );
  }

  return {
    sourceId: parseSourceId(row.source_id),
    platformId: parsePlatformId(row.platform_id),
    authorityType: row.authority_type,
    sourceType: row.source_type,
    firstPartyUrl: row.first_party_url,
    licenseType: row.license_type,
    licensingStatus: row.licensing_status,
    retrievedAt: row.retrieved_at,
    lastVerifiedAt: row.last_verified_at,
    nextReviewDueAt: row.next_review_due_at,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    supersededBySourceId: row.superseded_by_source_id
      ? parseSourceId(row.superseded_by_source_id)
      : null,
    verificationNotes: row.verification_notes,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export class PgSourceRegistryRepository implements SourceRegistryRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  async registerSource(input: RegisterSourceInput): Promise<SourceRegistryRecord> {
    if (
      input.authorityType === 'third_party_reference_only' &&
      input.licensingStatus !== 'reference_only'
    ) {
      throw new RegistryValidationError(
        'THIRD_PARTY_AUTHORITY_VIOLATION',
        'Third-party reference datasets must have licensingStatus = "reference_only"',
      );
    }
    if (
      input.sourceType === 'third_party_dataset' &&
      input.authorityType !== 'third_party_reference_only'
    ) {
      throw new RegistryValidationError(
        'THIRD_PARTY_SOURCE_TYPE_VIOLATION',
        'third_party_dataset must have authorityType = "third_party_reference_only"',
      );
    }
    if (input.effectiveTo !== null && input.effectiveTo <= input.effectiveFrom) {
      throw new RegistryValidationError(
        'INVALID_EFFECTIVE_PERIOD',
        'effectiveTo must be strictly after effectiveFrom',
      );
    }
    if (input.lastVerifiedAt < input.retrievedAt) {
      throw new RegistryValidationError(
        'INVALID_VERIFICATION_DATE',
        'lastVerifiedAt cannot precede retrievedAt',
      );
    }

    const result = await this.queryClient.query<SourceRegistryRow>(
      `INSERT INTO public.source_registry (
         platform_id,
         authority_type,
         source_type,
         first_party_url,
         license_type,
         licensing_status,
         retrieved_at,
         last_verified_at,
         next_review_due_at,
         effective_from,
         effective_to,
         superseded_by_source_id,
         verification_notes
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::date, $10::date, $11::date, $12, $13
       )
       RETURNING
         source_id,
         platform_id,
         authority_type,
         source_type,
         first_party_url,
         license_type,
         licensing_status,
         retrieved_at::text AS retrieved_at,
         last_verified_at::text AS last_verified_at,
         next_review_due_at::text AS next_review_due_at,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         superseded_by_source_id,
         verification_notes,
         created_at`,
      [
        input.platformId,
        input.authorityType,
        input.sourceType,
        input.firstPartyUrl,
        input.licenseType,
        input.licensingStatus,
        input.retrievedAt,
        input.lastVerifiedAt,
        input.nextReviewDueAt,
        input.effectiveFrom,
        input.effectiveTo,
        input.supersededBySourceId ?? null,
        input.verificationNotes ?? null,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to register source');
    }
    return mapSourceRow(row);
  }

  async getSourceById(sourceId: SourceId): Promise<SourceRegistryRecord | null> {
    const result = await this.queryClient.query<SourceRegistryRow>(
      `SELECT
         source_id,
         platform_id,
         authority_type,
         source_type,
         first_party_url,
         license_type,
         licensing_status,
         retrieved_at::text AS retrieved_at,
         last_verified_at::text AS last_verified_at,
         next_review_due_at::text AS next_review_due_at,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         superseded_by_source_id,
         verification_notes,
         created_at
       FROM public.source_registry
       WHERE source_id = $1
       LIMIT 1`,
      [sourceId],
    );
    const row = result.rows[0];
    return row ? mapSourceRow(row) : null;
  }

  async listSourcesForPlatform(platformId: PlatformId): Promise<readonly SourceRegistryRecord[]> {
    const result = await this.queryClient.query<SourceRegistryRow>(
      `SELECT
         source_id,
         platform_id,
         authority_type,
         source_type,
         first_party_url,
         license_type,
         licensing_status,
         retrieved_at::text AS retrieved_at,
         last_verified_at::text AS last_verified_at,
         next_review_due_at::text AS next_review_due_at,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         superseded_by_source_id,
         verification_notes,
         created_at
       FROM public.source_registry
       WHERE platform_id = $1
       ORDER BY effective_from DESC, created_at DESC`,
      [platformId],
    );
    return result.rows.map(mapSourceRow);
  }

  async supersedeSource(
    sourceId: SourceId,
    supersededBySourceId: SourceId,
  ): Promise<SourceRegistryRecord> {
    const result = await this.queryClient.query<SourceRegistryRow>(
      `UPDATE public.source_registry
       SET superseded_by_source_id = $2
       WHERE source_id = $1
       RETURNING
         source_id,
         platform_id,
         authority_type,
         source_type,
         first_party_url,
         license_type,
         licensing_status,
         retrieved_at::text AS retrieved_at,
         last_verified_at::text AS last_verified_at,
         next_review_due_at::text AS next_review_due_at,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         superseded_by_source_id,
         verification_notes,
         created_at`,
      [sourceId, supersededBySourceId],
    );
    const row = result.rows[0];
    if (!row) {
      throw new RegistryValidationError('SOURCE_NOT_FOUND', `Source ${sourceId} not found`);
    }
    return mapSourceRow(row);
  }
}

export function createPgSourceRegistryRepository(
  queryClient: DatabasePool | SqlQueryClient,
): SourceRegistryRepository {
  return new PgSourceRegistryRepository(queryClient);
}
