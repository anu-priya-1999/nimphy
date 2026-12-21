import { Money } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import ebookPackJson from '../../../fixtures/rules/TEST_EBOOK_STANDARD/1.0.0/pack.json';
import paperbackV1PackJson from '../../../fixtures/rules/TEST_PAPERBACK_US/1.0.0/pack.json';
import {
  CALC_ENGINE_MODULE_VERSION,
  calculateBreakEven,
  calculatePerUnitEconomics,
  calculateSensitivity,
  calculateSingleScenario,
  calculateTriadScenarios,
  type CalcRulePack,
} from './index';

const paperbackPack = paperbackV1PackJson as unknown as CalcRulePack;
const ebookPack = ebookPackJson as unknown as CalcRulePack;

describe('v0.2.0 Financial Cost Model Semantics', () => {
  it('uses Rule Pack platform cost when no override is supplied', () => {
    const perUnit = calculatePerUnitEconomics(
      {
        listPriceMinor: 1499,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
      },
      paperbackPack,
    );

    expect(perUnit.effectivePlatformCostSource).toBe('rule_pack');
    expect(perUnit.exactEffectivePlatformCost.equals(perUnit.exactRulePackPlatformCost)).toBe(true);
    expect(perUnit.additionalUnitCostsTotalMinor).toBe(0);
    expect(perUnit.trace.engineVersion).toBe(CALC_ENGINE_MODULE_VERSION);
    expect(perUnit.trace.costBreakdown.effectivePlatformCostSource).toBe('rule_pack');
  });

  it('replaces Rule Pack platform cost with override without adding them together', () => {
    const withoutOverride = calculatePerUnitEconomics(
      {
        listPriceMinor: 1499,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
      },
      paperbackPack,
    );

    const withOverride = calculatePerUnitEconomics(
      {
        listPriceMinor: 1499,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 300,
      },
      paperbackPack,
    );

    expect(withOverride.effectivePlatformCostSource).toBe('override');
    expect(
      withOverride.exactRulePackPlatformCost.equals(withoutOverride.exactRulePackPlatformCost),
    ).toBe(true);
    expect(withOverride.exactEffectivePlatformCost.toDecimalString()).toBe('300');
    expect(withOverride.applicableCost?.amountMinor).toBe(300);
    expect(withOverride.grossRoyalty?.amountMinor).toBe(withoutOverride.grossRoyalty?.amountMinor);
    expect(withOverride.netContribution?.amountMinor).toBe(
      withOverride.grossRoyalty!.amountMinor - 300,
    );
    expect(withOverride.trace.costBreakdown.platformCostOverrideMinor).toBe(300);
  });

  it('adds additional per-unit expenses and applies cost variance ONLY to effective platform cost', () => {
    // Paperback 200p with override = 400 minor, additional = 100 + 50 = 150 minor, variance = +25%
    // Effective platform cost = 400 -> varied platform cost = 400 * 1.25 = 500
    // Additional unit costs (unvaried) = 150
    // Total variable cost per unit = 500 + 150 = 650 (NOT (400 + 150) * 1.25 = 687.5!)
    const scenario = calculateSingleScenario(
      {
        scenarioName: 'base',
        units: 100,
        listPriceMinor: 1499,
        costVariancePercent: '25',
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 400,
        additionalUnitCosts: [
          { label: 'Fulfillment', amountMinor: 100 },
          { label: 'Packaging', amountMinor: 50 },
        ],
      },
      paperbackPack,
    );

    expect(scenario.applicableCost.amountMinor).toBe(650 * 100);
    expect(scenario.trace.perUnitSummary.effectivePlatformCostSource).toBe('override');
    expect(scenario.trace.perUnitSummary.effectivePlatformCostDecimalString).toBe('400');
    expect(scenario.trace.perUnitSummary.variedPlatformCostDecimalString).toBe('500');
    expect(scenario.trace.perUnitSummary.additionalUnitCostsTotalMinor).toBe(150);
    expect(scenario.trace.perUnitSummary.exactApplicableCostVaried.decimalString).toBe('650');

    // Break-even with fixedCost = 60000 must use the exact same per-unit contribution
    const unitRoyaltyMinor = scenario.grossRoyalty.amountMinor / 100;
    const expectedUnitContribution = unitRoyaltyMinor - 650;
    const breakEven = calculateBreakEven(
      {
        fixedCost: Money.of(60000, 'USD'),
        listPriceMinor: 1499,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        costVariancePercent: '25',
        platformCostOverrideMinor: 400,
        additionalUnitCosts: [
          { label: 'Fulfillment', amountMinor: 100 },
          { label: 'Packaging', amountMinor: 50 },
        ],
      },
      paperbackPack,
    );

    expect(breakEven.reachable).toBe(true);
    expect(breakEven.unitContributionMinor).toBe(expectedUnitContribution);
    if (breakEven.reachable) {
      expect(breakEven.units).toBe(Math.ceil(60000 / expectedUnitContribution));
    }
    expect(breakEven.trace.costSummary?.effectivePlatformCostSource).toBe('override');
    expect(breakEven.trace.costSummary?.variedPlatformCostDecimalString).toBe('500');
    expect(breakEven.trace.costSummary?.additionalUnitCostsTotalMinor).toBe(150);
    expect(breakEven.trace.costSummary?.totalVariableCostDecimalString).toBe('650');
  });

  it('handles per_total rounding (ebook) with cost variance on platform cost only', () => {
    const scenario = calculateSingleScenario(
      {
        scenarioName: 'base',
        units: 10,
        listPriceMinor: 999,
        costVariancePercent: '50',
        currency: 'USD',
        format: 'ebook',
        fileSizeMb: '2',
        additionalUnitCosts: [{ label: 'Payment fee', amountMinor: 30 }],
      },
      ebookPack,
    );

    expect(scenario.trace.perUnitSummary.effectivePlatformCostSource).toBe('rule_pack');
    // For ebookPack, deliveryCost is applied only to platform cost, and 30 is added unvaried
    const rulePackPlatform = Number(
      scenario.trace.perUnitSummary.rulePackPlatformCostDecimalString,
    );
    const expectedVariedPlatform = rulePackPlatform * 1.5;
    expect(Number(scenario.trace.perUnitSummary.variedPlatformCostDecimalString)).toBe(
      expectedVariedPlatform,
    );
    expect(Number(scenario.trace.perUnitSummary.exactApplicableCostVaried.decimalString)).toBe(
      expectedVariedPlatform + 30,
    );
  });

  it('returns unreachable ZERO_CONTRIBUTION / NEGATIVE_CONTRIBUTION when additional unit costs eliminate margin', () => {
    const perUnit = calculatePerUnitEconomics(
      {
        listPriceMinor: 1000,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 100,
      },
      paperbackPack,
    );
    const grossRoyaltyMinor = perUnit.grossRoyalty!.amountMinor;
    const exactZeroAdditional = grossRoyaltyMinor - 100;

    const zeroBe = calculateBreakEven(
      {
        fixedCost: Money.of(10000, 'USD'),
        listPriceMinor: 1000,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 100,
        additionalUnitCosts: [{ label: 'Fee', amountMinor: exactZeroAdditional }],
      },
      paperbackPack,
    );

    expect(zeroBe.reachable).toBe(false);
    if (!zeroBe.reachable) {
      expect(zeroBe.unreachableReason).toBe('ZERO_CONTRIBUTION');
    }

    const negBe = calculateBreakEven(
      {
        fixedCost: Money.of(10000, 'USD'),
        listPriceMinor: 1000,
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 100,
        additionalUnitCosts: [{ label: 'Fee', amountMinor: exactZeroAdditional + 1 }],
      },
      paperbackPack,
    );

    expect(negBe.reachable).toBe(false);
    if (!negBe.reachable) {
      expect(negBe.unreachableReason).toBe('NEGATIVE_CONTRIBUTION');
    }
  });

  it('propagates platformCostOverrideMinor and additionalUnitCosts consistently through triad and sensitivity', () => {
    const triad = calculateTriadScenarios(
      {
        scenarios: {
          low: { units: 100, listPriceMinor: 1299, costVariancePercent: '10' },
          base: { units: 400, listPriceMinor: 1499, costVariancePercent: '0' },
          high: { units: 1000, listPriceMinor: 1799, costVariancePercent: '-10' },
        },
        currency: 'USD',
        format: 'paperback',
        pages: 200,
        platformCostOverrideMinor: 400,
        additionalUnitCosts: [{ label: 'Fulfillment', amountMinor: 100 }],
      },
      paperbackPack,
    );

    const sensitivity = calculateSensitivity(
      {
        baseline: {
          units: 400,
          listPriceMinor: 1499,
          costVariancePercent: '0',
          currency: 'USD',
          format: 'paperback',
          pages: 200,
          platformCostOverrideMinor: 400,
          additionalUnitCosts: [{ label: 'Fulfillment', amountMinor: 100 }],
        },
        drivers: [
          { driver: 'units', perturbation: 50 },
          { driver: 'costVariancePercent', perturbation: '10' },
        ],
      },
      paperbackPack,
    );

    expect(sensitivity.baseline.netContribution.amountMinor).toBe(
      triad.scenarios.base.netContribution.amountMinor,
    );
  });
});
