import { parseCaseId, type CaseId } from '@nimphy/domain';
import type { ListCasesCursor, UpdatableCaseStatus } from '@nimphy/persistence';
import { ApiProblemError, type FieldValidationIssue } from '../api/errors';
import {
  isPlainObject,
  validateAttachEvidenceBodyResult,
  validateCreateCaseBodyResult,
  validateSaveRevisionBodyResult,
  validateUpdateCaseBodyResult,
  type EvidenceKindDto,
  type ValidatedAdditionalUnitCostDto,
  type ValidatedAttachEvidenceInput,
  type ValidatedCaseConceptDto,
  type ValidatedCaseInputsCommonDto,
  type ValidatedCaseInputsDto,
  type ValidatedCaseInputsV1Dto,
  type ValidatedCaseInputsV2Dto,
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
  EvidenceKindDto,
  ValidatedAdditionalUnitCostDto,
  ValidatedAttachEvidenceInput,
  ValidatedCaseConceptDto,
  ValidatedCaseInputsCommonDto,
  ValidatedCaseInputsDto,
  ValidatedCaseInputsV1Dto,
  ValidatedCaseInputsV2Dto,
  ValidatedCreateCaseInput,
  ValidatedFixedCostItemDto,
  ValidatedMoneyDto,
  ValidatedProvenancedMoneyDto,
  ValidatedSaveRevisionInput,
  ValidatedScenarioInputDto,
  ValidatedUpdateCaseInput,
};

const VALID_UPDATABLE_STATUSES = new Set<UpdatableCaseStatus>(['active', 'archived']);

export interface ValidatedListCasesQuery {
  readonly limit: number;
  readonly cursor: ListCasesCursor | null;
  readonly status?: UpdatableCaseStatus;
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
  return unwrapValidationResult(validateAttachEvidenceBodyResult(body));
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
