import {
  isBookFormat,
  isProvenance,
  isSupportedCurrency,
  type BookFormat,
  type CurrencyCode,
  type Provenance,
  type ScenarioName,
} from '@nimphy/domain';

export type UpdatableCaseStatus = 'active' | 'archived';

export interface FieldValidationIssue {
  readonly path: string;
  readonly code: 'ERR-VAL-002';
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly FieldValidationIssue[] };

export interface ValidatedCreateCaseInput {
  readonly title: string;
}

export interface ValidatedUpdateCaseInput {
  readonly title?: string;
  readonly status?: UpdatableCaseStatus;
}

export interface ValidatedMoneyDto {
  readonly amountMinor: number;
  readonly currency: CurrencyCode;
}

export interface ValidatedProvenancedMoneyDto {
  readonly value: ValidatedMoneyDto;
  readonly provenance: Provenance;
  readonly evidenceRefs?: readonly string[];
}

export interface ValidatedFixedCostItemDto extends ValidatedProvenancedMoneyDto {
  readonly label: string;
}

export interface ValidatedScenarioInputDto {
  readonly units: number;
  readonly listPriceMinor: number;
  readonly costVariancePercent?: string;
}

export interface ValidatedCaseConceptDto {
  readonly title?: string;
  readonly genre?: string;
  readonly notes?: string;
}

export interface ValidatedCaseInputsDto {
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly concept?: ValidatedCaseConceptDto;
  readonly pageCount?: number;
  readonly fileSizeMb?: string;
  readonly listPrice: ValidatedProvenancedMoneyDto;
  readonly unitProductionCost?: ValidatedProvenancedMoneyDto;
  readonly fixedCosts: readonly ValidatedFixedCostItemDto[];
  readonly scenarios: Record<ScenarioName, ValidatedScenarioInputDto>;
}

export interface ValidatedSaveRevisionInput {
  readonly inputsSchemaVersion: 1;
  readonly inputs: ValidatedCaseInputsDto;
}

