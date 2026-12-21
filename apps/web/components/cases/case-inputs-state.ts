import {
  PROVENANCE_VALUES,
  SUPPORTED_CURRENCIES,
  isBookFormat,
  isProvenance,
  isSupportedCurrency,
  type BookFormat,
  type CurrencyCode,
  type Provenance,
  type ScenarioName,
} from '@nimphy/domain';
import {
  isPlainObject,
  validateSaveRevisionBodyResult,
  type FieldValidationIssue,
  type ValidatedAdditionalUnitCostDto,
  type ValidatedCaseInputsDto,
  type ValidatedFixedCostItemDto,
  type ValidatedProvenancedMoneyDto,
  type ValidatedSaveRevisionInput,
} from '@/lib/cases/shared-validation';
import { formatMoneyForInput, parseLocalizedMoney, parseLocalizedPercent } from '@/lib/forms';

export interface MoneyFieldState {
  readonly amountText: string;
  readonly provenance: Provenance;
  readonly baselineAmountMinor: number | null;
  readonly baselineCurrency: CurrencyCode | null;
  readonly evidenceRefs?: readonly string[];
}

export interface LabeledCostRowState extends MoneyFieldState {
  readonly clientId: string;
  readonly label: string;
}

export type FixedCostRowState = LabeledCostRowState;
export type AdditionalUnitCostRowState = LabeledCostRowState;

export interface ScenarioFieldState {
  readonly unitsText: string;
  readonly listPriceText: string;
  readonly costVarianceText: string;
}

export interface CaseInputsFormState {
  readonly marketplace: string;
  readonly format: BookFormat;
  readonly conceptTitle: string;
  readonly conceptGenre: string;
  readonly conceptNotes: string;
  readonly pageCountText: string;
  readonly fileSizeMbText: string;
  readonly currency: CurrencyCode;
  readonly currencyNotice: string | null;
  readonly listPrice: MoneyFieldState;
  readonly platformCostOverride: MoneyFieldState;
  readonly additionalUnitCosts: readonly AdditionalUnitCostRowState[];
  readonly nextAdditionalUnitCostSeq: number;
  readonly fixedCosts: readonly FixedCostRowState[];
  readonly nextFixedCostSeq: number;
  readonly scenarios: Record<ScenarioName, ScenarioFieldState>;
  readonly savedSignature: string;
}

function computeFormInputsSignature(
  state: Pick<
    CaseInputsFormState,
    | 'marketplace'
    | 'format'
    | 'conceptTitle'
    | 'conceptGenre'
    | 'conceptNotes'
    | 'pageCountText'
    | 'fileSizeMbText'
    | 'currency'
    | 'listPrice'
    | 'platformCostOverride'
    | 'additionalUnitCosts'
    | 'fixedCosts'
    | 'scenarios'
  >,
): string {
  return JSON.stringify({
    marketplace: state.marketplace,
    format: state.format,
    conceptTitle: state.conceptTitle,
    conceptGenre: state.conceptGenre,
    conceptNotes: state.conceptNotes,
    pageCountText: state.pageCountText,
    fileSizeMbText: state.fileSizeMbText,
    currency: state.currency,
    listPrice: {
      amountText: state.listPrice.amountText,
      provenance: state.listPrice.provenance,
    },
    platformCostOverride: {
      amountText: state.platformCostOverride.amountText,
      provenance: state.platformCostOverride.provenance,
    },
    additionalUnitCosts: state.additionalUnitCosts.map((c) => ({
      label: c.label,
      amountText: c.amountText,
      provenance: c.provenance,
    })),
    fixedCosts: state.fixedCosts.map((fc) => ({
      label: fc.label,
      amountText: fc.amountText,
      provenance: fc.provenance,
    })),
    scenarios: state.scenarios,
  });
}

export function isCaseInputsDirty(state: CaseInputsFormState): boolean {
  return computeFormInputsSignature(state) !== state.savedSignature;
}

