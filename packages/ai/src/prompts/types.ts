import type { BuiltModelContext } from '../context/types';
import type { JsonSchema, LlmStructuredRequest } from '../port/types';

export interface PromptRenderOptions {
  readonly maxOutputTokens?: number;
  readonly timeoutMs?: number;
  readonly temperature?: number;
  readonly correlationId?: string;
}

export interface RenderedPrompt<T> {
  readonly promptId: string;
  readonly promptVersion: string;
  readonly system: string;
  readonly user: string;
  readonly schema: JsonSchema;
  readonly toLlmRequest: (overrides?: PromptRenderOptions) => LlmStructuredRequest<T>;
}

export interface PromptTemplate<T> {
  readonly id: string;
  readonly version: string;
  readonly description: string;
  readonly outputSchema: JsonSchema;
  readonly render: (
    builtContext: BuiltModelContext,
    options?: PromptRenderOptions,
  ) => RenderedPrompt<T>;
}
