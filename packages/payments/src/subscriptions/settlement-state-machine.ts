import {
  getPaymentMinorUnitExponent,
  isSupportedPaymentCurrency,
  type PaymentCurrencyCode,
} from '@nimphy/domain';
import {
  TERMINAL_SETTLEMENT_STATUSES,
  type SettlementEventEvidence,
  type SettlementSnapshot,
  type SettlementStatus,
  type SettlementTransitionEvent,
  type TerminalSettlementStatus,
} from './types';

const DECIMAL_STRING_REGEX = /^[0-9]+(\.[0-9]+)?$/;

interface ParsedDecimalRate {
  readonly numerator: bigint;
  readonly scale: number;
}

function parsePositiveDecimalRate(rate: string): ParsedDecimalRate | null {
  if (!DECIMAL_STRING_REGEX.test(rate) || !/[1-9]/.test(rate)) {
    return null;
  }
  const [intPart, fracPart = ''] = rate.split('.');
  const numerator = BigInt(`${intPart}${fracPart}`);
  if (numerator <= 0n) {
    return null;
  }
  return { numerator, scale: fracPart.length };
}

function computeExpectedSettlementMinor(input: {
  readonly grossAmountMinor: number;
  readonly providerFeeMinor: number;
  readonly taxOrDeductionMinor: number;
  readonly grossCurrency: PaymentCurrencyCode;
  readonly settlementCurrency: PaymentCurrencyCode;
  readonly parsedFxRate: ParsedDecimalRate | null;
}): number | null {
  const grossNetBeforeFxMinor =
    BigInt(input.grossAmountMinor) -
    BigInt(input.providerFeeMinor) -
    BigInt(input.taxOrDeductionMinor);

  if (input.grossCurrency === input.settlementCurrency) {
    const result = Number(grossNetBeforeFxMinor);
    return Number.isSafeInteger(result) ? result : null;
  }

  if (!input.parsedFxRate) {
    return null;
  }

  const grossExp = getPaymentMinorUnitExponent(input.grossCurrency);
  const settlementExp = getPaymentMinorUnitExponent(input.settlementCurrency);

  // expectedSettlementMinor = grossNetBeforeFxMinor * (numerator / 10^scale) * 10^(settlementExp - grossExp)
  const rawNumerator =
    grossNetBeforeFxMinor * input.parsedFxRate.numerator * 10n ** BigInt(settlementExp);
  const denominator = 10n ** BigInt(grossExp + input.parsedFxRate.scale);

  const sign = rawNumerator < 0n ? -1n : 1n;
  const absNumerator = rawNumerator < 0n ? -rawNumerator : rawNumerator;
  const quotient = absNumerator / denominator;
  const remainder = absNumerator % denominator;
  // Deterministic round-half-up
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;

  const expected = Number(sign * rounded);
  return Number.isSafeInteger(expected) ? expected : null;
}

export type SettlementTransitionResult =
  | {
      readonly allowed: true;
      readonly nextStatus: SettlementStatus;
      readonly isTerminal: boolean;
      /** Settlement state never grants or revokes customer subscription access (doc 08 §15.1). */
      readonly affectsCustomerAccess: false;
    }
  | {
      readonly allowed: false;
      readonly reason: string;
    };

export type SettlementApplyResult =
  | {
      readonly outcome: 'APPLIED';
      readonly fromStatus: SettlementStatus;
      readonly toStatus: SettlementStatus;
      readonly isTerminal: boolean;
      readonly affectsCustomerAccess: false;
      readonly providerPayoutRef: string | null;
      readonly reconciliationDiffMinor: number | null;
    }
  | {
      readonly outcome: 'ALREADY_APPLIED';
      readonly currentStatus: SettlementStatus;
      readonly outcomeReason: 'ALREADY_APPLIED';
      readonly affectsCustomerAccess: false;
    }
  | {
      readonly outcome: 'REJECTED';
      readonly reason:
        | 'INVALID_EVIDENCE'
        | 'INVALID_CURRENCY'
        | 'INVALID_FX_RATE'
        | 'PROVIDER_MISMATCH'
        | 'PAYMENT_REF_MISMATCH'
        | 'PAYOUT_REF_MISMATCH'
        | 'AMOUNT_MISMATCH'
        | 'CURRENCY_MISMATCH'
        | 'INVALID_TRANSITION';
      readonly detail: string;
      readonly affectsCustomerAccess: false;
    };

