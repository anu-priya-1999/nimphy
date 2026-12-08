import { sha256Hex } from '@nimphy/domain';
import {
  AiBudgetExceededError,
  AiOutputRejectedError,
  AiProviderUnavailableError,
} from '../errors/ai-error';
import { parseAndValidateStructuredOutput } from '../port/schema-validator';
import { validateLlmRequest } from '../port/request-validator';
import type {
  JsonSchema,
  LlmPort,
  LlmStructuredRequest,
  LlmStructuredResponse,
  LlmTokenUsage,
} from '../port/types';
import { MEMO_DRAFT_PROMPT_ID, type MemoDraftOutput } from '../prompts/memo-draft-v1';
import { NUMBER_TOKEN_GLOBAL_REGEX } from '../tokens/number-token-registry';

export const FAKE_LLM_DEFAULT_MODEL_ID = 'fake-deterministic-v1';

export type FakeLlmBehavior =
  | { readonly mode: 'deterministic' }
  | { readonly mode: 'fixed_response'; readonly response: unknown }
  | { readonly mode: 'fail_unavailable'; readonly message?: string }
  | { readonly mode: 'fail_budget'; readonly message?: string }
  | { readonly mode: 'fail_output_rejected'; readonly message?: string };

export interface FakeLlmAdapterOptions {
  readonly modelId?: string;
  readonly behavior?: FakeLlmBehavior;
  readonly sequence?: readonly FakeLlmBehavior[];
}

export interface FakeLlmRecordedCall {
  readonly callIndex: number;
  readonly promptId: string;
  readonly promptVersion: string;
  readonly requestDigest: string;
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
  readonly correlationId?: string;
}

function cloneJsonValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneJsonValue(item)) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    copy[key] = cloneJsonValue(entryValue);
  }
  return copy as T;
}

function cloneBehavior(behavior: FakeLlmBehavior): FakeLlmBehavior {
  if (behavior.mode === 'fixed_response') {
    return {
      mode: 'fixed_response',
      response: cloneJsonValue(behavior.response),
    };
  }
  return { ...behavior };
}