export type CaseInputsAction =
  | {
      readonly type: 'SET_FIELD';
      readonly field:
        | 'marketplace'
        | 'conceptTitle'
        | 'conceptGenre'
        | 'conceptNotes'
        | 'pageCountText'
        | 'fileSizeMbText';
      readonly value: string;
    }
  | { readonly type: 'SET_FORMAT'; readonly format: BookFormat }
  | { readonly type: 'CHANGE_CURRENCY'; readonly currency: CurrencyCode }
  | { readonly type: 'SET_LIST_PRICE_AMOUNT'; readonly amountText: string }
  | { readonly type: 'SET_LIST_PRICE_PROVENANCE'; readonly provenance: Provenance }
  | { readonly type: 'SET_PLATFORM_COST_OVERRIDE_AMOUNT'; readonly amountText: string }
  | { readonly type: 'SET_PLATFORM_COST_OVERRIDE_PROVENANCE'; readonly provenance: Provenance }
  | { readonly type: 'ADD_ADDITIONAL_UNIT_COST' }
  | { readonly type: 'REMOVE_ADDITIONAL_UNIT_COST'; readonly clientId: string }
  | {
      readonly type: 'SET_ADDITIONAL_UNIT_COST_LABEL';
      readonly clientId: string;
      readonly label: string;
    }
  | {
      readonly type: 'SET_ADDITIONAL_UNIT_COST_AMOUNT';
      readonly clientId: string;
      readonly amountText: string;
    }
  | {
      readonly type: 'SET_ADDITIONAL_UNIT_COST_PROVENANCE';
      readonly clientId: string;
      readonly provenance: Provenance;
    }
  | { readonly type: 'ADD_FIXED_COST' }
  | { readonly type: 'REMOVE_FIXED_COST'; readonly clientId: string }
  | { readonly type: 'SET_FIXED_COST_LABEL'; readonly clientId: string; readonly label: string }
  | {
      readonly type: 'SET_FIXED_COST_AMOUNT';
      readonly clientId: string;
      readonly amountText: string;
    }
  | {
      readonly type: 'SET_FIXED_COST_PROVENANCE';
      readonly clientId: string;
      readonly provenance: Provenance;
    }
  | {
      readonly type: 'SET_SCENARIO_FIELD';
      readonly scenario: ScenarioName;
      readonly field: keyof ScenarioFieldState;
      readonly value: string;
    }
  | { readonly type: 'SYNC_SAVED_BASELINES'; readonly savedInputs: ValidatedCaseInputsDto };

export const PROVENANCE_LABELS: Readonly<Record<Provenance, string>> = {
  user_input: 'User input',
  official_fact: 'Official fact',
  estimate: 'Estimate',
  assumption: 'Assumption',
};

function emptyMoneyField(provenance: Provenance = 'user_input'): MoneyFieldState {
  return {
    amountText: '',
    provenance,
    baselineAmountMinor: null,
    baselineCurrency: null,
    evidenceRefs: undefined,
  };
}

function emptyScenarioField(): ScenarioFieldState {
  return {
    unitsText: '',
    listPriceText: '',
    costVarianceText: '',
  };
}

function parseNonNegativeIntString(
  raw: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: 'Enter a whole number (0 or greater).' };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 0) {
    return { ok: false, error: 'Value exceeds supported integer range.' };
  }
  return { ok: true, value: num };
}

function parsePositiveIntString(
  raw: string,
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    return { ok: false, error: 'Enter a whole number greater than 0.' };
  }
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1) {
    return { ok: false, error: 'Value exceeds supported integer range.' };
  }
  return { ok: true, value: num };
}

