import {
  coverageScopesOverlap,
  effectivePeriodsOverlap,
  isVerificationStatus,
  parseAgreementId,
  parseAmendmentId,
  parsePlatformId,
  parseUserId,
  validateAmendmentScopeInheritance,
  type AgreementId,
  type AmendmentId,
  type ContractualAgreement,
  type ContractualAmendment,
  type ContractualCommercialTerms,
  type CoverageScope,
  type UserId,
  type VerificationStatus,
} from '@nimphy/domain';
import type { DatabasePool, SqlQueryClient } from '../db/types';
import { PgContractualAgreementRepository } from './pg-contractual-agreement-repository';
import {
  ContractualConflictError,
  type ContractualAmendmentRepository,
  type CreateContractualAmendmentInput,
  RegistryValidationError,
} from './types';

interface ContractualAmendmentRow {
  id: string;
  user_id: string;
  agreement_id: string;
  platform_id: string;
  amendment_key: string;
  amendment_version: number;
  supersedes_amendment_id: string | null;
  verification_status: string;
  effective_from: string;
  effective_to: string | null;
  coverage_scope: CoverageScope;
  terms: ContractualCommercialTerms;
  content_hash: string;
  executed_evidence_ref: string;
}

function mapAmendmentRow(row: ContractualAmendmentRow): ContractualAmendment {
  if (!isVerificationStatus(row.verification_status)) {
    throw new RegistryValidationError(
      'INVALID_VERIFICATION_STATUS',
      `Invalid verification_status "${row.verification_status}"`,
    );
  }
  return {
    id: parseAmendmentId(row.id),
    userId: parseUserId(row.user_id),
    agreementId: parseAgreementId(row.agreement_id),
    platformId: parsePlatformId(row.platform_id),
    amendmentKey: row.amendment_key,
    amendmentVersion: row.amendment_version,
    supersedesAmendmentId: row.supersedes_amendment_id
      ? parseAmendmentId(row.supersedes_amendment_id)
      : null,
    verificationStatus: row.verification_status,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    coverageScope: row.coverage_scope,
    terms: row.terms,
    contentHash: row.content_hash,
    executedEvidenceRef: row.executed_evidence_ref,
  };
}

export class PgContractualAmendmentRepository implements ContractualAmendmentRepository {
  private readonly queryClient: SqlQueryClient;
  private readonly agreementRepo: PgContractualAgreementRepository;

  constructor(queryClient: DatabasePool | SqlQueryClient) {
    this.queryClient = queryClient as SqlQueryClient;
    this.agreementRepo = new PgContractualAgreementRepository(queryClient);
  }

