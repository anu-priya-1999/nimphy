import { containsSensitiveValue, isSensitiveKey, isValidCorrelationId } from '@nimphy/domain';
import type { SqlQueryClient } from '../db/types';
import {
  AUDIT_ACTION_REGISTRY,
  type AuditActionCode,
  type AuditActorKind,
  type AuditEntityType,
  type AuditEventInput,
  type AuditRecord,
} from './types';

const ALLOWED_ACTOR_KINDS: ReadonlySet<AuditActorKind> = new Set([
  'user',
  'system',
  'operator',
  'webhook',
]);

const ALLOWED_ENTITY_TYPES: ReadonlySet<AuditEntityType> = new Set([
  'user',
  'business_case',
  'case_revision',
  'calculation_run',
  'rule_pack',
  'subscription',
  'subscription_entitlement',
  'system',
]);

const ALLOWED_TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  'actorUserId',
  'actorKind',
  'action',
  'entityType',
  'entityId',
  'correlationId',
  'details',
]);

const PROHIBITED_DETAIL_KEY_PATTERNS = [
  /email/i,
  /name/i,
  /title/i,
  /password/i,
  /secret/i,
  /token/i,
  /prompt/i,
  /completion/i,
  /card/i,
  /payload/i,
  /raw/i,
  /body/i,
];

const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const MAX_IDENTIFIER_LENGTH = 200;
const MAX_DETAIL_STRING_LENGTH = 2000;

export class AuditValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditValidationError';
  }
}

function validateIdentifier(value: unknown, fieldName: string): void {
  if (value == null) {
    return;
  }
  if (typeof value !== 'string') {
    throw new AuditValidationError(`${fieldName} must be a string when provided.`);
  }
  if (value.length === 0) {
    throw new AuditValidationError(`${fieldName} must not be empty when provided.`);
  }
  if (value.length > MAX_IDENTIFIER_LENGTH) {
    throw new AuditValidationError(
      `${fieldName} exceeds maximum length of ${MAX_IDENTIFIER_LENGTH} characters.`,
    );
  }
  if (CONTROL_CHAR_REGEX.test(value)) {
    throw new AuditValidationError(`${fieldName} must not contain control characters or newlines.`);
  }
}

export function validateAuditEvent(event: AuditEventInput): void {
  // 1. Reject non-object, null, and array event inputs
  if (typeof event !== 'object' || event === null || Array.isArray(event)) {
    throw new AuditValidationError('Audit event must be a non-null, non-array object.');
  }

  // 2. Reject unknown top-level event properties
  for (const key of Object.keys(event)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      throw new AuditValidationError(`Unknown top-level audit event property "${key}".`);
    }
  }

  // 3. Validate actorKind
  if (typeof event.actorKind !== 'string' || !ALLOWED_ACTOR_KINDS.has(event.actorKind)) {
    throw new AuditValidationError(
      `Invalid actor_kind "${String(event.actorKind)}". Must be one of: ${Array.from(ALLOWED_ACTOR_KINDS).join(', ')}`,
    );
  }

  // 4. Validate action code against own properties of allow-list registry (no prototype lookup)
  if (typeof event.action !== 'string' || !Object.hasOwn(AUDIT_ACTION_REGISTRY, event.action)) {
    throw new AuditValidationError(
      `Unknown audit action code "${String(event.action)}". Action is not registered in the audit allow-list.`,
    );
  }

  // 5. Validate entityType if provided
  if (
    event.entityType != null &&
    (typeof event.entityType !== 'string' || !ALLOWED_ENTITY_TYPES.has(event.entityType))
  ) {
    throw new AuditValidationError(
      `Invalid entity_type "${String(event.entityType)}". Must be one of: ${Array.from(ALLOWED_ENTITY_TYPES).join(', ')}`,
    );
  }

  // 6. Validate identifiers (type, length limits, no control characters/newlines)
  validateIdentifier(event.actorUserId, 'actor_user_id');
  validateIdentifier(event.entityId, 'entity_id');

  if (event.correlationId != null) {
    if (typeof event.correlationId !== 'string' || !isValidCorrelationId(event.correlationId)) {
      throw new AuditValidationError(
        'correlation_id must conform to ^[A-Za-z0-9._-]{1,128}$ without control characters.',
      );
    }
  }

  // 7. Validate details against per-action allow-list
  if (event.details != null) {
    if (typeof event.details !== 'object' || Array.isArray(event.details)) {
      throw new AuditValidationError('Audit details must be a non-array JSON object.');
    }

    const actionCode = event.action as AuditActionCode;
    const allowedKeys = new Set<string>(AUDIT_ACTION_REGISTRY[actionCode]);

    for (const [key, value] of Object.entries(event.details)) {
      // Check for disallowed keys
      if (!allowedKeys.has(key)) {
        throw new AuditValidationError(
          `Disallowed detail key "${key}" for action "${event.action}". Allowed keys are: ${Array.from(allowedKeys).join(', ')}`,
        );
      }

      // Check for sensitive / PII key patterns
      if (
        isSensitiveKey(key) ||
        PROHIBITED_DETAIL_KEY_PATTERNS.some((pattern) => pattern.test(key))
      ) {
        throw new AuditValidationError(
          `Prohibited detail key "${key}" detected. Audit log must never contain PII or secret fields.`,
        );
      }

      // Values must be primitive or null (no nested objects or arrays)
      if (
        value !== null &&
        typeof value !== 'string' &&
        typeof value !== 'number' &&
        typeof value !== 'boolean'
      ) {
        throw new AuditValidationError(
          `Invalid detail value type for key "${key}". Values must be primitive scalars (string, number, boolean) or null.`,
        );
      }

      // Reject NaN, Infinity, and -Infinity
      if (typeof value === 'number' && !Number.isFinite(value)) {
        throw new AuditValidationError(`Invalid non-finite number for detail key "${key}".`);
      }

      // Validate string length and fail closed on embedded sensitive/PII values
      if (typeof value === 'string') {
        if (value.length > MAX_DETAIL_STRING_LENGTH) {
          throw new AuditValidationError(
            `Audit detail value for key "${key}" exceeds maximum length of ${MAX_DETAIL_STRING_LENGTH} characters.`,
          );
        }
        if (containsSensitiveValue(value)) {
          throw new AuditValidationError(
            `Sensitive or PII value detected under detail key "${key}". Audit log rejects unsafe values.`,
          );
        }
      }
    }
  }
}

export async function writeAuditEvent(
  client: SqlQueryClient,
  event: AuditEventInput,
): Promise<AuditRecord> {
  validateAuditEvent(event);

  const queryText = `
    SELECT id, at, actor_user_id, actor_kind, action, entity_type, entity_id, correlation_id, details
    FROM nimphy_write_audit_log($1, $2, $3, $4, $5, $6, $7);
  `;

  const values = [
    event.actorUserId ?? null,
    event.actorKind,
    event.action,
    event.entityType ?? null,
    event.entityId ?? null,
    event.correlationId ?? null,
    event.details ? JSON.stringify(event.details) : null,
  ];

  const result = await client.query(queryText, values);
  const row = result.rows[0];
  if (!row) {
    throw new Error('Failed to insert audit log record: no row returned.');
  }

  return {
    id: String(row.id),
    at: row.at instanceof Date ? row.at : new Date(row.at),
    actorUserId: row.actor_user_id,
    actorKind: row.actor_kind,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    correlationId: row.correlation_id,
    details: row.details,
  };
}
