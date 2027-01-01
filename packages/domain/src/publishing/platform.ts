import type { PlatformId, TerritoryCode } from '../identifiers/branded-ids';
import type { PublishingCurrencyCode } from '../money/currency';
import type { BookFormatV2 } from '../types';

/**
 * Role a publishing platform plays in the distribution chain (ADR-030).
 */
export const PROVIDER_ROLES = Object.freeze([
  'direct_retailer',
  'pod_network',
  'aggregator',
  'subscription_pool',
  'library_lending',
  'audiobook_distributor',
] as const);
export type ProviderRole = (typeof PROVIDER_ROLES)[number];

export function isProviderRole(value: unknown): value is ProviderRole {
  return typeof value === 'string' && (PROVIDER_ROLES as readonly string[]).includes(value);
}

/**
 * Economic business model governing a distribution configuration (ADR-030).
 */
export const BUSINESS_MODELS = Object.freeze([
  'retail_sale',
  'wholesale_discount',
  'net_profit_split',
  'aggregator_pass_through',
  'pool_consumption',
  'library_lending',
] as const);
export type BusinessModel = (typeof BUSINESS_MODELS)[number];

export function isBusinessModel(value: unknown): value is BusinessModel {
  return typeof value === 'string' && (BUSINESS_MODELS as readonly string[]).includes(value);
}

/**
 * Configuration-level coverage maturity lifecycle (ADR-030, OQ-005).
 */
export const COVERAGE_STATUSES = Object.freeze([
  'discovered',
  'source_verified',
  'model_validated',
  'production_supported',
  'pending_verification',
  'unsupported_awaiting_evidence',
] as const);
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export function isCoverageStatus(value: unknown): value is CoverageStatus {
  return typeof value === 'string' && (COVERAGE_STATUSES as readonly string[]).includes(value);
}

/**
 * Contractual eligibility requirement for a configuration (ADR-030).
 */
export const CONTRACTUAL_ELIGIBILITIES = Object.freeze([
  'public_standard',
  'requires_exclusivity',
  'requires_contractual_agreement',
] as const);
export type ContractualEligibility = (typeof CONTRACTUAL_ELIGIBILITIES)[number];

export function isContractualEligibility(value: unknown): value is ContractualEligibility {
  return (
    typeof value === 'string' && (CONTRACTUAL_ELIGIBILITIES as readonly string[]).includes(value)
  );
}

/**
 * Explicit separation between documented deterministic rates and estimated pool/lending values (P-07).
 */
export const VALUE_KINDS = Object.freeze(['documented', 'estimated'] as const);
export type ValueKind = (typeof VALUE_KINDS)[number];

export function isValueKind(value: unknown): value is ValueKind {
  return typeof value === 'string' && (VALUE_KINDS as readonly string[]).includes(value);
}

export interface PlatformCapabilitySummary {
  readonly platformId: PlatformId;
  readonly displayName: string;
  readonly providerRoles: readonly ProviderRole[];
  readonly supportedFormats: readonly BookFormatV2[];
  readonly supportedTerritories: readonly TerritoryCode[];
  readonly supportedCurrencies: readonly PublishingCurrencyCode[];
}

export const PLATFORM_REGISTRY_STATUSES = Object.freeze([
  'active',
  'deprecated',
  'suspended',
] as const);
export type PlatformRegistryStatus = (typeof PLATFORM_REGISTRY_STATUSES)[number];

export function isPlatformRegistryStatus(value: unknown): value is PlatformRegistryStatus {
  return (
    typeof value === 'string' && (PLATFORM_REGISTRY_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Canonical platform registry entry (ADR-030, STEP-044 Phase B).
 * Note: Platform support is configuration-specific (via distribution routes & rule packs),
 * never a blanket platform-level boolean.
 */
export interface PlatformRegistryRecord {
  readonly platformId: PlatformId;
  readonly displayName: string;
  readonly ownerEntity: string;
  readonly providerRoles: readonly ProviderRole[];
  readonly supportedFormats: readonly BookFormatV2[];
  readonly supportedTerritories: readonly TerritoryCode[];
  readonly supportedCurrencies: readonly PublishingCurrencyCode[];
  readonly supportedBusinessModels: readonly BusinessModel[];
  readonly configurationMetadata: Record<string, unknown>;
  readonly status: PlatformRegistryStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/**
 * Authority classification for source records (OQ-006, ADR-030 §4G).
 * Third-party datasets must never independently authorize production rules.
 */
export const SOURCE_AUTHORITY_TYPES = Object.freeze([
  'official_first_party_doc',
  'official_partner_api',
  'authorized_contractual_evidence',
  'third_party_reference_only',
] as const);
export type SourceAuthorityType = (typeof SOURCE_AUTHORITY_TYPES)[number];

export function isSourceAuthorityType(value: unknown): value is SourceAuthorityType {
  return typeof value === 'string' && (SOURCE_AUTHORITY_TYPES as readonly string[]).includes(value);
}

export const SOURCE_TYPES = Object.freeze([
  'official_help_doc',
  'official_rate_card',
  'partner_api',
  'contractual_evidence',
  'third_party_dataset',
] as const);
export type SourceType = (typeof SOURCE_TYPES)[number];

export function isSourceType(value: unknown): value is SourceType {
  return typeof value === 'string' && (SOURCE_TYPES as readonly string[]).includes(value);
}

export const SOURCE_LICENSING_STATUSES = Object.freeze([
  'verified_official',
  'authorized_contractual',
  'reference_only',
  'unverified',
] as const);
export type SourceLicensingStatus = (typeof SOURCE_LICENSING_STATUSES)[number];

export function isSourceLicensingStatus(value: unknown): value is SourceLicensingStatus {
  return (
    typeof value === 'string' && (SOURCE_LICENSING_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Returns true if and only if the source authority and licensing status are eligible
 * to ground production Rule Packs (excludes third-party reference datasets & unverified sources).
 */
export function isSourceAuthoritativeForProduction(
  authorityType: SourceAuthorityType,
  licensingStatus: SourceLicensingStatus,
): boolean {
  if (authorityType === 'third_party_reference_only') {
    return false;
  }
  return licensingStatus === 'verified_official' || licensingStatus === 'authorized_contractual';
}

export interface SourceRegistryRecord {
  readonly sourceId: import('../identifiers/branded-ids').SourceId;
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
  readonly supersededBySourceId: import('../identifiers/branded-ids').SourceId | null;
  readonly verificationNotes: string | null;
  readonly createdAt: Date;
}
