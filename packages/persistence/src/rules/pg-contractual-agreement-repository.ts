import {
  coverageScopesOverlap,
  effectivePeriodsOverlap,
  isVerificationStatus,
  parseAgreementId,
  parsePlatformId,
  parseUserId,
  type AgreementId,
  type ContractualAgreement,
  type ContractualCommercialTerms,
  type CoverageScope,
  type PlatformId,
  type UserId,
  type VerificationStatus,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import {
  ContractualConflictError,
  type ContractualAgreementRepository,
  type CreateContractualAgreementInput,
  RegistryValidationError,
} from './types';

interface ContractualAgreementRow {
  id: string;
  user_id: string;
  platform_id: string;
  agreement_key: string;
  agreement_version: number;
  supersedes_agreement_id: string | null;
  verification_status: string;
  effective_from: string;
  effective_to: string | null;
  coverage_scope: CoverageScope;
  terms: ContractualCommercialTerms;
  content_hash: string;
  source_ref: string;
}

function mapAgreementRow(row: ContractualAgreementRow): ContractualAgreement {
  if (!isVerificationStatus(row.verification_status)) {
    throw new RegistryValidationError(
      'INVALID_VERIFICATION_STATUS',
      `Invalid verification_status "${row.verification_status}"`,
    );
  }
  return {
    id: parseAgreementId(row.id),
    userId: parseUserId(row.user_id),
    platformId: parsePlatformId(row.platform_id),
    agreementKey: row.agreement_key,
    agreementVersion: row.agreement_version,
    supersedesAgreementId: row.supersedes_agreement_id
      ? parseAgreementId(row.supersedes_agreement_id)
      : null,
    verificationStatus: row.verification_status,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    coverageScope: row.coverage_scope,
    terms: row.terms,
    contentHash: row.content_hash,
    sourceRef: row.source_ref,
  };
}

export class PgContractualAgreementRepository implements ContractualAgreementRepository {
  private readonly queryClient: SqlQueryClient;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
  }

  private async assertNoOverlappingVerifiedAgreements(params: {
    readonly userId: UserId;
    readonly platformId: PlatformId;
    readonly effectiveFrom: string;
    readonly effectiveTo: string | null;
    readonly coverageScope: CoverageScope;
    readonly excludeAgreementId?: AgreementId | null;
    readonly supersedesAgreementId?: AgreementId | null;
  }): Promise<void> {
    const existing = await this.listAgreementsForUser(params.userId, {
      platformId: params.platformId,
      verificationStatus: 'verified',
    });

    for (const candidate of existing) {
      if (params.excludeAgreementId && candidate.id === params.excludeAgreementId) {
        continue;
      }
      if (params.supersedesAgreementId && candidate.id === params.supersedesAgreementId) {
        continue;
      }
      if (
        effectivePeriodsOverlap(
          params.effectiveFrom,
          params.effectiveTo,
          candidate.effectiveFrom,
          candidate.effectiveTo,
        ) &&
        coverageScopesOverlap(params.coverageScope, candidate.coverageScope)
      ) {
        throw new ContractualConflictError(
          'CONTRACT_OVERLAP_CONFLICT',
          `Verified contractual agreement "${candidate.agreementKey}" v${candidate.agreementVersion} (${candidate.id}) overlaps in scope and effective period.`,
        );
      }
    }
  }

  async createAgreement(input: CreateContractualAgreementInput): Promise<ContractualAgreement> {
    if (input.coverageScope.platformId !== input.platformId) {
      throw new RegistryValidationError(
        'SCOPE_PLATFORM_MISMATCH',
        `coverageScope.platformId ("${input.coverageScope.platformId}") must match platformId ("${input.platformId}")`,
      );
    }
    if (input.effectiveTo !== null && input.effectiveTo <= input.effectiveFrom) {
      throw new RegistryValidationError(
        'INVALID_EFFECTIVE_PERIOD',
        'effectiveTo must be strictly after effectiveFrom',
      );
    }

    const status = input.verificationStatus ?? 'pending_verification';
    if (status === 'verified') {
      await this.assertNoOverlappingVerifiedAgreements({
        userId: input.userId,
        platformId: input.platformId,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        coverageScope: input.coverageScope,
        supersedesAgreementId: input.supersedesAgreementId ?? null,
      });
    }

    const result = await this.queryClient.query<ContractualAgreementRow>(
      `INSERT INTO public.contractual_agreements (
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from,
         effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::jsonb, $10::jsonb, $11, $12
       )
       RETURNING
         id,
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref`,
      [
        input.userId,
        input.platformId,
        input.agreementKey,
        input.agreementVersion,
        input.supersedesAgreementId ?? null,
        status,
        input.effectiveFrom,
        input.effectiveTo,
        JSON.stringify(input.coverageScope),
        JSON.stringify(input.terms),
        input.contentHash,
        input.sourceRef,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to create contractual agreement');
    }
    return mapAgreementRow(row);
  }

  async getAgreementByIdForUser(
    userId: UserId,
    agreementId: AgreementId,
  ): Promise<ContractualAgreement | null> {
    const result = await this.queryClient.query<ContractualAgreementRow>(
      `SELECT
         id,
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref
       FROM public.contractual_agreements
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [agreementId, userId],
    );
    const row = result.rows[0];
    return row ? mapAgreementRow(row) : null;
  }

  async listAgreementsForUser(
    userId: UserId,
    options?: {
      readonly platformId?: PlatformId;
      readonly verificationStatus?: VerificationStatus;
    },
  ): Promise<readonly ContractualAgreement[]> {
    const conditions = ['user_id = $1'];
    const params: unknown[] = [userId];

    if (options?.platformId) {
      params.push(options.platformId);
      conditions.push(`platform_id = $${params.length}`);
    }
    if (options?.verificationStatus) {
      params.push(options.verificationStatus);
      conditions.push(`verification_status = $${params.length}`);
    }

    const result = await this.queryClient.query<ContractualAgreementRow>(
      `SELECT
         id,
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref
       FROM public.contractual_agreements
       WHERE ${conditions.join(' AND ')}
       ORDER BY agreement_key ASC, agreement_version DESC`,
      params,
    );

    return result.rows.map(mapAgreementRow);
  }

  async findActiveAgreementsForUser(
    userId: UserId,
    platformId: PlatformId,
    asOf: string,
  ): Promise<readonly ContractualAgreement[]> {
    const result = await this.queryClient.query<ContractualAgreementRow>(
      `SELECT
         id,
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref
       FROM public.contractual_agreements
       WHERE user_id = $1
         AND platform_id = $2
         AND verification_status = 'verified'
         AND effective_from <= $3::date
         AND (effective_to IS NULL OR effective_to >= $3::date)
       ORDER BY agreement_key ASC, agreement_version DESC`,
      [userId, platformId, asOf],
    );

    return result.rows.map(mapAgreementRow);
  }

  async updateAgreementStatusForUser(
    userId: UserId,
    agreementId: AgreementId,
    nextStatus: VerificationStatus,
  ): Promise<ContractualAgreement> {
    const existing = await this.getAgreementByIdForUser(userId, agreementId);
    if (!existing) {
      throw new RegistryValidationError(
        'AGREEMENT_NOT_FOUND',
        `Contractual agreement ${agreementId} not found for user`,
      );
    }

    if (nextStatus === 'verified' && existing.verificationStatus !== 'verified') {
      await this.assertNoOverlappingVerifiedAgreements({
        userId,
        platformId: existing.platformId,
        effectiveFrom: existing.effectiveFrom,
        effectiveTo: existing.effectiveTo,
        coverageScope: existing.coverageScope,
        excludeAgreementId: existing.id,
        supersedesAgreementId: existing.supersedesAgreementId,
      });
    }

    const result = await this.queryClient.query<ContractualAgreementRow>(
      `UPDATE public.contractual_agreements
       SET verification_status = $3
       WHERE id = $1 AND user_id = $2
       RETURNING
         id,
         user_id,
         platform_id,
         agreement_key,
         agreement_version,
         supersedes_agreement_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         source_ref`,
      [agreementId, userId, nextStatus],
    );

    const row = result.rows[0];
    if (!row) {
      throw new RegistryValidationError(
        'AGREEMENT_NOT_FOUND',
        `Contractual agreement ${agreementId} not found for user`,
      );
    }
    return mapAgreementRow(row);
  }
}

export function createPgContractualAgreementRepository(
  queryClient: DatabasePool | SqlQueryClient,
): ContractualAgreementRepository {
  return new PgContractualAgreementRepository(queryClient);
}
