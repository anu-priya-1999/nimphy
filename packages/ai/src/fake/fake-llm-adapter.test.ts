import { describe, expect, it } from 'vitest';
import { buildModelContext } from '../context/context-builder';
import type { ModelContextInput } from '../context/types';
import {
  AiBudgetExceededError,
  AiOutputRejectedError,
  AiProviderUnavailableError,
  AiRequestInvalidError,
} from '../errors/ai-error';
import type { JsonSchema, LlmPort, LlmStructuredRequest } from '../port/types';
import { MEMO_DRAFT_V1_TEMPLATE, type MemoDraftOutput } from '../prompts/memo-draft-v1';
import { FAKE_LLM_DEFAULT_MODEL_ID, FakeLlmAdapter } from './fake-llm-adapter';

function createSampleBuiltContext() {
  const input: ModelContextInput = {
    asOf: '2026-12-01',
    ruleRef: {
      packKey: 'TEST_PAPERBACK_US',
      version: '1.0.0',
      marketplace: 'TEST_US',
      format: 'paperback',
      currency: 'USD',
    },
    scenarios: {
      low: {
        scenarioName: 'low',
        units: 100,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 149900, currency: 'USD' },
        grossRoyalty: { amountMinor: 89940, currency: 'USD' },
        applicableCost: { amountMinor: 35000, currency: 'USD' },
        netContribution: { amountMinor: 54940, currency: 'USD' },
      },
      base: {
        scenarioName: 'base',
        units: 500,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 749500, currency: 'USD' },
        grossRoyalty: { amountMinor: 449700, currency: 'USD' },
        applicableCost: { amountMinor: 175000, currency: 'USD' },
        netContribution: { amountMinor: 274700, currency: 'USD' },
      },
      high: {
        scenarioName: 'high',
        units: 1000,
        listPrice: { amountMinor: 1499, currency: 'USD' },
        revenue: { amountMinor: 1499000, currency: 'USD' },
        grossRoyalty: { amountMinor: 899400, currency: 'USD' },
        applicableCost: { amountMinor: 350000, currency: 'USD' },
        netContribution: { amountMinor: 549400, currency: 'USD' },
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
      units: 182,
      revenue: { amountMinor: 272818, currency: 'USD' },
      fixedCost: { amountMinor: 100000, currency: 'USD' },
      unitContribution: { amountMinor: 550, currency: 'USD' },
    },
    sensitivity: {
      rankingMetric: 'impactScore',
      rankedDrivers: [
        {
          rank: 1,
          driver: 'listPriceMinor',
          perturbation: '10',
          baselineNetContribution: { amountMinor: 274700, currency: 'USD' },
          lowerNetContribution: { amountMinor: 199750, currency: 'USD' },
          upperNetContribution: { amountMinor: 349650, currency: 'USD' },
          deltaLower: { amountMinor: -74950, currency: 'USD' },
          deltaUpper: { amountMinor: 74950, currency: 'USD' },
          impactScore: { amountMinor: 74950, currency: 'USD' },
        },
      ],
    },
    provenanceMap: { listPrice: 'official_fact', units: 'estimate' },
    missingEvidence: ['unitProductionCost'],
  };
  return buildModelContext(input);
}

