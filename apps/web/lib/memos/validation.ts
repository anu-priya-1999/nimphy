import { parseMemoId, parseRunId, type MemoId, type RunId } from '@nimphy/domain';
import { ApiProblemError, type FieldValidationIssue } from '../api/errors';

const ALLOWED_GENERATE_MEMO_KEYS = new Set<string>(['promptVersion']);

export interface ValidatedGenerateMemoInput {
  readonly promptVersion?: string;
}

export function parseMemoIdParam(raw: string): MemoId {
  try {
    return parseMemoId(raw);
  } catch {
    throw new ApiProblemError('ERR-RES-001', 'Memo not found');
  }
}

export function parseRunIdForMemoParam(raw: string): RunId {
  try {
    return parseRunId(raw);
  } catch {
    throw new ApiProblemError('ERR-RES-001', 'Calculation run not found');
  }
}

export function validateGenerateMemoBody(rawBody: unknown): ValidatedGenerateMemoInput {
  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    throw new ApiProblemError('ERR-VAL-001', 'Request body must be a JSON object', {
      errors: [{ path: '', code: 'ERR-VAL-002', message: 'Expected a JSON object' }],
    });
  }

  const record = rawBody as Record<string, unknown>;
  const issues: FieldValidationIssue[] = [];

  for (const key of Object.keys(record)) {
    if (!ALLOWED_GENERATE_MEMO_KEYS.has(key)) {
      issues.push({
        path: key,
        code: 'ERR-VAL-002',
        message: `Unknown field "${key}"`,
      });
    }
  }

  let promptVersion: string | undefined;
  if ('promptVersion' in record && record.promptVersion !== undefined) {
    if (typeof record.promptVersion !== 'string' || record.promptVersion.trim().length === 0) {
      issues.push({
        path: 'promptVersion',
        code: 'ERR-VAL-002',
        message: 'promptVersion must be a non-empty string when provided',
      });
    } else {
      promptVersion = record.promptVersion.trim();
    }
  }

  if (issues.length > 0) {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', { errors: issues });
  }

  return promptVersion !== undefined ? { promptVersion } : {};
}
