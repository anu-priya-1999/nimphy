/**
 * @nimphy/persistence
 * Database client, schema migrations, and audit logging infrastructure (STEP-010).
 *
 * Adheres strictly to:
 * - P-01: Pure core, deterministic boundary.
 * - P-02: Simplicity first (modular monolith, lightweight runner without premature ORM).
 * - P-04: Immutability for evidence (triggers, non-updatable audit and revisions).
 * - P-06: Least privilege (separate app and purge roles).
 */

export const PERSISTENCE_MODULE_NAME = 'persistence';
export const PERSISTENCE_MODULE_VERSION = '0.1.0';

// Database Pool & Connection Lifecycle
export { createDatabasePool, closeDatabasePool, sanitizeErrorMessage } from './db/pool';
export type { DatabaseConfig, DatabasePool, DatabaseClient, SqlQueryClient } from './db/types';

// Migrations Runner & Types
export { runMigrations, loadMigrationFiles, computeSha256Checksum } from './migrations/runner';
export {
  finalizeRulePublisherFunction,
  verifyRulePublisherFinalization,
} from './migrations/finalize-rule-publisher';
export type {
  MigrationFile,
  AppliedMigrationRecord,
  MigrationReport,
  MigrationSummaryItem,
  RunMigrationsOptions,
} from './migrations/types';

// Audit Log Writer & Contracts
export { writeAuditEvent, validateAuditEvent, AuditValidationError } from './audit/audit-writer';
export {
  AUDIT_ACTION_REGISTRY,
  type AuditActorKind,
  type AuditEntityType,
  type AuditActionCode,
  type AuditEventInput,
  type AuditRecord,
} from './audit/types';

// User Identity Mapping Repository (STEP-011)
export {
  findUserByIdpSubject,
  findOrCreateUserByIdpSubject,
  createPgUserRepository,
} from './users/user-repository';
export type {
  AppUserStatus,
  AppUserRecord,
  ProvisionUserInput,
  ProvisionUserResult,
  UserRepository,
} from './users/types';

// Database Transaction Helper (STEP-012)
export { withTransaction } from './db/transaction';

// Business Cases, Revisions, Evidence & Purge Repositories (STEP-012)
export {
  PgCaseRepository,
  createPgCaseRepository,
  createPgCaseRepositoryForTransaction,
} from './cases/case-repository';
export {
  purgePendingBusinessCase,
  purgePendingBusinessCaseWithArtifacts,
  runPendingCasePurgeSweep,
  type PurgeCaseResult,
  type ExternalObjectDeleter,
  type PurgeCaseWithArtifactsResult,
  type PurgeSweepResult,
} from './cases/case-purge';
export type {
  BusinessCaseStatus,
  UpdatableCaseStatus,
  EvidenceKind,
  BusinessCaseRecord,
  CaseRevisionSummary,
  CaseRevisionRecord,
  EvidenceItemRecord,
  ListCasesCursor,
  CreateCaseInput,
  ListCasesInput,
  ListCasesResult,
  GetCaseInput,
  GetCaseResult,
  UpdateCaseInput,
  RequestCaseDeletionInput,
  RequestCaseDeletionResult,
  SaveRevisionInput,
  GetRevisionInput,
  GetRevisionByIdInput,
  GetRevisionResult,
  AttachEvidenceInput,
  CaseRepository,
} from './cases/types';

// Idempotency Keys Repository (STEP-012)
export {
  PgIdempotencyRepository,
  createPgIdempotencyRepository,
} from './idempotency/idempotency-repository';

// Rule Pack Repository (STEP-013)
export {
  PgRulePackRepository,
  createPgRulePackRepository,
} from './rule-packs/rule-pack-repository';
export type {
  RulePackDbStatus,
  RulePackRecord,
  RulePackV2Record,
  FindRulePacksCriteria,
  FindRulePacksV2Criteria,
  PublishRulePackDbInput,
  PublishRulePackV2DbInput,
  RulePackRepository,
} from './rule-packs/types';

