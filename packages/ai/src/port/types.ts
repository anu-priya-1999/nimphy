/**
 * Strict, vendor-independent JSON Schema subset for structured LLM outputs.
 * Conforms to doc 09 §4 and §7.
 * Only the explicitly declared keywords on `JsonSchema` are supported;
 * unsupported keywords are rejected fail-closed at the port boundary.
 */
export type JsonSchemaType =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null';

export interface JsonSchema {
  readonly type: JsonSchemaType;
  readonly description?: string;
  readonly properties?: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean;
  readonly items?: JsonSchema;
  readonly enum?: readonly (string | number | boolean | null)[];
  readonly const?: string | number | boolean | null;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
}

/**
 * Token accounting returned by an LlmPort implementation.
 */
export interface LlmTokenUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly totalTokens: number;
}

/**
 * Vendor-independent structured generation request.
 */
export interface LlmStructuredRequest<T> {
  readonly promptId: string;
  readonly promptVersion: string;
  readonly system: string;
  readonly user: string;
  readonly schema: JsonSchema;
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
  readonly temperature?: number;
  readonly correlationId?: string;
  readonly parseOutput?: (value: unknown) => T;
}

/**
 * Vendor-independent structured generation response.
 */
export interface LlmStructuredResponse<T> {
  readonly output: T;
  readonly usage: LlmTokenUsage;
  readonly modelId: string;
  readonly promptId: string;
  readonly promptVersion: string;
}

/**
 * Vendor-independent LLM port (ADR-007, doc 09 §4).
 * Real provider adapters and deterministic fake adapters implement this interface.
 */
export interface LlmPort {
  generateStructured<T>(request: LlmStructuredRequest<T>): Promise<LlmStructuredResponse<T>>;
}