function toMoneyFieldState(
  dto: ValidatedProvenancedMoneyDto | undefined,
  locale?: string,
): MoneyFieldState {
  if (!dto) {
    return emptyMoneyField('user_input');
  }
  return {
    amountText: formatMoneyForInput(dto.value.amountMinor, dto.value.currency, locale),
    provenance: dto.provenance,
    baselineAmountMinor: dto.value.amountMinor,
    baselineCurrency: dto.value.currency,
    ...(dto.evidenceRefs ? { evidenceRefs: [...dto.evidenceRefs] } : {}),
  };
}

function parseProvenancedMoneyRaw(raw: unknown): ValidatedProvenancedMoneyDto | undefined {
  if (
    isPlainObject(raw) &&
    isPlainObject(raw.value) &&
    typeof raw.value.amountMinor === 'number' &&
    isSupportedCurrency(raw.value.currency) &&
    isProvenance(raw.provenance)
  ) {
    return {
      value: {
        amountMinor: raw.value.amountMinor,
        currency: raw.value.currency,
      },
      provenance: raw.provenance,
      ...(Array.isArray(raw.evidenceRefs)
        ? {
            evidenceRefs: raw.evidenceRefs.filter((r): r is string => typeof r === 'string'),
          }
        : {}),
    };
  }
  return undefined;
}

function parseLabeledCostRows(
  rawList: unknown,
  prefix: string,
  locale?: string,
): { readonly rows: LabeledCostRowState[]; readonly nextSeq: number } {
  const rows: LabeledCostRowState[] = [];
  let seq = 1;
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (isPlainObject(item) && typeof item.label === 'string') {
        const moneyDto = parseProvenancedMoneyRaw(item);
        if (moneyDto) {
          const dto: ValidatedFixedCostItemDto = {
            label: item.label,
            ...moneyDto,
          };
          rows.push({
            clientId: `${prefix}-${seq++}`,
            label: dto.label,
            ...toMoneyFieldState(dto, locale),
          });
        }
      }
    }
  }
  return { rows, nextSeq: seq };
}

