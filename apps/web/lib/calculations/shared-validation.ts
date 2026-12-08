import type {
  BreakEvenCalculationTrace,
  BreakEvenUnreachableReason,
  ScenarioCalculationTrace,
  SensitivityCalculationTrace,
  SensitivityDriver,
  SensitivityDriverConfig,
} from '@nimphy/calc-engine';
import type { BookFormat, CurrencyCode } from '@nimphy/domain';
import type { FieldValidationIssue } from '../cases/shared-validation';

export const CLIENT_SUPPORTED_SENSITIVITY_DRIVERS: readonly SensitivityDriver[] = [
  'units',
  'listPriceMinor',
  'costVariancePercent',
] as const;

const DECIMAL_STRING_RE = /^\d+(?:\.\d+)?$/;
const ALLOWED_RUN_BODY_KEYS = new Set(['sensitivityDrivers']);
const ALLOWED_DRIVER_KEYS = new Set(['driver', 'perturbation']);

export interface MoneyClientDto {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface ScenarioResultClientDto {
  readonly scenarioName: 'low' | 'base' | 'high';
  readonly units: number;
  readonly listPrice: MoneyClientDto;
  readonly revenue: MoneyClientDto;
  readonly grossRoyalty: MoneyClientDto;
  readonly applicableCost: MoneyClientDto;
  readonly netContribution: MoneyClientDto;
}

export interface ScenarioOrderingClientDto {
  readonly areInputsMonotonicallyOrdered: boolean;
  readonly areTotalsMonotonicallyOrdered: boolean;
  readonly netContributionOrderingSatisfied: boolean;
  readonly revenueOrderingSatisfied: boolean;
}

export interface ScenariosResultClientDto {
  readonly low: ScenarioResultClientDto;
  readonly base: ScenarioResultClientDto;
  readonly high: ScenarioResultClientDto;
  readonly ordering: ScenarioOrderingClientDto;
}

export type BreakEvenResultClientDto =
  | {
      readonly reachable: true;
      readonly units: number;
      readonly revenue: MoneyClientDto;
      readonly fixedCost: MoneyClientDto;
      readonly unitContributionMinor: number | null;
    }
  | {
      readonly reachable: false;
      readonly unreachableReason: BreakEvenUnreachableReason;
      readonly fixedCost: MoneyClientDto;
      readonly unitContributionMinor: number | null;
    };

export interface SensitivityRankedDriverClientDto {
  readonly rank: number;
  readonly driver: SensitivityDriver;
  readonly perturbation: number | string;
  readonly baselineValue: number | string;
  readonly lowerValue: number | string;
  readonly upperValue: number | string;
  readonly baselineNetContribution: MoneyClientDto;
  readonly lowerNetContribution: MoneyClientDto;
  readonly upperNetContribution: MoneyClientDto;
  readonly deltaLower: MoneyClientDto;
  readonly deltaUpper: MoneyClientDto;
  readonly impactScore: MoneyClientDto;
}

export interface SensitivityResultClientDto {
  readonly rankingMetric: 'total_net_contribution';
  readonly declaredDrivers: readonly SensitivityDriverConfig[];
  readonly rankedDrivers: readonly SensitivityRankedDriverClientDto[];
}

export interface CalculationTraceClientDto {
  readonly scenarios: {
    readonly low: ScenarioCalculationTrace;
    readonly base: ScenarioCalculationTrace;
    readonly high: ScenarioCalculationTrace;
  };
  readonly breakEven: BreakEvenCalculationTrace;
  readonly sensitivity: SensitivityCalculationTrace;
}

export interface CalculationRunRuleRefClientDto {
  readonly id: string;
  readonly packKey: string;
  readonly version: string;
  readonly contentHash: string;
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
}

export interface CalculationRunClientDto {
  readonly runId: string;
  readonly revisionId: string;
  readonly ruleRef: CalculationRunRuleRefClientDto;
  readonly engineVersion: string;
  readonly asOf: string;
  readonly resultsHash: string;
  readonly scenarios: ScenariosResultClientDto;
  readonly breakEven: BreakEvenResultClientDto;
  readonly sensitivity: SensitivityResultClientDto;
  readonly missingEvidence: readonly string[];
  readonly isIllustrative: true;
  readonly disclaimer: string;
  readonly createdAt: string;
  readonly trace?: CalculationTraceClientDto;
}

export interface RulePackClientDto {
  readonly id: string;
  readonly packKey: string;
  readonly version: string;
  readonly status: 'draft' | 'published' | 'retired';
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly currency: CurrencyCode;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly sourceRef: string;
  readonly sourceRetrievedAt: string;
  readonly content: Record<string, unknown>;
  readonly contentHash: string;
  readonly createdAt: string;
}

export interface RunCalculationRequestBody {
  readonly sensitivityDrivers: readonly SensitivityDriverConfig[];
}

export type ClientRunValidationResult =
  | { readonly ok: true; readonly data: RunCalculationRequestBody }
  | { readonly ok: false; readonly issues: readonly FieldValidationIssue[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDriver(value: unknown): value is SensitivityDriver {
  return (
    typeof value === 'string' &&
    (CLIENT_SUPPORTED_SENSITIVITY_DRIVERS as readonly string[]).includes(value)
  );
}

function normalizeDecimal(raw: string): string {
  const parts = raw.split('.');
  const intPart = parts[0] ?? '0';
  const fracPart = parts[1] ?? '';
  const strippedInt = intPart.replace(/^0+/, '') || '0';
  const strippedFrac = fracPart.replace(/0+$/, '');
  return strippedFrac.length > 0 ? `${strippedInt}.${strippedFrac}` : strippedInt;
}

/**
 * Browser-safe validation for EP-009 POST /api/v1/cases/{caseId}/revisions/{n}/runs.
 * Enforces parity with server `validateRunCalculationBody`.
 */
export function validateRunCalculationRequestBody(rawBody: unknown): ClientRunValidationResult {
  const issues: FieldValidationIssue[] = [];

  if (!isPlainObject(rawBody)) {
    return {
      ok: false,
      issues: [{ path: '', code: 'ERR-VAL-002', message: 'Request body must be a JSON object' }],
    };
  }

  for (const key of Object.keys(rawBody)) {
    if (!ALLOWED_RUN_BODY_KEYS.has(key)) {
      issues.push({
        path: key,
        code: 'ERR-VAL-002',
        message: `Unknown field "${key}" is not allowed`,
      });
    }
  }

  const rawDrivers = rawBody.sensitivityDrivers;
  if (!Array.isArray(rawDrivers)) {
    issues.push({
      path: 'sensitivityDrivers',
      code: 'ERR-VAL-002',
      message: 'sensitivityDrivers must be an array of 1 to 3 items',
    });
    return { ok: false, issues };
  }

  if (rawDrivers.length < 1 || rawDrivers.length > 3) {
    issues.push({
      path: 'sensitivityDrivers',
      code: 'ERR-VAL-002',
      message: 'sensitivityDrivers must contain between 1 and 3 unique drivers',
    });
  }

  const seenDrivers = new Set<SensitivityDriver>();
  const validatedDrivers: SensitivityDriverConfig[] = [];

  for (let i = 0; i < rawDrivers.length; i++) {
    const item = rawDrivers[i];
    const itemPath = `sensitivityDrivers[${i}]`;

    if (!isPlainObject(item)) {
      issues.push({
        path: itemPath,
        code: 'ERR-VAL-002',
        message: 'Each sensitivity driver item must be an object',
      });
      continue;
    }

    for (const key of Object.keys(item)) {
      if (!ALLOWED_DRIVER_KEYS.has(key)) {
        issues.push({
          path: `${itemPath}.${key}`,
          code: 'ERR-VAL-002',
          message: `Unknown field "${key}" is not allowed`,
        });
      }
    }

    const driver = item.driver;
    if (!isDriver(driver)) {
      issues.push({
        path: `${itemPath}.driver`,
        code: 'ERR-VAL-002',
        message: `driver must be one of: ${CLIENT_SUPPORTED_SENSITIVITY_DRIVERS.join(', ')}`,
      });
      continue;
    }

    if (seenDrivers.has(driver)) {
      issues.push({
        path: `${itemPath}.driver`,
        code: 'ERR-VAL-002',
        message: `Duplicate sensitivity driver "${driver}"`,
      });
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
        issues.push({
          path: `${itemPath}.perturbation`,
          code: 'ERR-VAL-002',
          message: `perturbation for "${driver}" must be a strictly positive safe integer`,
        });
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
        issues.push({
          path: `${itemPath}.perturbation`,
          code: 'ERR-VAL-002',
          message:
            'perturbation for "costVariancePercent" must be a decimal string matching /^\\d+(\\.\\d+)?$/ (1..50 chars)',
        });
        continue;
      }
      const normalized = normalizeDecimal(perturbation);
      if (!/[1-9]/.test(normalized)) {
        issues.push({
          path: `${itemPath}.perturbation`,
          code: 'ERR-VAL-002',
          message: 'perturbation for "costVariancePercent" must be strictly greater than 0',
        });
        continue;
      }
      validatedDrivers.push({ driver: 'costVariancePercent', perturbation });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    data: { sensitivityDrivers: validatedDrivers },
  };
}

/**
 * Maps known API problem codes to safe, actionable user-facing messages.
 */
export function mapCalculationApiErrorMessage(code: string, fallbackTitle: string): string {
  switch (code) {
    case 'ERR-AUTH-001':
      return 'Your session has expired. Please sign in again to continue.';
    case 'ERR-AUTH-002':
      return 'Security verification failed. Refresh the page and try again.';
    case 'ERR-RES-001':
      return 'The requested case, revision, or calculation run could not be found.';
    case 'ERR-VAL-001':
    case 'ERR-VAL-002':
      return 'One or more sensitivity driver settings are invalid. Check your inputs and try again.';
    case 'ERR-CALC-001':
      return 'No published Rule Pack matches this marketplace, format, currency, and revision date.';
    case 'ERR-CALC-002':
      return 'One or more calculation inputs fall outside the supported Rule Pack limits or numeric range.';
    case 'ERR-SYS-001':
    default:
      return fallbackTitle || 'An unexpected error occurred while processing the calculation.';
  }
}