const TRANSITION_TABLE: Readonly<
  Record<SettlementStatus, Partial<Readonly<Record<SettlementTransitionEvent, SettlementStatus>>>>
> = {
  SETTLEMENT_PENDING: {
    PAYOUT_CREDITED: 'SETTLEMENT_COMPLETED',
    PAYOUT_HELD: 'SETTLEMENT_DELAYED_OR_HELD',
    PAYOUT_FAILED: 'SETTLEMENT_FAILED',
  },
  SETTLEMENT_DELAYED_OR_HELD: {
    HOLD_RELEASED_AND_SETTLED: 'SETTLEMENT_COMPLETED',
    PAYOUT_FAILED: 'SETTLEMENT_FAILED',
  },
  SETTLEMENT_FAILED: {
    PAYOUT_REINITIATED: 'SETTLEMENT_PENDING',
  },
  SETTLEMENT_COMPLETED: {
    RECONCILIATION_COMPLETED: 'RECONCILED_OR_DISCREPANT',
  },
  RECONCILED_OR_DISCREPANT: {},
};

const EVENT_TARGET_STATUS: Readonly<Record<SettlementTransitionEvent, SettlementStatus>> = {
  PAYOUT_CREDITED: 'SETTLEMENT_COMPLETED',
  PAYOUT_HELD: 'SETTLEMENT_DELAYED_OR_HELD',
  PAYOUT_FAILED: 'SETTLEMENT_FAILED',
  HOLD_RELEASED_AND_SETTLED: 'SETTLEMENT_COMPLETED',
  PAYOUT_REINITIATED: 'SETTLEMENT_PENDING',
  RECONCILIATION_COMPLETED: 'RECONCILED_OR_DISCREPANT',
};

const TERMINAL_STATUS_SET: ReadonlySet<SettlementStatus> = new Set(TERMINAL_SETTLEMENT_STATUSES);

/**
 * Returns true if the settlement status is terminal (RECONCILED_OR_DISCREPANT).
 */
export function isTerminalSettlementStatus(
  status: SettlementStatus,
): status is TerminalSettlementStatus {
  return TERMINAL_STATUS_SET.has(status);
}

/**
 * Pure state-transition evaluator for the Merchant Settlement lifecycle (doc 08 §15.4).
 * Zero I/O; never couples customer subscription access to bank settlement status.
 */
export function evaluateSettlementTransition(
  currentStatus: SettlementStatus,
  event: SettlementTransitionEvent,
): SettlementTransitionResult {
  const transitions = Object.prototype.hasOwnProperty.call(TRANSITION_TABLE, currentStatus)
    ? TRANSITION_TABLE[currentStatus]
    : undefined;
  if (!transitions) {
    return {
      allowed: false,
      reason: `Unsupported settlement status "${String(currentStatus)}"`,
    };
  }

  const nextStatus = Object.prototype.hasOwnProperty.call(transitions, event)
    ? transitions[event]
    : undefined;
  if (!nextStatus) {
    return {
      allowed: false,
      reason: `Transition "${event}" is not permitted from settlement status "${currentStatus}"`,
    };
  }

  return {
    allowed: true,
    nextStatus,
    isTerminal: TERMINAL_STATUS_SET.has(nextStatus),
    affectsCustomerAccess: false,
  };
}

function rejectSettlement(
  reason: Extract<SettlementApplyResult, { readonly outcome: 'REJECTED' }>['reason'],
  detail: string,
): SettlementApplyResult {
  return {
    outcome: 'REJECTED',
    reason,
    detail,
    affectsCustomerAccess: false,
  };
}