export function createInitialCaseInputsState(
  rawInputs: Record<string, unknown> | null,
  locale?: string,
  inputsSchemaVersion?: number,
): CaseInputsFormState {
  if (!rawInputs || !isPlainObject(rawInputs)) {
    const emptyState = {
      marketplace: '',
      format: 'paperback' as BookFormat,
      conceptTitle: '',
      conceptGenre: '',
      conceptNotes: '',
      pageCountText: '',
      fileSizeMbText: '',
      currency: 'USD' as CurrencyCode,
      currencyNotice: null,
      listPrice: emptyMoneyField('user_input'),
      platformCostOverride: emptyMoneyField('user_input'),
      additionalUnitCosts: [],
      nextAdditionalUnitCostSeq: 1,
      fixedCosts: [],
      nextFixedCostSeq: 1,
      scenarios: {
        low: emptyScenarioField(),
        base: emptyScenarioField(),
        high: emptyScenarioField(),
      },
    };
    return {
      ...emptyState,
      savedSignature: computeFormInputsSignature(emptyState),
    };
  }

  const format: BookFormat = isBookFormat(rawInputs.format) ? rawInputs.format : 'paperback';
  const marketplace = typeof rawInputs.marketplace === 'string' ? rawInputs.marketplace : '';
  const concept = isPlainObject(rawInputs.concept) ? rawInputs.concept : {};
  const conceptTitle = typeof concept.title === 'string' ? concept.title : '';
  const conceptGenre = typeof concept.genre === 'string' ? concept.genre : '';
  const conceptNotes = typeof concept.notes === 'string' ? concept.notes : '';

  const pageCountText =
    typeof rawInputs.pageCount === 'number' && Number.isSafeInteger(rawInputs.pageCount)
      ? String(rawInputs.pageCount)
      : '';
  const fileSizeMbText = typeof rawInputs.fileSizeMb === 'string' ? rawInputs.fileSizeMb : '';

  const listPriceDto = parseProvenancedMoneyRaw(rawInputs.listPrice);
  const currency: CurrencyCode = listPriceDto?.value.currency ?? 'USD';

  // v1 -> v2 compatibility adapter:
  // Legacy v1 `unitProductionCost` maps to `platformCostOverride`, preserving value, provenance, and evidenceRefs.
  const isV2 =
    inputsSchemaVersion === 2 ||
    'platformCostOverride' in rawInputs ||
    'additionalUnitCosts' in rawInputs;

  const platformCostOverrideDto = isV2
    ? parseProvenancedMoneyRaw(rawInputs.platformCostOverride)
    : parseProvenancedMoneyRaw(rawInputs.unitProductionCost);

  const additionalUnitCostsParsed = isV2
    ? parseLabeledCostRows(rawInputs.additionalUnitCosts, 'auc', locale)
    : { rows: [], nextSeq: 1 };

  const fixedCostsParsed = parseLabeledCostRows(rawInputs.fixedCosts, 'fc', locale);

  const rawScenarios = isPlainObject(rawInputs.scenarios) ? rawInputs.scenarios : {};
  const mapScenario = (name: ScenarioName): ScenarioFieldState => {
    const entry = isPlainObject(rawScenarios[name])
      ? (rawScenarios[name] as Record<string, unknown>)
      : {};
    const unitsText =
      typeof entry.units === 'number' && Number.isSafeInteger(entry.units)
        ? String(entry.units)
        : '';
    const listPriceText =
      name === 'base'
        ? toMoneyFieldState(listPriceDto, locale).amountText
        : typeof entry.listPriceMinor === 'number' && Number.isSafeInteger(entry.listPriceMinor)
          ? formatMoneyForInput(entry.listPriceMinor, currency, locale)
          : '';
    const costVarianceText =
      typeof entry.costVariancePercent === 'string' ? entry.costVariancePercent : '';
    return { unitsText, listPriceText, costVarianceText };
  };

  const initialState = {
    marketplace,
    format,
    conceptTitle,
    conceptGenre,
    conceptNotes,
    pageCountText,
    fileSizeMbText,
    currency,
    currencyNotice: null,
    listPrice: toMoneyFieldState(listPriceDto, locale),
    platformCostOverride: toMoneyFieldState(platformCostOverrideDto, locale),
    additionalUnitCosts: additionalUnitCostsParsed.rows,
    nextAdditionalUnitCostSeq: additionalUnitCostsParsed.nextSeq,
    fixedCosts: fixedCostsParsed.rows,
    nextFixedCostSeq: fixedCostsParsed.nextSeq,
    scenarios: {
      low: mapScenario('low'),
      base: mapScenario('base'),
      high: mapScenario('high'),
    },
  };

  return {
    ...initialState,
    savedSignature: computeFormInputsSignature(initialState),
  };
}

