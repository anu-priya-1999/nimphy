import { isProvenance, parseCaseId, type CaseId, type Provenance } from '@nimphy/domain';
import type { EvidenceKind, ListCasesCursor, UpdatableCaseStatus } from '@nimphy/persistence';
import { ApiProblemError, type FieldValidationIssue } from '../api/errors';
import {
  isPlainObject,
  validateCreateCaseBodyResult,
  validateSaveRevisionBodyResult,
  validateUpdateCaseBodyResult,
  type ValidatedCaseConceptDto,
  type ValidatedCaseInputsDto,
  type ValidatedCreateCaseInput,
  type ValidatedFixedCostItemDto,
  type ValidatedMoneyDto,
  type ValidatedProvenancedMoneyDto,
  type ValidatedSaveRevisionInput,
  type ValidatedScenarioInputDto,
  type ValidatedUpdateCaseInput,
  type ValidationResult,
} from './shared-validation';

export type {
  ValidatedCaseConceptDto,
  ValidatedCaseInputsDto,
  ValidatedCreateCaseInput,
  ValidatedFixedCostItemDto,
  ValidatedMoneyDto,
  ValidatedProvenancedMoneyDto,
  ValidatedSaveRevisionInput,
  ValidatedScenarioInputDto,
  ValidatedUpdateCaseInput,
};

const VALID_EVIDENCE_KINDS = new Set<EvidenceKind>(['quote', 'url', 'note', 'document_ref']);
const VALID_UPDATABLE_STATUSES = new Set<UpdatableCaseStatus>(['active', 'archived']);
const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface ValidatedListCasesQuery {
  readonly limit: number;
  readonly cursor: ListCasesCursor | null;
  readonly status?: UpdatableCaseStatus;
}

export interface ValidatedAttachEvidenceInput {
  readonly fieldPath: string | null;
  readonly provenance: Provenance;
  readonly kind: EvidenceKind;
  readonly summary: string;
  readonly sourceRef: string | null;
  readonly capturedAt: string | null;
}

function unwrapValidationResult<T>(result: ValidationResult<T>): T {
  if (!result.ok) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [...result.issues],
    });
  }
  return result.value;
}

function pushIssue(issues: FieldValidationIssue[], path: string, message: string): void {
  issues.push({ path, code: 'ERR-VAL-002', message });
}

function throwIfIssues(issues: FieldValidationIssue[]): void {
  if (issues.length > 0) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', { errors: issues });
  }
}

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
  basePath: string,
  issues: FieldValidationIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowedKeys.has(key)) {
      const path = basePath ? `${basePath}.${key}` : key;
      pushIssue(issues, path, `Unknown field "${key}" is not allowed`);
    }
  }
}

function isValidCalendarDateOnly(value: string): boolean {
  const match = ISO_DATE_ONLY_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export function parseCaseIdParam(raw: string): CaseId {
  try {
    return parseCaseId(raw);
  } catch {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [{ path: 'caseId', code: 'ERR-VAL-002', message: 'caseId must be a valid UUID' }],
    });
  }
}

export function parseRevisionNoParam(raw: string): number {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [
        {
          path: 'revisionNo',
          code: 'ERR-VAL-002',
          message: 'revisionNo must be a positive integer',
        },
      ],
    });
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1 || num > 2_147_483_647) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [
        {
          path: 'revisionNo',
          code: 'ERR-VAL-002',
          message: 'revisionNo is out of supported integer range',
        },
      ],
    });
  }
  return num;
}

