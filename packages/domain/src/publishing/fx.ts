import type { PublishingCurrencyCode } from '../money/currency';
import type { Provenance } from '../provenance/provenance';

/**
 * Immutable FX rate snapshot pinned into CalculationExecutionManifest for historical replay (ADR-030).
 */
export interface FxRateSnapshot {
  readonly baseCurrency: PublishingCurrencyCode;
  readonly quoteCurrency: PublishingCurrencyCode;
  readonly rateDecimal: string;
  readonly source: string;
  readonly provenance: Provenance;
  readonly retrievedAt: string;
  readonly effectiveFrom: string;
  readonly effectiveTo: string | null;
  readonly snapshotHash?: string;
}

/**
 * Explicit FX conversion record produced when publishingCurrency !== calculationCurrency.
 * Conservation: sourceAmount * rateDecimal === exactTargetDecimal;
 * exactTargetDecimal - roundingResidualDecimal === roundedTargetMinor.
 */
export interface FxConversionStep {
  readonly fromCurrency: PublishingCurrencyCode;
  readonly toCurrency: PublishingCurrencyCode;
  readonly fromMinorUnitExponent: 0 | 2 | 3;
  readonly toMinorUnitExponent: 0 | 2 | 3;
  readonly sourceAmountMinor: number;
  readonly rateDecimal: string;
  readonly exactTargetDecimal: string;
  readonly roundedTargetMinor: number;
  readonly roundingMode: 'round_half_up' | 'round_half_even' | 'round_down' | 'round_up';
  readonly roundingResidualDecimal: string;
  readonly fxSnapshot: FxRateSnapshot;
}