export function caseInputsReducer(
  state: CaseInputsFormState,
  action: CaseInputsAction,
): CaseInputsFormState {
  switch (action.type) {
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };

    case 'SET_FORMAT': {
      if (action.format === state.format) return state;
      return {
        ...state,
        format: action.format,
        pageCountText: action.format === 'ebook' ? '' : state.pageCountText,
        fileSizeMbText: action.format === 'ebook' ? state.fileSizeMbText : '',
      };
    }

    case 'CHANGE_CURRENCY': {
      if (action.currency === state.currency) return state;
      const hadMonetaryValues =
        state.listPrice.amountText.trim().length > 0 ||
        state.platformCostOverride.amountText.trim().length > 0 ||
        state.additionalUnitCosts.some((c) => c.amountText.trim().length > 0) ||
        state.fixedCosts.some((fc) => fc.amountText.trim().length > 0) ||
        state.scenarios.low.listPriceText.trim().length > 0 ||
        state.scenarios.high.listPriceText.trim().length > 0;

      return {
        ...state,
        currency: action.currency,
        currencyNotice: hadMonetaryValues
          ? `Currency changed from ${state.currency} to ${action.currency}. Monetary amounts were cleared so you can re-enter them in ${action.currency} without silent conversion.`
          : null,
        listPrice: { ...state.listPrice, amountText: '' },
        platformCostOverride: { ...state.platformCostOverride, amountText: '' },
        additionalUnitCosts: state.additionalUnitCosts.map((c) => ({ ...c, amountText: '' })),
        fixedCosts: state.fixedCosts.map((fc) => ({ ...fc, amountText: '' })),
        scenarios: {
          low: { ...state.scenarios.low, listPriceText: '' },
          base: { ...state.scenarios.base, listPriceText: '' },
          high: { ...state.scenarios.high, listPriceText: '' },
        },
      };
    }

    case 'SET_LIST_PRICE_AMOUNT':
      return {
        ...state,
        listPrice: { ...state.listPrice, amountText: action.amountText },
        scenarios: {
          ...state.scenarios,
          base: { ...state.scenarios.base, listPriceText: action.amountText },
        },
      };

    case 'SET_LIST_PRICE_PROVENANCE':
      return {
        ...state,
        listPrice: { ...state.listPrice, provenance: action.provenance },
      };

    case 'SET_PLATFORM_COST_OVERRIDE_AMOUNT':
      return {
        ...state,
        platformCostOverride: { ...state.platformCostOverride, amountText: action.amountText },
      };

    case 'SET_PLATFORM_COST_OVERRIDE_PROVENANCE':
      return {
        ...state,
        platformCostOverride: { ...state.platformCostOverride, provenance: action.provenance },
      };

    case 'ADD_ADDITIONAL_UNIT_COST':
      return {
        ...state,
        nextAdditionalUnitCostSeq: state.nextAdditionalUnitCostSeq + 1,
        additionalUnitCosts: [
          ...state.additionalUnitCosts,
          {
            clientId: `auc-${state.nextAdditionalUnitCostSeq}`,
            label: '',
            ...emptyMoneyField('user_input'),
          },
        ],
      };

    case 'REMOVE_ADDITIONAL_UNIT_COST':
      return {
        ...state,
        additionalUnitCosts: state.additionalUnitCosts.filter(
          (c) => c.clientId !== action.clientId,
        ),
      };

    case 'SET_ADDITIONAL_UNIT_COST_LABEL':
      return {
        ...state,
        additionalUnitCosts: state.additionalUnitCosts.map((c) =>
          c.clientId === action.clientId ? { ...c, label: action.label } : c,
        ),
      };

    case 'SET_ADDITIONAL_UNIT_COST_AMOUNT':
      return {
        ...state,
        additionalUnitCosts: state.additionalUnitCosts.map((c) =>
          c.clientId === action.clientId ? { ...c, amountText: action.amountText } : c,
        ),
      };

    case 'SET_ADDITIONAL_UNIT_COST_PROVENANCE':
      return {
        ...state,
        additionalUnitCosts: state.additionalUnitCosts.map((c) =>
          c.clientId === action.clientId ? { ...c, provenance: action.provenance } : c,
        ),
      };

    case 'ADD_FIXED_COST':
      return {
        ...state,
        nextFixedCostSeq: state.nextFixedCostSeq + 1,
        fixedCosts: [
          ...state.fixedCosts,
          {
            clientId: `fc-${state.nextFixedCostSeq}`,
            label: '',
            ...emptyMoneyField('user_input'),
          },
        ],
      };

    case 'REMOVE_FIXED_COST':
      return {
        ...state,
        fixedCosts: state.fixedCosts.filter((fc) => fc.clientId !== action.clientId),
      };

    case 'SET_FIXED_COST_LABEL':
      return {
        ...state,
        fixedCosts: state.fixedCosts.map((fc) =>
          fc.clientId === action.clientId ? { ...fc, label: action.label } : fc,
        ),
      };

    case 'SET_FIXED_COST_AMOUNT':
      return {
        ...state,
        fixedCosts: state.fixedCosts.map((fc) =>
          fc.clientId === action.clientId ? { ...fc, amountText: action.amountText } : fc,
        ),
      };

    case 'SET_FIXED_COST_PROVENANCE':
      return {
        ...state,
        fixedCosts: state.fixedCosts.map((fc) =>
          fc.clientId === action.clientId ? { ...fc, provenance: action.provenance } : fc,
        ),
      };

    case 'SET_SCENARIO_FIELD':
      if (action.scenario === 'base' && action.field === 'listPriceText') {
        // Base scenario price is strictly synchronized with listPrice and never independently editable.
        return state;
      }
      return {
        ...state,
        scenarios: {
          ...state.scenarios,
          [action.scenario]: {
            ...state.scenarios[action.scenario],
            [action.field]: action.value,
          },
        },
      };

    case 'SYNC_SAVED_BASELINES': {
      const { savedInputs } = action;
      const savedCurrency = savedInputs.listPrice.value.currency;
      const savedPlatformOverride =
        'platformCostOverride' in savedInputs
          ? savedInputs.platformCostOverride
          : 'unitProductionCost' in savedInputs
            ? savedInputs.unitProductionCost
            : undefined;
      const savedAdditionalUnitCosts =
        'additionalUnitCosts' in savedInputs ? savedInputs.additionalUnitCosts : [];

      const nextState = {
        ...state,
        listPrice: {
          ...state.listPrice,
          baselineAmountMinor: savedInputs.listPrice.value.amountMinor,
          baselineCurrency: savedCurrency,
          evidenceRefs: savedInputs.listPrice.evidenceRefs,
        },
        platformCostOverride: savedPlatformOverride
          ? {
              ...state.platformCostOverride,
              baselineAmountMinor: savedPlatformOverride.value.amountMinor,
              baselineCurrency: savedPlatformOverride.value.currency,
              evidenceRefs: savedPlatformOverride.evidenceRefs,
            }
          : {
              ...state.platformCostOverride,
              baselineAmountMinor: null,
              baselineCurrency: null,
              evidenceRefs: undefined,
            },
        additionalUnitCosts: state.additionalUnitCosts.map((c, idx) => {
          const savedItem = savedAdditionalUnitCosts[idx];
          if (!savedItem) return c;
          return {
            ...c,
            baselineAmountMinor: savedItem.value.amountMinor,
            baselineCurrency: savedItem.value.currency,
            evidenceRefs: savedItem.evidenceRefs,
          };
        }),
        fixedCosts: state.fixedCosts.map((fc, idx) => {
          const savedItem = savedInputs.fixedCosts[idx];
          if (!savedItem) return fc;
          return {
            ...fc,
            baselineAmountMinor: savedItem.value.amountMinor,
            baselineCurrency: savedItem.value.currency,
            evidenceRefs: savedItem.evidenceRefs,
          };
        }),
      };
      return {
        ...nextState,
        savedSignature: computeFormInputsSignature(nextState),
      };
    }

    default:
      return state;
  }
}