  private async assertNoOverlappingVerifiedAmendments(params: {
    readonly userId: UserId;
    readonly agreementId: AgreementId;
    readonly effectiveFrom: string;
    readonly effectiveTo: string | null;
    readonly coverageScope: CoverageScope;
    readonly excludeAmendmentId?: AmendmentId | null;
    readonly supersedesAmendmentId?: AmendmentId | null;
  }): Promise<void> {
    const existing = await this.listAmendmentsForAgreement(params.userId, params.agreementId);
    for (const candidate of existing) {
      if (candidate.verificationStatus !== 'verified') {
        continue;
      }
      if (params.excludeAmendmentId && candidate.id === params.excludeAmendmentId) {
        continue;
      }
      if (params.supersedesAmendmentId && candidate.id === params.supersedesAmendmentId) {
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
          'AMENDMENT_OVERLAP_CONFLICT',
          `Verified contractual amendment "${candidate.amendmentKey}" v${candidate.amendmentVersion} (${candidate.id}) overlaps in scope and effective period.`,
        );
      }
    }
  }

  async createAmendment(input: CreateContractualAmendmentInput): Promise<ContractualAmendment> {
    if (input.effectiveTo !== null && input.effectiveTo <= input.effectiveFrom) {
      throw new RegistryValidationError(
        'INVALID_EFFECTIVE_PERIOD',
        'effectiveTo must be strictly after effectiveFrom',
      );
    }

    const parent: ContractualAgreement | null = await this.agreementRepo.getAgreementByIdForUser(
      input.userId,
      input.agreementId,
    );
    if (!parent) {
      throw new RegistryValidationError(
        'PARENT_AGREEMENT_NOT_FOUND',
        `Parent agreement ${input.agreementId} not found for user`,
      );
    }

    const inheritanceIssues = validateAmendmentScopeInheritance(parent, {
      userId: input.userId,
      platformId: input.platformId,
      coverageScope: input.coverageScope,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo,
    });
    if (inheritanceIssues.length > 0) {
      throw new RegistryValidationError(
        'AMENDMENT_SCOPE_INHERITANCE_VIOLATION',
        inheritanceIssues.join(' '),
      );
    }

    const status = input.verificationStatus ?? 'pending_verification';
    if (status === 'verified') {
      await this.assertNoOverlappingVerifiedAmendments({
        userId: input.userId,
        agreementId: input.agreementId,
        effectiveFrom: input.effectiveFrom,
        effectiveTo: input.effectiveTo,
        coverageScope: input.coverageScope,
        supersedesAmendmentId: input.supersedesAmendmentId ?? null,
      });
    }

    const result = await this.queryClient.query<ContractualAmendmentRow>(
      `INSERT INTO public.contractual_amendments (
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from,
         effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10::jsonb, $11::jsonb, $12, $13
       )
       RETURNING
         id,
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref`,
      [
        input.userId,
        input.agreementId,
        input.platformId,
        input.amendmentKey,
        input.amendmentVersion,
        input.supersedesAmendmentId ?? null,
        status,
        input.effectiveFrom,
        input.effectiveTo,
        JSON.stringify(input.coverageScope),
        JSON.stringify(input.terms),
        input.contentHash,
        input.executedEvidenceRef,
      ],
    );

    const row = result.rows[0];
    if (!row) {
      throw new Error('Failed to create contractual amendment');
    }
    return mapAmendmentRow(row);
  }

  async getAmendmentByIdForUser(
    userId: UserId,
    amendmentId: AmendmentId,
  ): Promise<ContractualAmendment | null> {
    const result = await this.queryClient.query<ContractualAmendmentRow>(
      `SELECT
         id,
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref
       FROM public.contractual_amendments
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [amendmentId, userId],
    );
    const row = result.rows[0];
    return row ? mapAmendmentRow(row) : null;
  }

  async listAmendmentsForAgreement(
    userId: UserId,
    agreementId: AgreementId,
  ): Promise<readonly ContractualAmendment[]> {
    const result = await this.queryClient.query<ContractualAmendmentRow>(
      `SELECT
         id,
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref
       FROM public.contractual_amendments
       WHERE user_id = $1 AND agreement_id = $2
       ORDER BY amendment_key ASC, amendment_version DESC`,
      [userId, agreementId],
    );
    return result.rows.map(mapAmendmentRow);
  }

  async findActiveAmendmentsForAgreement(
    userId: UserId,
    agreementId: AgreementId,
    asOf: string,
  ): Promise<readonly ContractualAmendment[]> {
    const result = await this.queryClient.query<ContractualAmendmentRow>(
      `SELECT
         id,
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref
       FROM public.contractual_amendments
       WHERE user_id = $1
         AND agreement_id = $2
         AND verification_status = 'verified'
         AND effective_from <= $3::date
         AND (effective_to IS NULL OR effective_to >= $3::date)
       ORDER BY amendment_key ASC, amendment_version DESC`,
      [userId, agreementId, asOf],
    );
    return result.rows.map(mapAmendmentRow);
  }

  async updateAmendmentStatusForUser(
    userId: UserId,
    amendmentId: AmendmentId,
    nextStatus: VerificationStatus,
  ): Promise<ContractualAmendment> {
    const existing = await this.getAmendmentByIdForUser(userId, amendmentId);
    if (!existing) {
      throw new RegistryValidationError(
        'AMENDMENT_NOT_FOUND',
        `Contractual amendment ${amendmentId} not found for user`,
      );
    }

    if (nextStatus === 'verified' && existing.verificationStatus !== 'verified') {
      await this.assertNoOverlappingVerifiedAmendments({
        userId,
        agreementId: existing.agreementId,
        effectiveFrom: existing.effectiveFrom,
        effectiveTo: existing.effectiveTo,
        coverageScope: existing.coverageScope,
        excludeAmendmentId: existing.id,
        supersedesAmendmentId: existing.supersedesAmendmentId,
      });
    }

    const result = await this.queryClient.query<ContractualAmendmentRow>(
      `UPDATE public.contractual_amendments
       SET verification_status = $3
       WHERE id = $1 AND user_id = $2
       RETURNING
         id,
         user_id,
         agreement_id,
         platform_id,
         amendment_key,
         amendment_version,
         supersedes_amendment_id,
         verification_status,
         effective_from::text AS effective_from,
         effective_to::text AS effective_to,
         coverage_scope,
         terms,
         content_hash,
         executed_evidence_ref`,
      [amendmentId, userId, nextStatus],
    );

    const row = result.rows[0];
    if (!row) {
      throw new RegistryValidationError(
        'AMENDMENT_NOT_FOUND',
        `Contractual amendment ${amendmentId} not found for user`,
      );
    }
    return mapAmendmentRow(row);
  }
}

export function createPgContractualAmendmentRepository(
  queryClient: DatabasePool | SqlQueryClient,
): ContractualAmendmentRepository {
  return new PgContractualAmendmentRepository(queryClient);
}
