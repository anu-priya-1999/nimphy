import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SCENARIO_DISCLAIMER_TEXT } from '@nimphy/domain';
import { CaseResultsView } from '../cases/case-results-view';
import { expectNoAxeViolations } from '../test-utils/axe';
import type {
  BreakEvenResultClientDto,
  CalculationRunClientDto,
  CalculationTraceClientDto,
  RulePackClientDto,
  ScenariosResultClientDto,
  SensitivityResultClientDto,
} from '@/lib/calculations/shared-validation';
import { BreakEvenCard } from './break-even-card';
import { RulePackChip } from './rule-pack-chip';
import { ScenarioTable } from './scenario-table';
import { SensitivityChart } from './sensitivity-chart';
import { TraceViewer } from './trace-viewer';

const SAMPLE_SCENARIOS: ScenariosResultClientDto = {
  low: {
    scenarioName: 'low',
    units: 100,
    listPrice: { amountMinor: 1499, currency: 'USD' },
    revenue: { amountMinor: 149900, currency: 'USD' },
    grossRoyalty: { amountMinor: 89940, currency: 'USD' },
    applicableCost: { amountMinor: 45200, currency: 'USD' },
    netContribution: { amountMinor: 44740, currency: 'USD' },
  },
  base: {
    scenarioName: 'base',
    units: 400,
    listPrice: { amountMinor: 1499, currency: 'USD' },
    revenue: { amountMinor: 599600, currency: 'USD' },
    grossRoyalty: { amountMinor: 359760, currency: 'USD' },
    applicableCost: { amountMinor: 180800, currency: 'USD' },
    netContribution: { amountMinor: 178960, currency: 'USD' },
  },
  high: {
    scenarioName: 'high',
    units: 1200,
    listPrice: { amountMinor: 1499, currency: 'USD' },
    revenue: { amountMinor: 1798800, currency: 'USD' },
    grossRoyalty: { amountMinor: 1079280, currency: 'USD' },
    applicableCost: { amountMinor: 542400, currency: 'USD' },
    netContribution: { amountMinor: 536880, currency: 'USD' },
  },
  ordering: {
    areInputsMonotonicallyOrdered: true,
    areTotalsMonotonicallyOrdered: true,
    netContributionOrderingSatisfied: true,
    revenueOrderingSatisfied: true,
  },
};

const SAMPLE_REACHABLE_BREAK_EVEN: BreakEvenResultClientDto = {
  reachable: true,
  units: 201,
  revenue: { amountMinor: 301299, currency: 'USD' },
  fixedCost: { amountMinor: 90000, currency: 'USD' },
  unitContributionMinor: 448,
};

const SAMPLE_SENSITIVITY: SensitivityResultClientDto = {
  rankingMetric: 'total_net_contribution',
  declaredDrivers: [
    { driver: 'listPriceMinor', perturbation: 200 },
    { driver: 'units', perturbation: 100 },
  ],
  rankedDrivers: [
    {
      rank: 1,
      driver: 'listPriceMinor',
      perturbation: 200,
      baselineValue: 1499,
      lowerValue: 1299,
      upperValue: 1699,
      baselineNetContribution: { amountMinor: 178960, currency: 'USD' },
      lowerNetContribution: { amountMinor: 130960, currency: 'USD' },
      upperNetContribution: { amountMinor: 226960, currency: 'USD' },
      deltaLower: { amountMinor: -48000, currency: 'USD' },
      deltaUpper: { amountMinor: 48000, currency: 'USD' },
      impactScore: { amountMinor: 48000, currency: 'USD' },
    },
    {
      rank: 2,
      driver: 'units',
      perturbation: 100,
      baselineValue: 400,
      lowerValue: 300,
      upperValue: 500,
      baselineNetContribution: { amountMinor: 178960, currency: 'USD' },
      lowerNetContribution: { amountMinor: 134220, currency: 'USD' },
      upperNetContribution: { amountMinor: 223700, currency: 'USD' },
      deltaLower: { amountMinor: -44740, currency: 'USD' },
      deltaUpper: { amountMinor: 44740, currency: 'USD' },
      impactScore: { amountMinor: 44740, currency: 'USD' },
    },
  ],
};