function preserveEvidenceRefsIfUnchanged(
  field: MoneyFieldState,
  parsedAmountMinor: number,
  currency: CurrencyCode,
): readonly string[] | undefined {
  if (
    field.evidenceRefs &&
    field.evidenceRefs.length > 0 &&
    field.baselineAmountMinor === parsedAmountMinor &&
    field.baselineCurrency === currency
  ) {
    return field.evidenceRefs;
  }
  return undefined;
}

export type BuildSaveRevisionResult =
  | { readonly ok: true; readonly payload: ValidatedSaveRevisionInput }
  | { readonly ok: false; readonly issues: readonly FieldValidationIssue[] };

/**
 * Parses localized form state into canonical DTOs and validates using the shared
 * server validation contract (`validateSaveRevisionBodyResult`).
 */
export function buildAndValidateSaveRevisionPayload(
  state: CaseInputsFormState,
  locale?: string,
): BuildSaveRevisionResult {
  const parseIssues: FieldValidationIssue[] = [];
  const pushParseIssue = (path: string, message: string) => {
    parseIssues.push({ path, code: 'ERR-VAL-002', message });
  };

  // List price (required, > 0)
  const listPriceParsed = parseLocalizedMoney(state.listPrice.amountText, state.currency, {
    locale,
    allowZero: false,
  });
  if (!listPriceParsed.ok) {
    pushParseIssue('inputs.listPrice.value.amountMinor', listPriceParsed.error);
  }

  // Platform cost override (optional, >= 0)
  let platformCostOverrideDto: ValidatedProvenancedMoneyDto | undefined;
  if (state.platformCostOverride.amountText.trim().length > 0) {
    const parsedOverride = parseLocalizedMoney(
      state.platformCostOverride.amountText,
      state.currency,
      { locale, allowZero: true },
    );
    if (!parsedOverride.ok) {
      pushParseIssue('inputs.platformCostOverride.value.amountMinor', parsedOverride.error);
    } else {
      const refs = preserveEvidenceRefsIfUnchanged(
        state.platformCostOverride,
        parsedOverride.amountMinor,
        state.currency,
      );
      platformCostOverrideDto = {
        value: { amountMinor: parsedOverride.amountMinor, currency: state.currency },
        provenance: state.platformCostOverride.provenance,
        ...(refs !== undefined ? { evidenceRefs: refs } : {}),
      };
    }
  }

  // Additional per-unit costs (array, >= 0)
  const additionalUnitCostsDto: ValidatedAdditionalUnitCostDto[] = [];
  for (let i = 0; i < state.additionalUnitCosts.length; i++) {
    const row = state.additionalUnitCosts[i]!;
    const parsedCost = parseLocalizedMoney(row.amountText, state.currency, {
      locale,
      allowZero: true,
    });
    if (!parsedCost.ok) {
      pushParseIssue(`inputs.additionalUnitCosts[${i}].value.amountMinor`, parsedCost.error);
    } else {
      const refs = preserveEvidenceRefsIfUnchanged(row, parsedCost.amountMinor, state.currency);
      additionalUnitCostsDto.push({
        label: row.label,
        value: { amountMinor: parsedCost.amountMinor, currency: state.currency },
        provenance: row.provenance,
        ...(refs !== undefined ? { evidenceRefs: refs } : {}),
      });
    }
  }

  // Fixed costs (array, >= 0)
  const fixedCostsDto: ValidatedFixedCostItemDto[] = [];
  for (let i = 0; i < state.fixedCosts.length; i++) {
    const row = state.fixedCosts[i]!;
    const parsedCost = parseLocalizedMoney(row.amountText, state.currency, {
      locale,
      allowZero: true,
    });
    if (!parsedCost.ok) {
      pushParseIssue(`inputs.fixedCosts[${i}].value.amountMinor`, parsedCost.error);
    } else {
      const refs = preserveEvidenceRefsIfUnchanged(row, parsedCost.amountMinor, state.currency);
      fixedCostsDto.push({
        label: row.label,
        value: { amountMinor: parsedCost.amountMinor, currency: state.currency },
        provenance: row.provenance,
        ...(refs !== undefined ? { evidenceRefs: refs } : {}),
      });
    }
  }

  // Format-specific fields
  let pageCount: number | undefined;
  if (state.format !== 'ebook' && state.pageCountText.trim().length > 0) {
    const parsedPageCount = parsePositiveIntString(state.pageCountText);
    if (!parsedPageCount.ok) {
      pushParseIssue('inputs.pageCount', parsedPageCount.error);
    } else {
      pageCount = parsedPageCount.value;
    }
  }

  // Scenarios
  const buildScenario = (name: ScenarioName) => {
    const s = state.scenarios[name];
    const unitsParsed = parseNonNegativeIntString(s.unitsText);
    if (!unitsParsed.ok) {
      pushParseIssue(`inputs.scenarios.${name}.units`, unitsParsed.error);
    }

    let listPriceMinor = listPriceParsed.ok ? listPriceParsed.amountMinor : 0;
    if (name !== 'base') {
      const priceParsed = parseLocalizedMoney(s.listPriceText, state.currency, {
        locale,
        allowZero: false,
      });
      if (!priceParsed.ok) {
        pushParseIssue(`inputs.scenarios.${name}.listPriceMinor`, priceParsed.error);
      } else {
        listPriceMinor = priceParsed.amountMinor;
      }
    }

    let costVariancePercent: string | undefined;
    if (s.costVarianceText.trim().length > 0) {
      const varianceParsed = parseLocalizedPercent(s.costVarianceText, locale);
      if (!varianceParsed.ok) {
        pushParseIssue(`inputs.scenarios.${name}.costVariancePercent`, varianceParsed.error);
      } else {
        costVariancePercent = varianceParsed.canonicalPercent;
      }
    }

    return {
      units: unitsParsed.ok ? unitsParsed.value : -1,
      listPriceMinor,
      ...(costVariancePercent !== undefined ? { costVariancePercent } : {}),
    };
  };

  const scenariosDto = {
    low: buildScenario('low'),
    base: buildScenario('base'),
    high: buildScenario('high'),
  };

  const conceptTrimmed = {
    ...(state.conceptTitle.trim() ? { title: state.conceptTitle.trim() } : {}),
    ...(state.conceptGenre.trim() ? { genre: state.conceptGenre.trim() } : {}),
    ...(state.conceptNotes.trim() ? { notes: state.conceptNotes.trim() } : {}),
  };
  const hasConcept = Object.keys(conceptTrimmed).length > 0;

  const listPriceRefs = listPriceParsed.ok
    ? preserveEvidenceRefsIfUnchanged(state.listPrice, listPriceParsed.amountMinor, state.currency)
    : undefined;

  const candidateBody: Record<string, unknown> = {
    inputsSchemaVersion: 2,
    inputs: {
      marketplace: state.marketplace,
      format: state.format,
      ...(hasConcept ? { concept: conceptTrimmed } : {}),
      ...(pageCount !== undefined ? { pageCount } : {}),
      ...(state.format === 'ebook' && state.fileSizeMbText.trim().length > 0
        ? { fileSizeMb: state.fileSizeMbText.trim() }
        : {}),
      listPrice: {
        value: {
          amountMinor: listPriceParsed.ok ? listPriceParsed.amountMinor : 0,
          currency: state.currency,
        },
        provenance: state.listPrice.provenance,
        ...(listPriceRefs !== undefined ? { evidenceRefs: listPriceRefs } : {}),
      },
      ...(platformCostOverrideDto !== undefined
        ? { platformCostOverride: platformCostOverrideDto }
        : {}),
      additionalUnitCosts: additionalUnitCostsDto,
      fixedCosts: fixedCostsDto,
      scenarios: scenariosDto,
    },
  };

  const schemaResult = validateSaveRevisionBodyResult(candidateBody);

  // Merge parseIssues and schemaResult.issues without duplicating paths already flagged at parse time.
  const seenPaths = new Set(parseIssues.map((issue) => issue.path));
  const combinedIssues = [...parseIssues];
  if (!schemaResult.ok) {
    for (const issue of schemaResult.issues) {
      if (!seenPaths.has(issue.path)) {
        seenPaths.add(issue.path);
        combinedIssues.push(issue);
      }
    }
  }

  if (combinedIssues.length > 0 || !schemaResult.ok) {
    return { ok: false, issues: combinedIssues };
  }

  return { ok: true, payload: schemaResult.value };
}

export { PROVENANCE_VALUES, SUPPORTED_CURRENCIES };