function estimateTokenCount(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function extractTokensFromUserPrompt(userPrompt: string): readonly string[] {
  const seen = new Set<string>();
  const matches = userPrompt.matchAll(NUMBER_TOKEN_GLOBAL_REGEX);
  for (const match of matches) {
    if (match[0]) {
      seen.add(match[0]);
    }
  }
  return Array.from(seen);
}

function extractMissingEvidenceFromPrompt(userPrompt: string): readonly string[] {
  const lines = userPrompt.split('\n');
  const items: string[] = [];
  let inMissingSection = false;
  for (const line of lines) {
    if (line.trim() === 'missingEvidence:') {
      inMissingSection = true;
      continue;
    }
    if (inMissingSection) {
      if (line.startsWith('  - ')) {
        items.push(line.slice(4).trim());
      } else {
        break;
      }
    }
  }
  return items;
}

function buildDeterministicMemoDraft(userPrompt: string): MemoDraftOutput {
  const tokens = extractTokensFromUserPrompt(userPrompt);
  const missingEvidence = extractMissingEvidenceFromPrompt(userPrompt);
  const hasUncertainty = userPrompt.includes('hasUncertainty: true');
  const digest = sha256Hex(userPrompt).slice(0, 12);

  const pickToken = (keyPart: string): string | undefined =>
    tokens.find((t) => t.includes(keyPart));

  const baseNet = pickToken('scenario.base.netContribution') ?? tokens[0];
  const lowNet = pickToken('scenario.low.netContribution') ?? baseNet;
  const highNet = pickToken('scenario.high.netContribution') ?? baseNet;
  const breakEvenUnits = pickToken('breakEven.units');
  const breakEvenFixed = pickToken('breakEven.fixedCost');
  const topSensitivity = pickToken('impactScore');

  const summaryRefs = [baseNet].filter((t): t is string => t !== undefined);
  const scenarioRefs = [lowNet, baseNet, highNet].filter((t): t is string => t !== undefined);
  const breakEvenRefs = [breakEvenUnits, breakEvenFixed].filter(
    (t): t is string => t !== undefined,
  );
  const sensitivityRefs = [topSensitivity].filter((t): t is string => t !== undefined);

  return {
    summary: `Illustrative deterministic memo summary (${digest}) grounded in ${summaryRefs.length > 0 ? summaryRefs[0] : 'supplied scenario inputs'}.`,
    sections: [
      {
        heading: 'executive_summary',
        paragraphs: [
          {
            text:
              baseNet !== undefined
                ? `Under the base illustrative scenario, projected net contribution is ${baseNet}.`
                : 'Illustrative scenario results are summarized from the supplied calculation run.',
            numberRefs: summaryRefs,
          },
        ],
      },
      {
        heading: 'scenario_comparison',
        paragraphs: [
          {
            text:
              scenarioRefs.length > 0
                ? `Across low, base, and high scenarios, net contribution spans ${scenarioRefs.join(', ')}.`
                : 'Low, base, and high scenarios are presented for planning comparison.',
            numberRefs: scenarioRefs,
          },
        ],
      },
      {
        heading: 'break_even_analysis',
        paragraphs: [
          {
            text:
              breakEvenUnits !== undefined && breakEvenFixed !== undefined
                ? `Break-even is reached at ${breakEvenUnits} against fixed costs of ${breakEvenFixed}.`
                : breakEvenFixed !== undefined
                  ? `Break-even is not reached against fixed costs of ${breakEvenFixed}.`
                  : 'Break-even analysis reflects the supplied unit contribution and fixed cost inputs.',
            numberRefs: breakEvenRefs,
          },
        ],
      },
      {
        heading: 'sensitivity_drivers',
        paragraphs: [
          {
            text:
              topSensitivity !== undefined
                ? `The highest-ranked sensitivity driver shows an impact score of ${topSensitivity}.`
                : 'Sensitivity drivers are ordered by the calculation engine ranking.',
            numberRefs: sensitivityRefs,
          },
        ],
      },
    ],
    uncertainties: hasUncertainty
      ? [
          'Key inputs carry estimate or assumption provenance and represent illustrative planning scenarios rather than guaranteed outcomes.',
        ]
      : ['All projections remain illustrative planning scenarios subject to market conditions.'],
    missingEvidenceNotes:
      missingEvidence.length > 0
        ? missingEvidence.map((field) => `Supporting evidence is missing for ${field}.`)
        : ['No missing evidence fields were flagged in the supplied run.'],
    questionsToInvestigate: [
      'Validate primary cost and pricing assumptions with current publisher rate cards.',
    ],
    disclaimerAcknowledged: true,
  };
}

function buildDeterministicValueForSchema(schema: JsonSchema, seed: string): unknown {
  if (schema.const !== undefined) {
    return schema.const;
  }
  if (schema.enum && schema.enum.length > 0) {
    return schema.enum[0];
  }
  switch (schema.type) {
    case 'null':
      return null;
    case 'boolean':
      return true;
    case 'integer':
      return schema.minimum !== undefined ? Math.ceil(schema.minimum) : 1;
    case 'number':
      return schema.minimum !== undefined ? schema.minimum : 1;
    case 'string': {
      const base = `deterministic-${seed.slice(0, 8)}`;
      const minLen = schema.minLength ?? 0;
      const padded = base.length < minLen ? base.padEnd(minLen, 'x') : base;
      return schema.maxLength !== undefined ? padded.slice(0, schema.maxLength) : padded;
    }
    case 'array': {
      const count = Math.max(1, schema.minItems ?? 0);
      if (schema.minItems === 0 || (schema.maxItems !== undefined && schema.maxItems === 0)) {
        return [];
      }
      const itemSchema = schema.items ?? { type: 'string' };
      return Array.from({ length: count }, (_, idx) =>
        buildDeterministicValueForSchema(itemSchema, `${seed}-${idx}`),
      );
    }
    case 'object': {
      const result: Record<string, unknown> = {};
      const props = schema.properties ?? {};
      const required = new Set(schema.required ?? []);
      for (const [key, propSchema] of Object.entries(props)) {
        if (required.has(key) || schema.additionalProperties !== false) {
          result[key] = buildDeterministicValueForSchema(propSchema, `${seed}-${key}`);
        }
      }
      return result;
    }
  }
}

/**
 * Deterministic Fake LlmPort adapter for unit and integration testing without network or API keys.
 */
export class FakeLlmAdapter implements LlmPort {
  readonly modelId: string;
  private readonly defaultBehavior: FakeLlmBehavior;
  private readonly sequence: readonly FakeLlmBehavior[];
  private readonly calls: FakeLlmRecordedCall[] = [];
  private callCounter = 0;

  constructor(options: FakeLlmAdapterOptions = {}) {
    this.modelId = options.modelId ?? FAKE_LLM_DEFAULT_MODEL_ID;
    this.defaultBehavior = options.behavior
      ? cloneBehavior(options.behavior)
      : { mode: 'deterministic' };
    this.sequence = options.sequence ? options.sequence.map((item) => cloneBehavior(item)) : [];
  }

  getRecordedCalls(): readonly FakeLlmRecordedCall[] {
    return Object.freeze([...this.calls]);
  }

  resetCalls(): void {
    this.calls.length = 0;
    this.callCounter = 0;
  }

  async generateStructured<T>(request: LlmStructuredRequest<T>): Promise<LlmStructuredResponse<T>> {
    validateLlmRequest(request);

    const callIndex = this.callCounter;
    this.callCounter += 1;

    const requestDigest = sha256Hex(
      `${request.promptId}@${request.promptVersion}\n${request.system}\n${request.user}`,
    );

    this.calls.push(
      Object.freeze({
        callIndex,
        promptId: request.promptId,
        promptVersion: request.promptVersion,
        requestDigest,
        maxOutputTokens: request.maxOutputTokens,
        timeoutMs: request.timeoutMs,
        ...(request.correlationId !== undefined ? { correlationId: request.correlationId } : {}),
      }),
    );

    const behavior = this.sequence[callIndex] ?? this.defaultBehavior;

    switch (behavior.mode) {
      case 'fail_unavailable':
        throw new AiProviderUnavailableError(
          behavior.message ?? 'Fake LLM provider simulated unavailability',
        );
      case 'fail_budget':
        throw new AiBudgetExceededError(
          behavior.message ?? 'Fake LLM provider simulated budget exceeded',
        );
      case 'fail_output_rejected':
        throw new AiOutputRejectedError(
          behavior.message ?? 'Fake LLM provider simulated output rejection',
        );
      case 'fixed_response': {
        const isolatedResponse = cloneJsonValue(behavior.response);
        const validated = parseAndValidateStructuredOutput(
          isolatedResponse,
          request.schema,
          request.parseOutput,
        );
        return this.buildSuccessResponse(request, validated);
      }
      case 'deterministic': {
        const rawCandidate =
          request.promptId === MEMO_DRAFT_PROMPT_ID
            ? buildDeterministicMemoDraft(request.user)
            : buildDeterministicValueForSchema(request.schema, requestDigest);
        const validated = parseAndValidateStructuredOutput(
          rawCandidate,
          request.schema,
          request.parseOutput,
        );
        return this.buildSuccessResponse(request, validated);
      }
    }
  }

  private buildSuccessResponse<T>(
    request: LlmStructuredRequest<T>,
    output: T,
  ): LlmStructuredResponse<T> {
    const inputTokens = estimateTokenCount(request.system + request.user);
    const outputTokens = estimateTokenCount(JSON.stringify(output));
    if (outputTokens > request.maxOutputTokens) {
      throw new AiBudgetExceededError(
        `Structured output (${outputTokens} tokens) exceeded maxOutputTokens (${request.maxOutputTokens})`,
        { outputTokens, maxOutputTokens: request.maxOutputTokens },
      );
    }

    const usage: LlmTokenUsage = Object.freeze({
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
    });

    return Object.freeze({
      output,
      usage,
      modelId: this.modelId,
      promptId: request.promptId,
      promptVersion: request.promptVersion,
    });
  }
}