const SAMPLE_RUN: CalculationRunClientDto = {
  runId: '11111111-1111-4111-8111-111111111111',
  revisionId: '22222222-2222-4222-8222-222222222222',
  ruleRef: {
    id: '550e8400-e29b-41d4-a716-446655440002',
    packKey: 'TEST_PAPERBACK_US',
    version: '1.0.0',
    contentHash: 'sha256:2402d7652e25333aa0a7fe1e752ef91f9f7e523192599156a911568811867e50',
    marketplace: 'TEST_MARKETPLACE',
    format: 'paperback',
    currency: 'USD',
  },
  engineVersion: '0.1.0',
  asOf: '2025-06-01',
  resultsHash: 'sha256:abcdef1234567890',
  scenarios: SAMPLE_SCENARIOS,
  breakEven: SAMPLE_REACHABLE_BREAK_EVEN,
  sensitivity: SAMPLE_SENSITIVITY,
  missingEvidence: ['inputs.unitCost'],
  isIllustrative: true,
  disclaimer: SCENARIO_DISCLAIMER_TEXT,
  createdAt: '2025-06-01T12:00:00.000Z',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ScenarioTable', () => {
  it('renders Low, Base, and High rows with monotonic ordering badge and passes axe-core', async () => {
    const { container } = render(<ScenarioTable scenarios={SAMPLE_SCENARIOS} />);

    expect(screen.getByText('Scenario Results')).toBeTruthy();
    expect(screen.getByText('Monotonic ordering verified')).toBeTruthy();
    expect(screen.getAllByText('$1,789.60').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('$5,368.80').length).toBeGreaterThanOrEqual(1);

    const highTab = screen.getByRole('tab', { name: 'High' });
    fireEvent.click(highTab);
    expect(highTab.getAttribute('aria-selected')).toBe('true');

    await expectNoAxeViolations(container);
  });
});

