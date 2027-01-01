import type {
  AgreementId,
  AmendmentId,
  BookFormatV2,
  BusinessModel,
  ContractualAgreement,
  ContractualAmendment,
  ContractualCommercialTerms,
  CoverageScope,
  CoverageStatus,
  DistributionRoute,
  FeeBasis,
  PlatformId,
  PlatformRegistryRecord,
  PlatformRegistryStatus,
  ProviderRole,
  PublishingCurrencyCode,
  RouteId,
  SourceAuthorityType,
  SourceId,
  SourceLicensingStatus,
  SourceRegistryRecord,
  SourceType,
  TerritoryCode,
  UserId,
  VerificationStatus,
} from '@nimphy/domain';

export class RegistryValidationError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RegistryValidationError';
    this.code = code;
  }
}

export class ContractualConflictError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ContractualConflictError';
    this.code = code;
  }
}

export interface UpsertPlatformRegistryInput {
  readonly platformId: PlatformId;
  readonly displayName: string;
  readonly ownerEntity: string;
  readonly providerRoles: readonly ProviderRole[];
  readonly supportedFormats: readonly BookFormatV2[];
  readonly supportedTerritories: readonly TerritoryCode[];
  readonly supportedCurrencies: readonly PublishingCurrencyCode[];
  readonly supportedBusinessModels: readonly BusinessModel[];
  readonly configurationMetadata?: Record<string, unknown>;
  readonly status?: PlatformRegistryStatus;
}

export interface PlatformRegistryRepository {
  upsertPlatform(input: UpsertPlatformRegistryInput): Promise<PlatformRegistryRecord>;
  getPlatformById(platformId: PlatformId): Promise<PlatformRegistryRecord | null>;
  listPlatforms(options?: {
    readonly status?: PlatformRegistryStatus;
  }): Promise<readonly PlatformRegistryRecord[]>;
}

export interface RegisterSourceInput {
  readonly platformId: PlatformId;
  readonly authorityType: SourceAuthorityType;
  readonly sourceType: SourceType;
  readonly firstPartyUrl: string | null;
  readonly licenseType: string;
  readonly licensingStatus: SourceLicensingStatus;
  readonly retrievedAt: string;
  readonly lastVerifiedAt: string;
  readonly nextReviewDueAt: string | null;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly supersededBySourceId?: SourceId | null;
  readonly verificationNotes?: string | null;
}

export interface SourceRegistryRepository {
  registerSource(input: RegisterSourceInput): Promise<SourceRegistryRecord>;
  getSourceById(sourceId: SourceId): Promise<SourceRegistryRecord | null>;
  listSourcesForPlatform(platformId: PlatformId): Promise<readonly SourceRegistryRecord[]>;
  supersedeSource(
    sourceId: SourceId,
    supersededBySourceId: SourceId,
  ): Promise<SourceRegistryRecord>;
}

export interface UpsertDistributionRouteInput {
  readonly routeId: RouteId;
  readonly originPlatformId: PlatformId;
  readonly downstreamPlatformId: PlatformId | null;
  readonly hopChain: readonly PlatformId[];
  readonly businessModel: BusinessModel;
  readonly feeBasis: FeeBasis;
  readonly coverageStatus?: CoverageStatus;
}

export interface DistributionRouteRepository {
  upsertRoute(input: UpsertDistributionRouteInput): Promise<DistributionRoute>;
  getRouteById(routeId: RouteId): Promise<DistributionRoute | null>;
  listRoutesForPlatform(platformId: PlatformId): Promise<readonly DistributionRoute[]>;
  updateRouteCoverageStatus(
    routeId: RouteId,
    coverageStatus: CoverageStatus,
  ): Promise<DistributionRoute>;
}

export interface CreateContractualAgreementInput {
  readonly userId: UserId;
  readonly platformId: PlatformId;
  readonly agreementKey: string;
  readonly agreementVersion: number;
  readonly supersedesAgreementId?: AgreementId | null;
  readonly verificationStatus?: VerificationStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly coverageScope: CoverageScope;
  readonly terms: ContractualCommercialTerms;
  readonly contentHash: string;
  readonly sourceRef: string;
}

export interface ContractualAgreementRepository {
  createAgreement(input: CreateContractualAgreementInput): Promise<ContractualAgreement>;
  getAgreementByIdForUser(
    userId: UserId,
    agreementId: AgreementId,
  ): Promise<ContractualAgreement | null>;
  listAgreementsForUser(
    userId: UserId,
    options?: {
      readonly platformId?: PlatformId;
      readonly verificationStatus?: VerificationStatus;
    },
  ): Promise<readonly ContractualAgreement[]>;
  findActiveAgreementsForUser(
    userId: UserId,
    platformId: PlatformId,
    asOf: string,
  ): Promise<readonly ContractualAgreement[]>;
  updateAgreementStatusForUser(
    userId: UserId,
    agreementId: AgreementId,
    nextStatus: VerificationStatus,
  ): Promise<ContractualAgreement>;
}

export interface CreateContractualAmendmentInput {
  readonly userId: UserId;
  readonly agreementId: AgreementId;
  readonly platformId: PlatformId;
  readonly amendmentKey: string;
  readonly amendmentVersion: number;
  readonly supersedesAmendmentId?: AmendmentId | null;
  readonly verificationStatus?: VerificationStatus;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly coverageScope: CoverageScope;
  readonly terms: ContractualCommercialTerms;
  readonly contentHash: string;
  readonly executedEvidenceRef: string;
}

export interface ContractualAmendmentRepository {
  createAmendment(input: CreateContractualAmendmentInput): Promise<ContractualAmendment>;
  getAmendmentByIdForUser(
    userId: UserId,
    amendmentId: AmendmentId,
  ): Promise<ContractualAmendment | null>;
  listAmendmentsForAgreement(
    userId: UserId,
    agreementId: AgreementId,
  ): Promise<readonly ContractualAmendment[]>;
  findActiveAmendmentsForAgreement(
    userId: UserId,
    agreementId: AgreementId,
    asOf: string,
  ): Promise<readonly ContractualAmendment[]>;
  updateAmendmentStatusForUser(
    userId: UserId,
    amendmentId: AmendmentId,
    nextStatus: VerificationStatus,
  ): Promise<ContractualAmendment>;
}