export function encodeListCasesCursor(cursor: ListCasesCursor): string {
  const payload = JSON.stringify({
    u: cursor.updatedAt.toISOString(),
    i: cursor.id,
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

export function decodeListCasesCursor(raw: string): ListCasesCursor | null {
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(decoded);
    if (!isPlainObject(parsed)) return null;
    if (typeof parsed.u !== 'string' || typeof parsed.i !== 'string') return null;
    const updatedAt = new Date(parsed.u);
    if (Number.isNaN(updatedAt.getTime())) return null;
    const id = parseCaseId(parsed.i);
    return { updatedAt, id };
  } catch {
    return null;
  }
}

export function validateCreateCaseBody(body: Record<string, unknown>): ValidatedCreateCaseInput {
  return unwrapValidationResult(validateCreateCaseBodyResult(body));
}

export function validateUpdateCaseBody(body: Record<string, unknown>): ValidatedUpdateCaseInput {
  return unwrapValidationResult(validateUpdateCaseBodyResult(body));
}

export function validateListCasesQuery(searchParams: URLSearchParams): ValidatedListCasesQuery {
  const issues: FieldValidationIssue[] = [];

  for (const key of searchParams.keys()) {
    if (key !== 'limit' && key !== 'cursor' && key !== 'status') {
      pushIssue(issues, `query.${key}`, `Unknown query parameter "${key}"`);
    }
  }

  let limit = 20;
  const rawLimit = searchParams.get('limit');
  if (rawLimit !== null) {
    if (!/^[1-9]\d*$/.test(rawLimit)) {
      pushIssue(issues, 'query.limit', 'limit must be an integer between 1 and 100');
    } else {
      const parsed = Number(rawLimit);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 100) {
        pushIssue(issues, 'query.limit', 'limit must be between 1 and 100');
      } else {
        limit = parsed;
      }
    }
  }

  let cursor: ListCasesCursor | null = null;
  const rawCursor = searchParams.get('cursor');
  if (rawCursor !== null && rawCursor.length > 0) {
    cursor = decodeListCasesCursor(rawCursor);
    if (!cursor) {
      pushIssue(issues, 'query.cursor', 'cursor is malformed');
    }
  }

  let status: UpdatableCaseStatus | undefined;
  const rawStatus = searchParams.get('status');
  if (rawStatus !== null) {
    if (!VALID_UPDATABLE_STATUSES.has(rawStatus as UpdatableCaseStatus)) {
      pushIssue(issues, 'query.status', 'status must be either "active" or "archived"');
    } else {
      status = rawStatus as UpdatableCaseStatus;
    }
  }

  throwIfIssues(issues);
  return {
    limit,
    cursor,
    ...(status !== undefined ? { status } : {}),
  };
}

export function validateSaveRevisionBody(
  body: Record<string, unknown>,
): ValidatedSaveRevisionInput {
  return unwrapValidationResult(validateSaveRevisionBodyResult(body));
}

export function validateAttachEvidenceBody(
  body: Record<string, unknown>,
): ValidatedAttachEvidenceInput {
  const issues: FieldValidationIssue[] = [];
  checkUnknownKeys(
    body,
    new Set(['fieldPath', 'provenance', 'kind', 'summary', 'sourceRef', 'capturedAt']),
    '',
    issues,
  );

  let fieldPath: string | null = null;
  if (body.fieldPath !== undefined && body.fieldPath !== null) {
    if (
      typeof body.fieldPath !== 'string' ||
      body.fieldPath.trim().length === 0 ||
      body.fieldPath.length > 200
    ) {
      pushIssue(issues, 'fieldPath', 'fieldPath must be a non-empty string (<= 200) or null');
    } else {
      fieldPath = body.fieldPath.trim();
    }
  }

  if (!isProvenance(body.provenance)) {
    pushIssue(
      issues,
      'provenance',
      'provenance must be one of user_input, official_fact, estimate, assumption',
    );
  }

  if (typeof body.kind !== 'string' || !VALID_EVIDENCE_KINDS.has(body.kind as EvidenceKind)) {
    pushIssue(issues, 'kind', 'kind must be one of quote, url, note, document_ref');
  }

  let summary = '';
  if (typeof body.summary !== 'string') {
    pushIssue(issues, 'summary', 'summary must be a string');
  } else {
    const trimmed = body.summary.trim();
    if (trimmed.length < 1 || trimmed.length > 2000) {
      pushIssue(issues, 'summary', 'summary must be between 1 and 2000 characters');
    } else {
      summary = trimmed;
    }
  }

  let sourceRef: string | null = null;
  if (body.sourceRef !== undefined && body.sourceRef !== null) {
    if (typeof body.sourceRef !== 'string' || body.sourceRef.length > 2000) {
      pushIssue(issues, 'sourceRef', 'sourceRef must be a string (<= 2000) or null');
    } else {
      sourceRef = body.sourceRef;
    }
  }

  let capturedAt: string | null = null;
  if (body.capturedAt !== undefined && body.capturedAt !== null) {
    if (typeof body.capturedAt !== 'string' || !isValidCalendarDateOnly(body.capturedAt)) {
      pushIssue(issues, 'capturedAt', 'capturedAt must be a valid YYYY-MM-DD date or null');
    } else {
      capturedAt = body.capturedAt;
    }
  }

  throwIfIssues(issues);
  return {
    fieldPath,
    provenance: body.provenance as Provenance,
    kind: body.kind as EvidenceKind,
    summary,
    sourceRef,
    capturedAt,
  };
}

export function validateAcknowledgePaidLossParam(raw: string | null): boolean {
  if (raw === null) return false;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
    errors: [
      {
        path: 'query.acknowledgePaidLoss',
        code: 'ERR-VAL-002',
        message: 'acknowledgePaidLoss must be "true" or "false"',
      },
    ],
  });
}