describe('BreakEvenCard', () => {
  it('renders reachable break-even metrics and passes axe-core', async () => {
    const { container } = render(<BreakEvenCard breakEven={SAMPLE_REACHABLE_BREAK_EVEN} />);

    expect(screen.getByText('Reachable')).toBeTruthy();
    expect(screen.getByText('201')).toBeTruthy();
    expect(screen.getByText('$3,012.99')).toBeTruthy();
    expect(screen.getByText('$900.00')).toBeTruthy();
    expect(screen.getByText('$4.48')).toBeTruthy();

    await expectNoAxeViolations(container);
  });

  it('renders ZERO_CONTRIBUTION without fabricated zero units or revenue', async () => {
    const { container } = render(
      <BreakEvenCard
        breakEven={{
          reachable: false,
          unreachableReason: 'ZERO_CONTRIBUTION',
          fixedCost: { amountMinor: 90000, currency: 'USD' },
          unitContributionMinor: 0,
        }}
      />,
    );

    expect(screen.getByText('Unreachable')).toBeTruthy();
    expect(screen.getByText(/ZERO_CONTRIBUTION/)).toBeTruthy();
    expect(screen.queryByText('Break-even units')).toBeNull();
    await expectNoAxeViolations(container);
  });

  it('renders NEGATIVE_CONTRIBUTION without fabricated zero units or revenue', async () => {
    const { container } = render(
      <BreakEvenCard
        breakEven={{
          reachable: false,
          unreachableReason: 'NEGATIVE_CONTRIBUTION',
          fixedCost: { amountMinor: 90000, currency: 'USD' },
          unitContributionMinor: -120,
        }}
      />,
    );

    expect(screen.getByText(/NEGATIVE_CONTRIBUTION/)).toBeTruthy();
    expect(screen.getByText('-$1.20')).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});

describe('SensitivityChart', () => {
  it('renders ranked drivers in server order with accessible table alternative', async () => {
    const { container } = render(<SensitivityChart sensitivity={SAMPLE_SENSITIVITY} />);

    expect(screen.getByText('Sensitivity Analysis')).toBeTruthy();
    expect(screen.getByRole('img')).toBeTruthy();
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getAllByText('List price').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('$480.00').length).toBeGreaterThanOrEqual(1);

    await expectNoAxeViolations(container);
  });
});

describe('TraceViewer', () => {
  it('lazy-loads trace, handles tabs, and handles failure and empty states', async () => {
    const sampleTrace: CalculationTraceClientDto = {
      scenarios: {
        low: {
          engineVersion: '0.1.0',
          scenarioName: 'low',
          rulePackRef: { id: 'p', packKey: 'TEST', version: '1.0.0', contentHash: 'sha256:1' },
          input: {
            scenarioName: 'low',
            units: 100,
            listPriceMinor: 1499,
            costVariancePercent: '0',
            currency: 'USD',
            format: 'paperback',
          },
          perUnitSummary: {
            listPriceMinor: 1499,
            exactGrossRoyalty: { numerator: '8994', denominator: '10', decimalString: '899.4' },
            exactApplicableCost: { numerator: '452', denominator: '1', decimalString: '452' },
            exactApplicableCostVaried: {
              numerator: '452',
              denominator: '1',
              decimalString: '452',
            },
            costVariancePercent: '0',
            perUnitGrossRoyaltyMinor: 899,
            perUnitApplicableCostMinor: 452,
            perUnitNetContributionMinor: 447,
          },
          aggregation: {
            quantity: 100,
            roundingPoint: 'per_unit',
            roundingMode: 'round_half_even',
            exactTotalRoyalty: { numerator: '89940', denominator: '1', decimalString: '89940' },
            exactTotalCost: { numerator: '45200', denominator: '1', decimalString: '45200' },
            exactTotalContribution: {
              numerator: '44740',
              denominator: '1',
              decimalString: '44740',
            },
            totalRoyaltyMinor: 89940,
            totalCostMinor: 45200,
            totalContributionMinor: 44740,
            totalRevenueMinor: 149900,
          },
          roundingOperations: [],
          steps: [],
        },
        base: {
          engineVersion: '0.1.0',
          scenarioName: 'base',
          rulePackRef: { id: 'p', packKey: 'TEST', version: '1.0.0', contentHash: 'sha256:1' },
          input: {
            scenarioName: 'base',
            units: 400,
            listPriceMinor: 1499,
            costVariancePercent: '0',
            currency: 'USD',
            format: 'paperback',
          },
          perUnitSummary: {
            listPriceMinor: 1499,
            exactGrossRoyalty: { numerator: '8994', denominator: '10', decimalString: '899.4' },
            exactApplicableCost: { numerator: '452', denominator: '1', decimalString: '452' },
            exactApplicableCostVaried: {
              numerator: '452',
              denominator: '1',
              decimalString: '452',
            },
            costVariancePercent: '0',
            perUnitGrossRoyaltyMinor: 899,
            perUnitApplicableCostMinor: 452,
            perUnitNetContributionMinor: 447,
          },
          aggregation: {
            quantity: 400,
            roundingPoint: 'per_unit',
            roundingMode: 'round_half_even',
            exactTotalRoyalty: { numerator: '359760', denominator: '1', decimalString: '359760' },
            exactTotalCost: { numerator: '180800', denominator: '1', decimalString: '180800' },
            exactTotalContribution: {
              numerator: '178960',
              denominator: '1',
              decimalString: '178960',
            },
            totalRoyaltyMinor: 359760,
            totalCostMinor: 180800,
            totalContributionMinor: 178960,
            totalRevenueMinor: 599600,
          },
          roundingOperations: [],
          steps: [],
        },
        high: {
          engineVersion: '0.1.0',
          scenarioName: 'high',
          rulePackRef: { id: 'p', packKey: 'TEST', version: '1.0.0', contentHash: 'sha256:1' },
          input: {
            scenarioName: 'high',
            units: 1200,
            listPriceMinor: 1499,
            costVariancePercent: '0',
            currency: 'USD',
            format: 'paperback',
          },
          perUnitSummary: {
            listPriceMinor: 1499,
            exactGrossRoyalty: { numerator: '8994', denominator: '10', decimalString: '899.4' },
            exactApplicableCost: { numerator: '452', denominator: '1', decimalString: '452' },
            exactApplicableCostVaried: {
              numerator: '452',
              denominator: '1',
              decimalString: '452',
            },
            costVariancePercent: '0',
            perUnitGrossRoyaltyMinor: 899,
            perUnitApplicableCostMinor: 452,
            perUnitNetContributionMinor: 447,
          },
          aggregation: {
            quantity: 1200,
            roundingPoint: 'per_unit',
            roundingMode: 'round_half_even',
            exactTotalRoyalty: { numerator: '1079280', denominator: '1', decimalString: '1079280' },
            exactTotalCost: { numerator: '542400', denominator: '1', decimalString: '542400' },
            exactTotalContribution: {
              numerator: '536880',
              denominator: '1',
              decimalString: '536880',
            },
            totalRoyaltyMinor: 1079280,
            totalCostMinor: 542400,
            totalContributionMinor: 536880,
            totalRevenueMinor: 1798800,
          },
          roundingOperations: [],
          steps: [],
        },
      },
      breakEven: {
        engineVersion: '0.1.0',
        rulePackRef: { id: 'p', packKey: 'TEST', version: '1.0.0', contentHash: 'sha256:1' },
        input: {
          fixedCostMinor: 90000,
          currency: 'USD',
          listPriceMinor: 1499,
          format: 'paperback',
          costVariancePercent: '0',
        },
        unitContribution: {
          roundingPoint: 'per_unit',
          roundingMode: 'round_half_even',
          exact: { numerator: '448', denominator: '1', decimalString: '448' },
          unitContributionMinor: 448,
        },
        division: {
          numerator: '90000',
          denominator: '448',
          quotient: '200',
          remainder: '400',
          isExactDivision: false,
          ceilingApplied: true,
        },
        result: { reachable: true, units: 201, revenueMinor: 301299 },
        steps: [],
      },
      sensitivity: {
        engineVersion: '0.1.0',
        rulePackRef: { id: 'p', packKey: 'TEST', version: '1.0.0', contentHash: 'sha256:1' },
        baselineInput: {
          scenarioName: 'base',
          units: 400,
          listPriceMinor: 1499,
          costVariancePercent: '0',
          currency: 'USD',
          format: 'paperback',
        },
        unchangedInputs: { currency: 'USD', format: 'paperback' },
        declaredDrivers: [{ driver: 'units', perturbation: 100 }],
        rankingMetric: 'total_net_contribution',
        baselineScenarioTrace: {} as never,
        driverEvaluations: [],
        rankingDecisions: [
          { rank: 1, driver: 'units', impactScoreMinor: 44740, tieBrokenByDriverName: false },
        ],
        rankedDriverOrder: ['units'],
      },
    };

    const onLoadTrace = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(sampleTrace);

    const { container } = render(<TraceViewer runId="run-1" onLoadTrace={onLoadTrace} />);

    fireEvent.click(screen.getByRole('button', { name: 'Load calculation trace' }));
    await waitFor(() => {
      expect(screen.getByText(/Unable to load calculation trace/i)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Retry loading trace' }));
    await waitFor(() => {
      expect(screen.getByText('178960')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Break-even' }));
    expect(screen.getByText('201')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Sensitivity' }));
    expect(screen.getByText('units')).toBeTruthy();

    await expectNoAxeViolations(container);
  });

  it('renders empty state when trace resolves to undefined', async () => {
    const onLoadTrace = vi.fn().mockResolvedValueOnce(undefined);
    render(<TraceViewer runId="run-1" onLoadTrace={onLoadTrace} />);

    fireEvent.click(screen.getByRole('button', { name: 'Load calculation trace' }));
    await waitFor(() => {
      expect(screen.getByText('No trace available')).toBeTruthy();
    });
  });
});

describe('RulePackChip & CaseResultsView', () => {
  it('renders immutable ruleRef, loads EP-014 details, and displays canonical disclaimer', async () => {
    const details: RulePackClientDto = {
      id: SAMPLE_RUN.ruleRef.id,
      packKey: SAMPLE_RUN.ruleRef.packKey,
      version: SAMPLE_RUN.ruleRef.version,
      status: 'published',
      marketplace: SAMPLE_RUN.ruleRef.marketplace,
      format: SAMPLE_RUN.ruleRef.format,
      currency: SAMPLE_RUN.ruleRef.currency,
      effectiveFrom: '2025-01-01',
      effectiveTo: '2025-12-31',
      sourceRef: 'Synthetic Test Specification SYNTH-PRINT-001',
      sourceRetrievedAt: '2025-01-01',
      content: {},
      contentHash: SAMPLE_RUN.ruleRef.contentHash,
      createdAt: '2025-01-01T00:00:00.000Z',
    };

    const onLoadDetails = vi.fn().mockResolvedValueOnce(details);
    const { container } = render(
      <RulePackChip ruleRef={SAMPLE_RUN.ruleRef} onLoadDetails={onLoadDetails} />,
    );

    expect(screen.getByText('TEST_PAPERBACK_US v1.0.0')).toBeTruthy();
    expect(screen.getByText('Synthetic TEST_* pack')).toBeTruthy();
    expect(screen.getByText('Immutable for this run')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'View Rule Pack details' }));
    await waitFor(() => {
      expect(screen.getByText('Synthetic Test Specification SYNTH-PRINT-001')).toBeTruthy();
    });

    await expectNoAxeViolations(container);
  });

  it('CaseResultsView renders disclaimer, missing evidence callout, and all result sections', async () => {
    const { container } = render(
      <CaseResultsView
        caseId="33333333-3333-4333-8333-333333333333"
        caseTitle="Paperback Launch Case"
        caseStatus="active"
        revisionNo={1}
        run={SAMPLE_RUN}
      />,
    );

    expect(screen.getByText(SCENARIO_DISCLAIMER_TEXT)).toBeTruthy();
    expect(screen.getByText(/1 input field lacks supporting evidence/i)).toBeTruthy();
    expect(screen.getByText('Scenario Results')).toBeTruthy();
    expect(screen.getByText('Break-Even Analysis')).toBeTruthy();
    expect(screen.getByText('Sensitivity Analysis')).toBeTruthy();
    expect(screen.getByText('Calculation Trace')).toBeTruthy();

    await expectNoAxeViolations(container);
  });
});
