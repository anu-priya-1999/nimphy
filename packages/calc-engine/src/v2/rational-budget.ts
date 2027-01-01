import { CalcBudgetExceededError, CalcOverflowError } from '../errors/calc-error';
import { Rational, type RoundingMode } from '../math/rational';

/**
 * Deterministic resource and complexity budgets for Rule Pack v2 evaluation (ADR-030 §E).
 */
export const EVALUATOR_BUDGET_LIMITS = Object.freeze({
  MAX_FORMULA_DEPTH: 4,
  MAX_AST_NODES: 64,
  MAX_ROUTE_HOPS: 4,
  MAX_BRACKETS_OR_TIERS: 16,
  MAX_DECIMAL_LENGTH: 50,
  MAX_REDUCED_BITS: 256,
  MAX_UNREDUCED_BITS: 512,
  MAX_UNIT_OPS: 256,
  MAX_REQUEST_OPS: 16384,
  MAX_SCENARIOS: 32,
  MAX_ROUTES: 16,
} as const);

export function bigIntBitLength(n: bigint): number {
  const abs = n < 0n ? -n : n;
  if (abs === 0n) return 0;
  return abs.toString(2).length;
}

function assertReducedBits(r: Rational, opName: string): void {
  const numBits = bigIntBitLength(r.numerator);
  const denBits = bigIntBitLength(r.denominator);
  if (
    numBits > EVALUATOR_BUDGET_LIMITS.MAX_REDUCED_BITS ||
    denBits > EVALUATOR_BUDGET_LIMITS.MAX_REDUCED_BITS
  ) {
    throw new CalcOverflowError(
      `Rational reduced bit length exceeded ${EVALUATOR_BUDGET_LIMITS.MAX_REDUCED_BITS} bits during ${opName}`,
      { numBits, denBits, opName },
    );
  }
}

function assertUnreducedBits(num: bigint, den: bigint, opName: string): void {
  const numBits = bigIntBitLength(num);
  const denBits = bigIntBitLength(den);
  if (
    numBits > EVALUATOR_BUDGET_LIMITS.MAX_UNREDUCED_BITS ||
    denBits > EVALUATOR_BUDGET_LIMITS.MAX_UNREDUCED_BITS
  ) {
    throw new CalcOverflowError(
      `Rational unreduced bit length exceeded ${EVALUATOR_BUDGET_LIMITS.MAX_UNREDUCED_BITS} bits during ${opName}`,
      { numBits, denBits, opName },
    );
  }
}

/**
 * Tracks deterministic operation counts and enforces per-op BigInt bit-length limits.
 * Every Rational arithmetic, decimal-parse, rounding, or FX operation counts as 1 op.
 */
export class BudgetedRationalContext {
  private unitOps = 0;
  private requestOps: number;
  private readonly maxUnitOps: number;
  private readonly maxRequestOps: number;

  constructor(
    initialRequestOps = 0,
    maxUnitOps: number = EVALUATOR_BUDGET_LIMITS.MAX_UNIT_OPS,
    maxRequestOps: number = EVALUATOR_BUDGET_LIMITS.MAX_REQUEST_OPS,
  ) {
    this.requestOps = initialRequestOps;
    this.maxUnitOps = maxUnitOps;
    this.maxRequestOps = maxRequestOps;
  }

  getUnitOps(): number {
    return this.unitOps;
  }

  getRequestOps(): number {
    return this.requestOps;
  }

  recordOp(opName: string): void {
    this.unitOps += 1;
    this.requestOps += 1;
    if (this.unitOps > this.maxUnitOps) {
      throw new CalcBudgetExceededError(
        'UNIT_OP_BUDGET_EXCEEDED',
        `Unit operation budget (${this.maxUnitOps}) exceeded at ${opName}`,
        { unitOps: this.unitOps, maxUnitOps: this.maxUnitOps, opName },
      );
    }
    if (this.requestOps > this.maxRequestOps) {
      throw new CalcBudgetExceededError(
        'REQUEST_OP_BUDGET_EXCEEDED',
        `Request operation budget (${this.maxRequestOps}) exceeded at ${opName}`,
        { requestOps: this.requestOps, maxRequestOps: this.maxRequestOps, opName },
      );
    }
  }

  fromDecimal(decimalStr: string): Rational {
    this.recordOp('fromDecimal');
    if (decimalStr.length > EVALUATOR_BUDGET_LIMITS.MAX_DECIMAL_LENGTH) {
      throw new CalcBudgetExceededError(
        'DECIMAL_LENGTH_EXCEEDED',
        `Decimal string length ${decimalStr.length} exceeds max ${EVALUATOR_BUDGET_LIMITS.MAX_DECIMAL_LENGTH}`,
      );
    }
    const r = Rational.fromDecimal(decimalStr);
    assertReducedBits(r, 'fromDecimal');
    return r;
  }

  fromMinor(minor: number): Rational {
    this.recordOp('fromMinor');
    const r = Rational.from(minor, 1);
    assertReducedBits(r, 'fromMinor');
    return r;
  }

  add(a: Rational, b: Rational): Rational {
    this.recordOp('add');
    const num = a.numerator * b.denominator + b.numerator * a.denominator;
    const den = a.denominator * b.denominator;
    assertUnreducedBits(num, den, 'add');
    const r = a.add(b);
    assertReducedBits(r, 'add');
    return r;
  }

  subtract(a: Rational, b: Rational): Rational {
    this.recordOp('subtract');
    const num = a.numerator * b.denominator - b.numerator * a.denominator;
    const den = a.denominator * b.denominator;
    assertUnreducedBits(num, den, 'subtract');
    const r = a.subtract(b);
    assertReducedBits(r, 'subtract');
    return r;
  }

  multiply(a: Rational, b: Rational): Rational {
    this.recordOp('multiply');
    const num = a.numerator * b.numerator;
    const den = a.denominator * b.denominator;
    assertUnreducedBits(num, den, 'multiply');
    const r = a.multiply(b);
    assertReducedBits(r, 'multiply');
    return r;
  }

  divide(a: Rational, b: Rational): Rational {
    this.recordOp('divide');
    const num = a.numerator * b.denominator;
    const den = a.denominator * b.numerator;
    assertUnreducedBits(num, den, 'divide');
    const r = a.divide(b);
    assertReducedBits(r, 'divide');
    return r;
  }

  round(a: Rational, mode: RoundingMode): { roundedMinor: number; residual: Rational } {
    this.recordOp('round');
    const roundedBig = a.round(mode);
    if (
      roundedBig > BigInt(Number.MAX_SAFE_INTEGER) ||
      roundedBig < BigInt(Number.MIN_SAFE_INTEGER)
    ) {
      throw new CalcOverflowError('Rounded minor unit amount exceeds safe integer range');
    }
    const roundedMinor = Number(roundedBig);
    const residual = a.subtract(Rational.from(roundedBig, 1n));
    assertReducedBits(residual, 'round');
    return { roundedMinor, residual };
  }
}
