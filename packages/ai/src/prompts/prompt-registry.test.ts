import { describe, expect, it } from 'vitest';
import { buildModelContext } from '../context/context-builder';
import type { ModelContextInput } from '../context/types';
import { AiPromptInvalidError } from '../errors/ai-error';
import {
  DEFAULT_PROMPT_REGISTRY,
  MEMO_DRAFT_PROMPT_ID,
  MEMO_DRAFT_V1_SCHEMA,
  MEMO_DRAFT_V1_TEMPLATE,
  MEMO_DRAFT_V1_VERSION,
  PromptRegistry,
} from './index';

function sampleContextInput(): ModelContextInput {
  return {
    asOf: '2026-12-01',
    ruleRef: {
      packKey: 'TEST_EBOOK_STANDARD',
      version: '1.0.0',
      marketplace: 'TEST_US',
      format: 'ebook',
      currency: 'USD',
    },
    scenarios: {
      low: {
        scenarioName: 'low',
        units: 50,
        listPrice: { amountMinor: 999, currency: 'USD' },
        revenue: { amountMinor: 49950, currency: 'USD' },
        grossRoyalty: { amountMinor: 34965, currency: 'USD' },
        applicableCost: { amountMinor: 1000, currency: 'USD' },
        netContribution: { amountMinor: 33965, currency: 'USD' },
      },
      base: {
        scenarioName: 'base',
        units: 200,
        listPrice: { amountMinor: 999, currency: 'USD' },
        revenue: { amountMinor: 199800, currency: 'USD' },
        grossRoyalty: { amountMinor: 139860, currency: 'USD' },
        applicableCost: { amountMinor: 4000, currency: 'USD' },
        netContribution: { amountMinor: 135860, currency: 'USD' },
      },
      high: {
        scenarioName: 'high',
        units: 500,
        listPrice: { amountMinor: 999, currency: 'USD' },
        revenue: { amountMinor: 499500, currency: 'USD' },
        grossRoyalty: { amountMinor: 349650, currency: 'USD' },
        applicableCost: { amountMinor: 10000, currency: 'USD' },
        netContribution: { amountMinor: 339650, currency: 'USD' },
      },
      ordering: {
        areInputsMonotonicallyOrdered: true,
        areTotalsMonotonicallyOrdered: true,
        netContributionOrderingSatisfied: true,
        revenueOrderingSatisfied: true,
      },
    },
    breakEven: {
      reachable: true,
      units: 15,
      revenue: { amountMinor: 14985, currency: 'USD' },
      fixedCost: { amountMinor: 10000, currency: 'USD' },
      unitContribution: { amountMinor: 679, currency: 'USD' },
    },
    sensitivity: {
      rankingMetric: 'impactScore',
      rankedDrivers: [
        {
          rank: 1,
          driver: 'units',
          perturbation: '10',
          baselineNetContribution: { amountMinor: 135860, currency: 'USD' },
          lowerNetContribution: { amountMinor: 122274, currency: 'USD' },
          upperNetContribution: { amountMinor: 149446, currency: 'USD' },
          deltaLower: { amountMinor: -13586, currency: 'USD' },
          deltaUpper: { amountMinor: 13586, currency: 'USD' },
          impactScore: { amountMinor: 13586, currency: 'USD' },
        },
      ],
    },
    provenanceMap: { listPrice: 'official_fact' },
    missingEvidence: [],
  };
}