function isDuplicateOrDelayedSettlementEvent(
  currentStatus: SettlementStatus,
  event: SettlementTransitionEvent,
): boolean {
  const target = EVENT_TARGET_STATUS[event];
  if (currentStatus === target) {
    // Re-initiation from SETTLEMENT_FAILED -> SETTLEMENT_PENDING is only idempotent
    // if already in SETTLEMENT_PENDING.
    return true;
  }
  // Delayed PAYOUT_HELD / PAYOUT_CREDITED arriving after settlement already reached
  // SETTLEMENT_COMPLETED or RECONCILED_OR_DISCREPANT is idempotently ignored.
  if (
    (event === 'PAYOUT_HELD' ||
      event === 'PAYOUT_CREDITED' ||
      event === 'HOLD_RELEASED_AND_SETTLED') &&
    (currentStatus === 'SETTLEMENT_COMPLETED' || currentStatus === 'RECONCILED_OR_DISCREPANT')
  ) {
    return true;
  }
  return false;
}

/**
 * Pure, deterministic merchant settlement event evaluator (doc 08 §15.4).
 * Preserves integer minor-unit monetary precision and currency separation.
 */
export function applySettlementEvent(
  settlement: SettlementSnapshot,
  evidence: SettlementEventEvidence,
): SettlementApplyResult {
  if (
    evidence.providerKey.trim().length === 0 ||
    !Number.isSafeInteger(evidence.grossAmountMinor) ||
    evidence.grossAmountMinor <= 0 ||
    !Number.isSafeInteger(evidence.providerFeeMinor) ||
    evidence.providerFeeMinor < 0 ||
    !Number.isSafeInteger(evidence.taxOrDeductionMinor) ||
    evidence.taxOrDeductionMinor < 0 ||
    !Number.isSafeInteger(evidence.netSettlementMinor) ||
    evidence.netSettlementMinor < 0 ||
    !Object.prototype.hasOwnProperty.call(EVENT_TARGET_STATUS, evidence.event)
  ) {
    return rejectSettlement(
      'INVALID_EVIDENCE',
      'Settlement evidence requires non-empty providerKey, valid event, positive integer grossAmountMinor, and non-negative integer fee/tax/net minor units',
    );
  }

  if (
    !isSupportedPaymentCurrency(settlement.grossCurrency) ||
    !isSupportedPaymentCurrency(evidence.grossCurrency) ||
    !isSupportedPaymentCurrency(settlement.settlementCurrency) ||
    !isSupportedPaymentCurrency(evidence.settlementCurrency)
  ) {
    return rejectSettlement(
      'INVALID_CURRENCY',
      'Gross and settlement currencies must be supported payment ISO-4217 currency codes',
    );
  }

  let parsedFxRate: ParsedDecimalRate | null = null;
  if (evidence.fxRate !== undefined && evidence.fxRate !== null) {
    parsedFxRate = parsePositiveDecimalRate(evidence.fxRate);
    if (!parsedFxRate) {
      return rejectSettlement(
        'INVALID_FX_RATE',
        'fxRate must be a positive non-zero decimal string without floating-point rounding',
      );
    }
  }

  if (settlement.providerKey !== evidence.providerKey) {
    return rejectSettlement(
      'PROVIDER_MISMATCH',
      `Expected provider "${settlement.providerKey}", received "${evidence.providerKey}"`,
    );
  }

  if (
    settlement.providerPaymentRef !== null &&
    evidence.providerPaymentRef !== undefined &&
    evidence.providerPaymentRef !== null &&
    settlement.providerPaymentRef !== evidence.providerPaymentRef
  ) {
    return rejectSettlement(
      'PAYMENT_REF_MISMATCH',
      `Expected providerPaymentRef "${settlement.providerPaymentRef}", received "${evidence.providerPaymentRef}"`,
    );
  }

  if (
    settlement.providerPayoutRef !== null &&
    evidence.providerPayoutRef !== undefined &&
    evidence.providerPayoutRef !== null &&
    settlement.providerPayoutRef !== evidence.providerPayoutRef
  ) {
    return rejectSettlement(
      'PAYOUT_REF_MISMATCH',
      `Expected providerPayoutRef "${settlement.providerPayoutRef}", received "${evidence.providerPayoutRef}"`,
    );
  }

  if (settlement.grossAmountMinor !== evidence.grossAmountMinor) {
    return rejectSettlement(
      'AMOUNT_MISMATCH',
      `Expected grossAmountMinor ${settlement.grossAmountMinor}, received ${evidence.grossAmountMinor}`,
    );
  }

  if (
    settlement.grossCurrency !== evidence.grossCurrency ||
    settlement.settlementCurrency !== evidence.settlementCurrency
  ) {
    return rejectSettlement(
      'CURRENCY_MISMATCH',
      `Currency mismatch: expected (${settlement.grossCurrency} -> ${settlement.settlementCurrency}), received (${evidence.grossCurrency} -> ${evidence.settlementCurrency})`,
    );
  }

  if (evidence.grossCurrency !== evidence.settlementCurrency && !parsedFxRate) {
    return rejectSettlement(
      'INVALID_FX_RATE',
      'Cross-currency settlement requires a positive non-zero fxRate',
    );
  }

  if (
    evidence.grossCurrency === evidence.settlementCurrency &&
    parsedFxRate !== null &&
    parsedFxRate.numerator !== 10n ** BigInt(parsedFxRate.scale)
  ) {
    return rejectSettlement(
      'INVALID_FX_RATE',
      'Same-currency settlement cannot specify a non-unity fxRate',
    );
  }

  if (
    evidence.reconciliationDiffMinor !== undefined &&
    evidence.reconciliationDiffMinor !== null &&
    !Number.isSafeInteger(evidence.reconciliationDiffMinor)
  ) {
    return rejectSettlement(
      'INVALID_EVIDENCE',
      'reconciliationDiffMinor must be a safe integer when provided',
    );
  }

  if (isDuplicateOrDelayedSettlementEvent(settlement.status, evidence.event)) {
    return {
      outcome: 'ALREADY_APPLIED',
      currentStatus: settlement.status,
      outcomeReason: 'ALREADY_APPLIED',
      affectsCustomerAccess: false,
    };
  }

  const transition = evaluateSettlementTransition(settlement.status, evidence.event);
  if (!transition.allowed) {
    return rejectSettlement('INVALID_TRANSITION', transition.reason);
  }

  const expectedNetSettlementMinor = computeExpectedSettlementMinor({
    grossAmountMinor: evidence.grossAmountMinor,
    providerFeeMinor: evidence.providerFeeMinor,
    taxOrDeductionMinor: evidence.taxOrDeductionMinor,
    grossCurrency: evidence.grossCurrency,
    settlementCurrency: evidence.settlementCurrency,
    parsedFxRate,
  });

  if (expectedNetSettlementMinor === null) {
    return rejectSettlement(
      'INVALID_EVIDENCE',
      'Unable to compute deterministic expected net settlement within safe integer bounds',
    );
  }

  const computedReconciliationDiffMinor = expectedNetSettlementMinor - evidence.netSettlementMinor;
  if (!Number.isSafeInteger(computedReconciliationDiffMinor)) {
    return rejectSettlement(
      'INVALID_EVIDENCE',
      'Computed reconciliationDiffMinor exceeds safe integer bounds',
    );
  }

  return {
    outcome: 'APPLIED',
    fromStatus: settlement.status,
    toStatus: transition.nextStatus,
    isTerminal: transition.isTerminal,
    affectsCustomerAccess: false,
    providerPayoutRef: evidence.providerPayoutRef ?? settlement.providerPayoutRef,
    reconciliationDiffMinor:
      transition.nextStatus === 'RECONCILED_OR_DISCREPANT'
        ? (evidence.reconciliationDiffMinor ?? computedReconciliationDiffMinor)
        : settlement.reconciliationDiffMinor,
  };
}