const VALID_UPDATABLE_STATUSES = new Set<UpdatableCaseStatus>(['active', 'archived']);
const POSITIVE_DECIMAL_RE = /^(?:0\.[0-9]*[1-9][0-9]*|[1-9][0-9]*(?:\.[0-9]+)?)$/;
const COST_VARIANCE_RE = /^-?\d+(?:\.\d+)?$/;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pushIssue(issues: FieldValidationIssue[], path: string, message: string): void {
  issues.push({ path, code: 'ERR-VAL-002', message });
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

export function validateCreateCaseBodyResult(
  body: Record<string, unknown>,
): ValidationResult<ValidatedCreateCaseInput> {
  const issues: FieldValidationIssue[] = [];
  checkUnknownKeys(body, new Set(['title']), '', issues);

  if (typeof body.title !== 'string') {
    pushIssue(issues, 'title', 'title must be a string');
  } else {
    const trimmed = body.title.trim();
    if (trimmed.length < 1 || trimmed.length > 200) {
      pushIssue(issues, 'title', 'title must be between 1 and 200 characters');
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: { title: (body.title as string).trim() } };
}

export function validateUpdateCaseBodyResult(
  body: Record<string, unknown>,
): ValidationResult<ValidatedUpdateCaseInput> {
  const issues: FieldValidationIssue[] = [];
  checkUnknownKeys(body, new Set(['title', 'status']), '', issues);

  if (body.title === undefined && body.status === undefined) {
    pushIssue(issues, 'body', 'At least one of title or status must be provided');
  }

  let title: string | undefined;
  if (body.title !== undefined) {
    if (typeof body.title !== 'string') {
      pushIssue(issues, 'title', 'title must be a string');
    } else {
      const trimmed = body.title.trim();
      if (trimmed.length < 1 || trimmed.length > 200) {
        pushIssue(issues, 'title', 'title must be between 1 and 200 characters');
      } else {
        title = trimmed;
      }
    }
  }

  let status: UpdatableCaseStatus | undefined;
  if (body.status !== undefined) {
    if (
      typeof body.status !== 'string' ||
      !VALID_UPDATABLE_STATUSES.has(body.status as UpdatableCaseStatus)
    ) {
      pushIssue(issues, 'status', 'status must be either "active" or "archived"');
    } else {
      status = body.status as UpdatableCaseStatus;
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      ...(title !== undefined ? { title } : {}),
      ...(status !== undefined ? { status } : {}),
    },
  };
}

function validateEvidenceRefs(
  rawRefs: unknown,
  path: string,
  issues: FieldValidationIssue[],
): readonly string[] | undefined {
  if (rawRefs === undefined) return undefined;
  if (!Array.isArray(rawRefs)) {
    pushIssue(issues, path, 'evidenceRefs must be an array of strings');
    return undefined;
  }
  if (rawRefs.length > 50) {
    pushIssue(issues, path, 'evidenceRefs cannot exceed 50 entries');
    return undefined;
  }
  const refs: string[] = [];
  for (let i = 0; i < rawRefs.length; i++) {
    const item = rawRefs[i];
    if (typeof item !== 'string' || item.trim().length === 0 || item.length > 200) {
      pushIssue(issues, `${path}[${i}]`, 'Each evidenceRef must be a non-empty string (<= 200)');
    } else {
      refs.push(item.trim());
    }
  }
  return refs;
}

function validateProvenancedMoney(
  raw: unknown,
  path: string,
  allowZero: boolean,
  expectedCurrency: CurrencyCode | null,
  issues: FieldValidationIssue[],
): ValidatedProvenancedMoneyDto | null {
  if (!isPlainObject(raw)) {
    pushIssue(issues, path, 'Must be an object with value and provenance');
    return null;
  }

  checkUnknownKeys(raw, new Set(['value', 'provenance', 'evidenceRefs']), path, issues);

  let amountMinor = 0;
  let currency: CurrencyCode | null = null;
  if (!isPlainObject(raw.value)) {
    pushIssue(issues, `${path}.value`, 'value must be a Money object');
  } else {
    checkUnknownKeys(raw.value, new Set(['amountMinor', 'currency']), `${path}.value`, issues);
    if (
      typeof raw.value.amountMinor !== 'number' ||
      !Number.isSafeInteger(raw.value.amountMinor) ||
      (allowZero ? raw.value.amountMinor < 0 : raw.value.amountMinor <= 0)
    ) {
      pushIssue(
        issues,
        `${path}.value.amountMinor`,
        allowZero ? 'amountMinor must be a non-negative safe integer' : 'amountMinor must be > 0',
      );
    } else {
      amountMinor = raw.value.amountMinor;
    }

    if (!isSupportedCurrency(raw.value.currency)) {
      pushIssue(issues, `${path}.value.currency`, 'Unsupported currency code');
    } else {
      currency = raw.value.currency;
      if (expectedCurrency && currency !== expectedCurrency) {
        pushIssue(
          issues,
          `${path}.value.currency`,
          `Currency must match listPrice currency (${expectedCurrency})`,
        );
      }
    }
  }

  let provenance: Provenance | null = null;
  if (!isProvenance(raw.provenance)) {
    pushIssue(
      issues,
      `${path}.provenance`,
      'provenance must be one of user_input, official_fact, estimate, assumption',
    );
  } else {
    provenance = raw.provenance;
  }

  const evidenceRefs = validateEvidenceRefs(raw.evidenceRefs, `${path}.evidenceRefs`, issues);

  if (currency === null || provenance === null) {
    return null;
  }

  return {
    value: { amountMinor, currency },
    provenance,
    ...(evidenceRefs !== undefined ? { evidenceRefs } : {}),
  };
}

/**
 * Validates a canonical cost variance percentage decimal string against the server contract.
 * Lower boundary is -100; no upper boundary is imposed.
 */
export function isValidCostVariancePercentString(value: string): {
  readonly valid: boolean;
  readonly reason?: 'format' | 'below_min';
} {
  if (value.length === 0 || value.length > 50 || !COST_VARIANCE_RE.test(value)) {
    return { valid: false, reason: 'format' };
  }
  if (value.startsWith('-')) {
    const numPart = value.slice(1);
    const dotIndex = numPart.indexOf('.');
    const whole = dotIndex === -1 ? numPart : numPart.slice(0, dotIndex);
    const frac = dotIndex === -1 ? '' : numPart.slice(dotIndex + 1);
    if (BigInt(whole) > 100n || (BigInt(whole) === 100n && /[1-9]/.test(frac))) {
      return { valid: false, reason: 'below_min' };
    }
  }
  return { valid: true };
}

function validateScenarioInput(
  raw: unknown,
  path: string,
  issues: FieldValidationIssue[],
): ValidatedScenarioInputDto | null {
  if (!isPlainObject(raw)) {
    pushIssue(issues, path, 'Scenario entry must be an object');
    return null;
  }

  checkUnknownKeys(raw, new Set(['units', 'listPriceMinor', 'costVariancePercent']), path, issues);

  if (typeof raw.units !== 'number' || !Number.isSafeInteger(raw.units) || raw.units < 0) {
    pushIssue(issues, `${path}.units`, 'units must be a non-negative safe integer');
  }

  if (
    typeof raw.listPriceMinor !== 'number' ||
    !Number.isSafeInteger(raw.listPriceMinor) ||
    raw.listPriceMinor <= 0
  ) {
    pushIssue(issues, `${path}.listPriceMinor`, 'listPriceMinor must be > 0');
  }

  let costVariancePercent: string | undefined;
  if (raw.costVariancePercent !== undefined) {
    if (typeof raw.costVariancePercent !== 'string') {
      pushIssue(issues, `${path}.costVariancePercent`, 'costVariancePercent must be a string');
    } else {
      const check = isValidCostVariancePercentString(raw.costVariancePercent);
      if (!check.valid) {
        pushIssue(
          issues,
          `${path}.costVariancePercent`,
          check.reason === 'below_min'
            ? 'costVariancePercent cannot be less than -100'
            : 'costVariancePercent must be a valid decimal string',
        );
      } else {
        costVariancePercent = raw.costVariancePercent;
      }
    }
  }

  return {
    units: raw.units as number,
    listPriceMinor: raw.listPriceMinor as number,
    ...(costVariancePercent !== undefined ? { costVariancePercent } : {}),
  };
}

export function validateSaveRevisionBodyResult(
  body: Record<string, unknown>,
): ValidationResult<ValidatedSaveRevisionInput> {
  const issues: FieldValidationIssue[] = [];
  checkUnknownKeys(body, new Set(['inputsSchemaVersion', 'inputs']), '', issues);

  if (body.inputsSchemaVersion !== 1) {
    pushIssue(issues, 'inputsSchemaVersion', 'inputsSchemaVersion must be 1');
  }

  if (!isPlainObject(body.inputs)) {
    pushIssue(issues, 'inputs', 'inputs must be an object');
    return { ok: false, issues };
  }

  const rawInputs = body.inputs;
  checkUnknownKeys(
    rawInputs,
    new Set([
      'marketplace',
      'format',
      'concept',
      'pageCount',
      'fileSizeMb',
      'listPrice',
      'unitProductionCost',
      'fixedCosts',
      'scenarios',
    ]),
    'inputs',
    issues,
  );

  let marketplace = '';
  if (typeof rawInputs.marketplace !== 'string' || rawInputs.marketplace.trim().length === 0) {
    pushIssue(issues, 'inputs.marketplace', 'marketplace must be a non-empty string');
  } else if (rawInputs.marketplace.trim().length > 100) {
    pushIssue(issues, 'inputs.marketplace', 'marketplace cannot exceed 100 characters');
  } else {
    marketplace = rawInputs.marketplace.trim();
  }

  let format: BookFormat | null = null;
  if (!isBookFormat(rawInputs.format)) {
    pushIssue(issues, 'inputs.format', 'format must be one of ebook, paperback, hardcover');
  } else {
    format = rawInputs.format;
  }

  let concept: ValidatedCaseConceptDto | undefined;
  if (rawInputs.concept !== undefined) {
    if (!isPlainObject(rawInputs.concept)) {
      pushIssue(issues, 'inputs.concept', 'concept must be an object');
    } else {
      checkUnknownKeys(
        rawInputs.concept,
        new Set(['title', 'genre', 'notes']),
        'inputs.concept',
        issues,
      );
      const nextConcept: { title?: string; genre?: string; notes?: string } = {};
      if (rawInputs.concept.title !== undefined) {
        if (typeof rawInputs.concept.title !== 'string' || rawInputs.concept.title.length > 200) {
          pushIssue(issues, 'inputs.concept.title', 'concept.title must be a string (<= 200)');
        } else {
          nextConcept.title = rawInputs.concept.title;
        }
      }
      if (rawInputs.concept.genre !== undefined) {
        if (typeof rawInputs.concept.genre !== 'string' || rawInputs.concept.genre.length > 100) {
          pushIssue(issues, 'inputs.concept.genre', 'concept.genre must be a string (<= 100)');
        } else {
          nextConcept.genre = rawInputs.concept.genre;
        }
      }
      if (rawInputs.concept.notes !== undefined) {
        if (typeof rawInputs.concept.notes !== 'string' || rawInputs.concept.notes.length > 2000) {
          pushIssue(issues, 'inputs.concept.notes', 'concept.notes must be a string (<= 2000)');
        } else {
          nextConcept.notes = rawInputs.concept.notes;
        }
      }
      concept = nextConcept;
    }
  }

  if (format === 'ebook') {
    if (rawInputs.pageCount !== undefined) {
      pushIssue(issues, 'inputs.pageCount', 'pageCount is not allowed for ebook format');
    }
    if (rawInputs.fileSizeMb !== undefined) {
      if (
        typeof rawInputs.fileSizeMb !== 'string' ||
        rawInputs.fileSizeMb.length > 32 ||
        !POSITIVE_DECIMAL_RE.test(rawInputs.fileSizeMb)
      ) {
        pushIssue(
          issues,
          'inputs.fileSizeMb',
          'fileSizeMb must be a positive decimal string (e.g. "2.5")',
        );
      }
    }
  } else if (format === 'paperback' || format === 'hardcover') {
    if (rawInputs.fileSizeMb !== undefined) {
      pushIssue(issues, 'inputs.fileSizeMb', 'fileSizeMb is only allowed for ebook format');
    }
    if (
      rawInputs.pageCount !== undefined &&
      (typeof rawInputs.pageCount !== 'number' ||
        !Number.isSafeInteger(rawInputs.pageCount) ||
        rawInputs.pageCount < 1 ||
        rawInputs.pageCount > 10000)
    ) {
      pushIssue(issues, 'inputs.pageCount', 'pageCount must be an integer between 1 and 10000');
    }
  }

  const listPrice = validateProvenancedMoney(
    rawInputs.listPrice,
    'inputs.listPrice',
    false,
    null,
    issues,
  );
  const baseCurrency = listPrice?.value.currency ?? null;

  let unitProductionCost: ValidatedProvenancedMoneyDto | undefined;
  if (rawInputs.unitProductionCost !== undefined) {
    const parsedCost = validateProvenancedMoney(
      rawInputs.unitProductionCost,
      'inputs.unitProductionCost',
      true,
      baseCurrency,
      issues,
    );
    if (parsedCost) {
      unitProductionCost = parsedCost;
    }
  }

  const fixedCosts: ValidatedFixedCostItemDto[] = [];
  if (!Array.isArray(rawInputs.fixedCosts)) {
    pushIssue(issues, 'inputs.fixedCosts', 'fixedCosts must be an array');
  } else if (rawInputs.fixedCosts.length > 100) {
    pushIssue(issues, 'inputs.fixedCosts', 'fixedCosts cannot exceed 100 items');
  } else {
    for (let i = 0; i < rawInputs.fixedCosts.length; i++) {
      const item = rawInputs.fixedCosts[i];
      const itemPath = `inputs.fixedCosts[${i}]`;
      if (!isPlainObject(item)) {
        pushIssue(issues, itemPath, 'fixedCosts item must be an object');
        continue;
      }
      checkUnknownKeys(
        item,
        new Set(['label', 'value', 'provenance', 'evidenceRefs']),
        itemPath,
        issues,
      );
      if (
        typeof item.label !== 'string' ||
        item.label.trim().length < 1 ||
        item.label.length > 100
      ) {
        pushIssue(issues, `${itemPath}.label`, 'label must be between 1 and 100 characters');
      }
      const moneyPart = validateProvenancedMoney(
        {
          value: item.value,
          provenance: item.provenance,
          ...(item.evidenceRefs !== undefined ? { evidenceRefs: item.evidenceRefs } : {}),
        },
        itemPath,
        true,
        baseCurrency,
        issues,
      );
      if (moneyPart && typeof item.label === 'string') {
        fixedCosts.push({
          label: item.label.trim(),
          ...moneyPart,
        });
      }
    }
  }

  let scenarios: Record<ScenarioName, ValidatedScenarioInputDto> | null = null;
  if (!isPlainObject(rawInputs.scenarios)) {
    pushIssue(issues, 'inputs.scenarios', 'scenarios must be an object with low, base, high');
  } else {
    checkUnknownKeys(
      rawInputs.scenarios,
      new Set(['low', 'base', 'high']),
      'inputs.scenarios',
      issues,
    );
    const low = validateScenarioInput(rawInputs.scenarios.low, 'inputs.scenarios.low', issues);
    const base = validateScenarioInput(rawInputs.scenarios.base, 'inputs.scenarios.base', issues);
    const high = validateScenarioInput(rawInputs.scenarios.high, 'inputs.scenarios.high', issues);
    if (low && base && high) {
      scenarios = { low, base, high };
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      inputsSchemaVersion: 1,
      inputs: {
        marketplace,
        format: format as BookFormat,
        ...(concept !== undefined ? { concept } : {}),
        ...(rawInputs.pageCount !== undefined ? { pageCount: rawInputs.pageCount as number } : {}),
        ...(rawInputs.fileSizeMb !== undefined
          ? { fileSizeMb: rawInputs.fileSizeMb as string }
          : {}),
        listPrice: listPrice as ValidatedProvenancedMoneyDto,
        ...(unitProductionCost !== undefined ? { unitProductionCost } : {}),
        fixedCosts,
        scenarios: scenarios as Record<ScenarioName, ValidatedScenarioInputDto>,
      },
    },
  };
}