describe('PromptRegistry & Versioned Prompt Templates', () => {
  it('registers and resolves versioned templates deterministically', () => {
    expect(DEFAULT_PROMPT_REGISTRY.isFrozen).toBe(true);
    expect(DEFAULT_PROMPT_REGISTRY.has(MEMO_DRAFT_PROMPT_ID, MEMO_DRAFT_V1_VERSION)).toBe(true);

    const tmpl = DEFAULT_PROMPT_REGISTRY.get(MEMO_DRAFT_PROMPT_ID, MEMO_DRAFT_V1_VERSION);
    expect(tmpl.id).toBe('memo_draft');
    expect(tmpl.version).toBe('1.0.0');
    expect(DEFAULT_PROMPT_REGISTRY.list()).toEqual([
      {
        id: 'memo_draft',
        version: '1.0.0',
        description: tmpl.description,
      },
    ]);
  });

  it('resolves the highest SemVer version when version is omitted', () => {
    const registry = new PromptRegistry()
      .register({ ...MEMO_DRAFT_V1_TEMPLATE, version: '1.0.0' })
      .register({ ...MEMO_DRAFT_V1_TEMPLATE, version: '1.2.0' })
      .register({ ...MEMO_DRAFT_V1_TEMPLATE, version: '1.1.5' })
      .freeze();

    expect(registry.get('memo_draft').version).toBe('1.2.0');
    expect(registry.get('memo_draft', '1.0.0').version).toBe('1.0.0');
  });

  it('rejects unknown prompts, invalid versions, duplicates, and frozen mutations', () => {
    const registry = new PromptRegistry().register(MEMO_DRAFT_V1_TEMPLATE);

    expect(() => registry.register(MEMO_DRAFT_V1_TEMPLATE)).toThrow(AiPromptInvalidError);
    expect(() => registry.register({ ...MEMO_DRAFT_V1_TEMPLATE, version: 'v1' })).toThrow(
      AiPromptInvalidError,
    );
    expect(() => registry.register({ ...MEMO_DRAFT_V1_TEMPLATE, id: 'Bad ID!' })).toThrow(
      AiPromptInvalidError,
    );

    registry.freeze();
    expect(() => registry.register({ ...MEMO_DRAFT_V1_TEMPLATE, version: '2.0.0' })).toThrow(
      AiPromptInvalidError,
    );

    expect(() => registry.get('unknown_prompt')).toThrow(AiPromptInvalidError);
    expect(() => registry.get('memo_draft', '9.9.9')).toThrow(AiPromptInvalidError);
  });

  it('renders memo_draft@1.0.0 with AIR rules, delimited context, and LlmStructuredRequest builder', () => {
    const built = buildModelContext(sampleContextInput());
    const rendered = MEMO_DRAFT_V1_TEMPLATE.render(built);
    const req = rendered.toLlmRequest({ correlationId: 'corr-step-19-test' });

    expect(req.promptId).toBe('memo_draft');
    expect(req.promptVersion).toBe('1.0.0');
    expect(req.system).toContain('AIR-01');
    expect(req.system).toContain('AIR-11');
    expect(req.user).toContain('<CALCULATION_CONTEXT>');
    expect(req.user).toContain('<UNTRUSTED_EVIDENCE_DATA>');
    expect(req.user).toContain('{{N:scenario.base.netContribution}}');
    expect(req.correlationId).toBe('corr-step-19-test');
  });

  it('deep-freezes MEMO_DRAFT_V1_SCHEMA including nested properties and arrays', () => {
    expect(Object.isFrozen(MEMO_DRAFT_V1_SCHEMA)).toBe(true);
    expect(Object.isFrozen(MEMO_DRAFT_V1_SCHEMA.required)).toBe(true);
    expect(Object.isFrozen(MEMO_DRAFT_V1_SCHEMA.properties)).toBe(true);

    const sectionsSchema = MEMO_DRAFT_V1_SCHEMA.properties?.['sections'];
    expect(Object.isFrozen(sectionsSchema)).toBe(true);
    expect(Object.isFrozen(sectionsSchema?.items)).toBe(true);

    const headingSchema = sectionsSchema?.items?.properties?.['heading'];
    expect(Object.isFrozen(headingSchema)).toBe(true);
    expect(Object.isFrozen(headingSchema?.enum)).toBe(true);

    expect(() => {
      (MEMO_DRAFT_V1_SCHEMA.required as string[]).push('injected');
    }).toThrow(TypeError);
    expect(() => {
      (headingSchema?.enum as string[]).push('injected_heading');
    }).toThrow(TypeError);
    expect(() => {
      (MEMO_DRAFT_V1_SCHEMA.properties as Record<string, unknown>)['extra'] = { type: 'string' };
    }).toThrow(TypeError);
  });
});