describe('FakeLlmAdapter', () => {
  it('implements LlmPort and returns deterministic structured responses for equivalent requests', async () => {
    const built = createSampleBuiltContext();
    const req = MEMO_DRAFT_V1_TEMPLATE.render(built).toLlmRequest();

    const adapterA: LlmPort = new FakeLlmAdapter();
    const adapterB = new FakeLlmAdapter();

    const resA = await adapterA.generateStructured<MemoDraftOutput>(req);
    const resB = await adapterB.generateStructured<MemoDraftOutput>(req);

    expect(resA).toEqual(resB);
    expect(resA.modelId).toBe(FAKE_LLM_DEFAULT_MODEL_ID);
    expect(resA.promptId).toBe('memo_draft');
    expect(resA.promptVersion).toBe('1.0.0');
    expect(resA.output.disclaimerAcknowledged).toBe(true);
    expect(resA.output.summary).toContain('{{N:scenario.base.netContribution}}');
    expect(resA.output.missingEvidenceNotes[0]).toContain('unitProductionCost');
    expect(resA.usage.totalTokens).toBe(resA.usage.inputTokens + resA.usage.outputTokens);
  });

  it('rejects malformed JSON and schema-violating outputs with AiOutputRejectedError', async () => {
    const built = createSampleBuiltContext();
    const req = MEMO_DRAFT_V1_TEMPLATE.render(built).toLlmRequest();

    const malformedAdapter = new FakeLlmAdapter({
      behavior: { mode: 'fixed_response', response: '{not-valid-json' },
    });
    await expect(malformedAdapter.generateStructured(req)).rejects.toThrow(AiOutputRejectedError);

    const wrongShapeAdapter = new FakeLlmAdapter({
      behavior: {
        mode: 'fixed_response',
        response: { summary: 'only summary, missing required fields' },
      },
    });
    await expect(wrongShapeAdapter.generateStructured(req)).rejects.toThrow(AiOutputRejectedError);

    const extraPropAdapter = new FakeLlmAdapter({
      behavior: {
        mode: 'fixed_response',
        response: {
          summary: 'ok',
          sections: [
            { heading: 'executive_summary', paragraphs: [{ text: 'hi', numberRefs: [] }] },
          ],
          uncertainties: [],
          missingEvidenceNotes: [],
          questionsToInvestigate: [],
          disclaimerAcknowledged: true,
          unexpectedField: 'forbidden',
        },
      },
    });
    await expect(extraPropAdapter.generateStructured(req)).rejects.toThrow(AiOutputRejectedError);
  });

  it('validates requests at the port boundary and rejects invalid requests', async () => {
    const adapter = new FakeLlmAdapter();
    const invalidReq = {
      promptId: '',
      promptVersion: '1.0.0',
      system: 'sys',
      user: 'usr',
      schema: { type: 'object' },
      maxOutputTokens: 100,
      timeoutMs: 1000,
    } as LlmStructuredRequest<unknown>;

    await expect(adapter.generateStructured(invalidReq)).rejects.toThrow(AiRequestInvalidError);

    await expect(
      adapter.generateStructured({
        ...invalidReq,
        promptId: 'valid',
        correlationId: 'bad\ncorrelation',
      }),
    ).rejects.toThrow(AiRequestInvalidError);
  });

  it('propagates explicit provider failure modes and supports deterministic retry sequences', async () => {
    const customSchema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['status'],
      properties: { status: { type: 'string', enum: ['ok'] } },
    };
    const req: LlmStructuredRequest<{ readonly status: string }> = {
      promptId: 'health_check',
      promptVersion: '1.0.0',
      system: 'Check status',
      user: 'Return ok',
      schema: customSchema,
      maxOutputTokens: 100,
      timeoutMs: 1000,
    };

    const unavailable = new FakeLlmAdapter({
      behavior: { mode: 'fail_unavailable', message: 'Upstream 503' },
    });
    await expect(unavailable.generateStructured(req)).rejects.toThrow(AiProviderUnavailableError);

    const budget = new FakeLlmAdapter({
      behavior: { mode: 'fail_budget' },
    });
    await expect(budget.generateStructured(req)).rejects.toThrow(AiBudgetExceededError);

    const sequenceAdapter = new FakeLlmAdapter({
      sequence: [
        { mode: 'fail_unavailable' },
        { mode: 'fixed_response', response: '{"status":"ok"}' },
      ],
    });
    await expect(sequenceAdapter.generateStructured(req)).rejects.toThrow(
      AiProviderUnavailableError,
    );
    const secondAttempt = await sequenceAdapter.generateStructured(req);
    expect(secondAttempt.output).toEqual({ status: 'ok' });
    expect(sequenceAdapter.getRecordedCalls()).toHaveLength(2);
  });

  it('rejects responses exceeding maxOutputTokens budget', async () => {
    const built = createSampleBuiltContext();
    const req = MEMO_DRAFT_V1_TEMPLATE.render(built).toLlmRequest({ maxOutputTokens: 5 });
    const adapter = new FakeLlmAdapter();

    await expect(adapter.generateStructured(req)).rejects.toThrow(AiBudgetExceededError);
  });

  it('isolates fixed_response objects and arrays from caller and configuration mutations', async () => {
    const schema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['nested', 'items'],
      properties: {
        nested: {
          type: 'object',
          additionalProperties: false,
          required: ['label'],
          properties: { label: { type: 'string' } },
        },
        items: {
          type: 'array',
          items: { type: 'string' },
        },
      },
    };
    const configuredResponse = {
      nested: { label: 'initial' },
      items: ['one', 'two'],
    };
    const req: LlmStructuredRequest<{
      nested: { label: string };
      items: string[];
    }> = {
      promptId: 'isolation_test',
      promptVersion: '1.0.0',
      system: 'sys',
      user: 'usr',
      schema,
      maxOutputTokens: 200,
      timeoutMs: 1000,
    };

    const adapter = new FakeLlmAdapter({
      behavior: { mode: 'fixed_response', response: configuredResponse },
    });

    // Mutate caller's original configuration object after adapter construction
    configuredResponse.nested.label = 'mutated-config';
    configuredResponse.items.push('mutated-config-item');

    const first = await adapter.generateStructured(req);
    expect(first.output).toEqual({
      nested: { label: 'initial' },
      items: ['one', 'two'],
    });

    // Mutate returned output from first call
    first.output.nested.label = 'mutated-output';
    first.output.items.push('mutated-output-item');

    const second = await adapter.generateStructured(req);
    expect(second.output).toEqual({
      nested: { label: 'initial' },
      items: ['one', 'two'],
    });

    const recordedCalls = adapter.getRecordedCalls();
    expect(Object.isFrozen(recordedCalls)).toBe(true);
    expect(Object.isFrozen(recordedCalls[0])).toBe(true);
  });
});