// Global Publishing Platform Registry, Source, Route & Contractual Repositories (STEP-044 Phase B)
export {
  RegistryValidationError,
  ContractualConflictError,
  PgPlatformRegistryRepository,
  createPgPlatformRegistryRepository,
  PgSourceRegistryRepository,
  createPgSourceRegistryRepository,
  PgDistributionRouteRepository,
  createPgDistributionRouteRepository,
  PgContractualAgreementRepository,
  createPgContractualAgreementRepository,
  PgContractualAmendmentRepository,
  createPgContractualAmendmentRepository,
} from './rules/index';
export type {
  UpsertPlatformRegistryInput,
  PlatformRegistryRepository,
  RegisterSourceInput,
  SourceRegistryRepository,
  UpsertDistributionRouteInput,
  DistributionRouteRepository,
  CreateContractualAgreementInput,
  ContractualAgreementRepository,
  CreateContractualAmendmentInput,
  ContractualAmendmentRepository,
} from './rules/index';

// Calculation Runs & Revision Rule Pack Pinning Repository (STEP-013)
export {
  PgCalculationRepository,
  createPgCalculationRepository,
} from './calculations/calculation-repository';
export type {
  CalculationRunRuleRef,
  CalculationRunRecord,
  CalculationRunWithRulePack,
  FindRunByRequestIdentityInput,
  PinRulePackSelectionInput,
  InsertCalculationRunInput,
  InsertCalculationRunResult,
  GetRunByIdForUserInput,
  CalculationRepository,
} from './calculations/types';
export {
  IdempotencyClaimLostError,
  type IdempotencyClaimResult,
  type IdempotencyClaimInput,
  type IdempotencyCompleteInput,
  type IdempotencyReleaseInput,
  type IdempotencyRepository,
} from './idempotency/types';

// Memos & AI Invocations Repository (STEP-021)
export {
  PgMemoRepository,
  createPgMemoRepository,
  createPgMemoRepositoryForTransaction,
} from './memos/memo-repository';
export type {
  MemoValidationStatus,
  AiInvocationOutcome,
  MemoRecord,
  MemoWithRunContext,
  InsertMemoInput,
  AiInvocationRecord,
  RecordAiInvocationInput,
  MemoRepository,
} from './memos/types';

// Dossiers Repository (STEP-022B)
export {
  PgDossierRepository,
  createPgDossierRepository,
  createPgDossierRepositoryForTransaction,
} from './dossiers/dossier-repository';
export type {
  DossierFormat,
  DossierArtifactKind,
  DossierArtifactRecord,
  DossierUploadIntentStatus,
  DossierUploadIntentRecord,
  PreparePdfUploadIntentInput,
  PreparePdfUploadIntentResult,
  CreateOrReusePdfDossierWithArtifactsInput,
  CreateOrReusePdfDossierWithArtifactsResult,
  DossierRecord,
  DossierWithRunContext,
  CreateDossierSnapshotInput,
  CreateOrReuseDossierSnapshotInput,
  CreateOrReuseDossierSnapshotResult,
  DossierRepository,
} from './dossiers/types';

// Payments Claim/Lease SQL, Historical Entitlement Reader, Subscription Repository & Billing Expansion (STEP-024 / STEP-025 / STEP-028)
export {
  claimPaymentEventForProcessing,
  fetchDuePaymentEventIds,
  persistWebhookEvent,
  claimWebhookEventForProcessing,
  fetchDueWebhookEventIds,
  redactWebhookEventRawBody,
  PgHistoricalCaseEntitlementRepository,
  createPgHistoricalCaseEntitlementRepository,
  PgSubscriptionRepository,
  createPgSubscriptionRepository,
  createPgSubscriptionRepositoryForTransaction,
  PgSubscriptionBillingRepository,
  createPgSubscriptionBillingRepository,
} from './payments/index';
export type {
  PaymentEventProcessingStatus,
  ClaimPaymentEventInput,
  ClaimPaymentEventResult,
  HistoricalCaseEntitlementRepository,
  PersistedPlanTier,
  PersistedBillingInterval,
  PersistedPricingStatus,
  PersistedQuotaPolicyStatus,
  PersistedSubscriptionStatus,
  SubscriptionPlanRecord,
  SubscriptionRecord,
  SubscriptionEntitlementRecord,
  CreatePendingSubscriptionInput,
  SubscriptionRepository,
  PersistedRecurringPaymentStatus,
  PersistedSettlementStatus,
  RecurringPaymentRecord,
  CreateRecurringPaymentInput,
  SettlementRecord,
  CreateSettlementRecordInput,
  WebhookEventRecord,
  PersistWebhookEventInput,
  PersistWebhookEventResult,
  ClaimWebhookEventInput,
  ClaimWebhookEventResult,
  SubscriptionBillingRepository,
} from './payments/index';
