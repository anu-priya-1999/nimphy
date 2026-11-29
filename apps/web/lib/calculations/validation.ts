import {
  SUPPORTED_SENSITIVITY_DRIVERS,
  isSensitivityDriver,
  type SensitivityDriver,
  type SensitivityDriverConfig,
} from '@nimphy/calc-engine';
import {
  hashCanonicalJson,
  parseRulePackId,
  parseRunId,
  type RulePackId,
  type RunId,
} from '@nimphy/domain';
import { ApiProblemError, type FieldValidationIssue } from '../api/errors';

const DECIMAL_STRING_RE = /^\d+(?:\.\d+)?$/;
const ALLOWED_RUN_BODY_KEYS = new Set(['sensitivityDrivers']);
const ALLOWED_DRIVER_KEYS = new Set(['driver', 'perturbation']);
const ALLOWED_GET_RUN_QUERY_KEYS = new Set(['include']);

export interface ValidatedRunCalculationInput {
  readonly sensitivityDrivers: readonly SensitivityDriverConfig[];
  readonly normalizedSensitivityDrivers: readonly SensitivityDriverConfig[];
  readonly requestParamsHash: string;
}

export interface ValidatedGetRunQuery {
  readonly includeTrace: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/**
 * Normalizes a non-negative decimal string without floating-point arithmetic.
 * Example: "010.500" -> "10.5", "010.00" -> "10", "00.050" -> "0.05".
 */
export function normalizeCanonicalDecimalString(raw: string): string {
  const parts = raw.split('.');
  const intPart = parts[0] ?? '0';
  const fracPart = parts[1] ?? '';

  const strippedInt = intPart.replace(/^0+/, '') || '0';
  const strippedFrac = fracPart.replace(/0+$/, '');

  return strippedFrac.length > 0 ? `${strippedInt}.${strippedFrac}` : strippedInt;
}

function isStrictlyPositiveDecimalString(normalized: string): boolean {
  return /[1-9]/.test(normalized);
}

export function parseRunIdParam(raw: string): RunId {
  try {
    return parseRunId(raw);
  } catch {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [{ path: 'runId', code: 'ERR-VAL-002', message: 'runId must be a valid UUID' }],
    });
  }
}

export function parseRulePackIdParam(raw: string): RulePackId {
  try {
    return parseRulePackId(raw);
  } catch {
    throw new ApiProblemError('ERR-VAL-001', 'Validation failed', {
      errors: [{ path: 'packId', code: 'ERR-VAL-002', message: 'packId must be a valid UUID' }],
    });
  }
}

export function validateGetRunQuery(searchParams: URLSearchParams): ValidatedGetRunQuery {
  const issues: FieldValidationIssue[] = [];

  for (const key of searchParams.keys()) {
    if (!ALLOWED_GET_RUN_QUERY_KEYS.has(key)) {
      pushIssue(issues, `query.${key}`, `Unknown query parameter "${key}" is not allowed`);
    }
  }

  const includeValues = searchParams.getAll('include');
  let includeTrace = false;

  if (includeValues.length > 1) {
    pushIssue(issues, 'query.include', 'Query parameter "include" must not be repeated');
  } else if (includeValues.length === 1) {
    const val = includeValues[0];
    if (val === 'trace') {
      includeTrace = true;
    } else {
      pushIssue(issues, 'query.include', 'Query parameter "include" must be "trace"');
    }
  }

  throwIfIssues(issues);
  return { includeTrace };
}

export function validateRunCalculationBody(
  rawBody: Record<string, unknown>,
): ValidatedRunCalculationInput {
  const issues: FieldValidationIssue[] = [];
  checkUnknownKeys(rawBody, ALLOWED_RUN_BODY_KEYS, '', issues);

  const rawDrivers = rawBody.sensitivityDrivers;
  if (!Array.isArray(rawDrivers)) {
    pushIssue(issues, 'sensitivityDrivers', 'sensitivityDrivers must be an array of 1 to 3 items');
    throwIfIssues(issues);
    throw new Error('Unreachable');
  }

  if (rawDrivers.length < 1 || rawDrivers.length > 3) {
    pushIssue(
      issues,
      'sensitivityDrivers',
      'sensitivityDrivers must contain between 1 and 3 unique drivers',
    );
  }

  const seenDrivers = new Set<SensitivityDriver>();
  const validatedDrivers: SensitivityDriverConfig[] = [];

  for (let i = 0; i < rawDrivers.length; i++) {
    const item = rawDrivers[i];
    const itemPath = `sensitivityDrivers[${i}]`;
    if (!isPlainObject(item)) {
      pushIssue(issues, itemPath, 'Each sensitivity driver item must be an object');
      continue;
    }

    checkUnknownKeys(item, ALLOWED_DRIVER_KEYS, itemPath, issues);

    const driver = item.driver;
    if (!isSensitivityDriver(driver)) {
      pushIssue(
        issues,
        `${itemPath}.driver`,
        `driver must be one of: ${SUPPORTED_SENSITIVITY_DRIVERS.join(', ')}`,
      );
      continue;
    }

    if (seenDrivers.has(driver)) {
      pushIssue(issues, `${itemPath}.driver`, `Duplicate sensitivity driver "${driver}"`);
      continue;
    }
    seenDrivers.add(driver);

    const perturbation = item.perturbation;
    if (driver === 'units' || driver === 'listPriceMinor') {
      if (
        typeof perturbation !== 'number' ||
        !Number.isSafeInteger(perturbation) ||
        perturbation <= 0
      ) {
        pushIssue(
          issues,
          `${itemPath}.perturbation`,
          `perturbation for "${driver}" must be a strictly positive safe integer`,
        );
        continue;
      }
      validatedDrivers.push({ driver, perturbation });
    } else {
      if (
        typeof perturbation !== 'string' ||
        perturbation.length < 1 ||
        perturbation.length > 50 ||
        !DECIMAL_STRING_RE.test(perturbation)
      ) {
        pushIssue(
          issues,
          `${itemPath}.perturbation`,
          'perturbation for "costVariancePercent" must be a decimal string matching /^\\d+(\\.\\d+)?$/ (1..50 chars)',
        );
        continue;
      }
      const normalized = normalizeCanonicalDecimalString(perturbation);
      if (!isStrictlyPositiveDecimalString(normalized)) {
        pushIssue(
          issues,
          `${itemPath}.perturbation`,
          'perturbation for "costVariancePercent" must be strictly greater than 0',
        );
        continue;
      }
      validatedDrivers.push({ driver: 'costVariancePercent', perturbation });
    }
  }

  throwIfIssues(issues);

  // Normalize for canonical request_params_hash (ADR-025):
  // Sort by driver UTF-16 code-point order and normalize costVariancePercent to canonical decimal string.
  const normalizedSensitivityDrivers: SensitivityDriverConfig[] = validatedDrivers
    .map((cfg): SensitivityDriverConfig => {
      if (cfg.driver === 'costVariancePercent') {
        return {
          driver: 'costVariancePercent',
          perturbation: normalizeCanonicalDecimalString(cfg.perturbation),
        };
      }
      return { driver: cfg.driver, perturbation: cfg.perturbation };
    })
    .sort((a, b) => (a.driver < b.driver ? -1 : a.driver > b.driver ? 1 : 0));

  const requestParamsHash = hashCanonicalJson({
    requestParamsSchemaVersion: 1,
    sensitivityDrivers: normalizedSensitivityDrivers,
  });

  return {
    sensitivityDrivers: validatedDrivers,
    normalizedSensitivityDrivers,
    requestParamsHash,
  };
}
