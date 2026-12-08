import { describe, expect, it } from 'vitest';
import { AiOutputRejectedError, AiRequestInvalidError } from '../errors/ai-error';
import { validateLlmRequest } from './request-validator';
import { parseAndValidateStructuredOutput, validateJsonSchemaValue } from './schema-validator';
import type { JsonSchema, LlmStructuredRequest } from './types';

function makeValidRequest(schema: JsonSchema): LlmStructuredRequest<unknown> {
  return {
    promptId: 'test_prompt',
    promptVersion: '1.0.0',
    system: 'System prompt',
    user: 'User prompt',
    schema,
    maxOutputTokens: 100,
    timeoutMs: 1000,
  };
}

describe('JSON Schema Definition & Value Validation (Fail-Closed)', () => {
  it('accepts all supported schema keywords and validates conforming values', () => {
    const schema: JsonSchema = {
      type: 'object',
      description: 'Comprehensive test schema',
      additionalProperties: false,
      required: ['str', 'num', 'int', 'bool', 'nil', 'arr', 'enumVal', 'constVal'],
      properties: {
        str: { type: 'string', minLength: 2, maxLength: 5 },
        num: { type: 'number', minimum: -1.5, maximum: 10.5 },
        int: { type: 'integer', minimum: 0, maximum: 10 },
        bool: { type: 'boolean' },
        nil: { type: 'null' },
        arr: {
          type: 'array',
          minItems: 1,
          maxItems: 2,
          items: { type: 'string', minLength: 1 },
        },
        enumVal: { type: 'string', enum: ['a', 'b'] },
        constVal: { type: 'boolean', const: true },
      },
    };

    expect(() => validateLlmRequest(makeValidRequest(schema))).not.toThrow();

    const validPayload = {
      str: 'abc',
      num: 0.5,
      int: 5,
      bool: false,
      nil: null,
      arr: ['x'],
      enumVal: 'a',
      constVal: true,
    };
    expect(parseAndValidateStructuredOutput(validPayload, schema)).toEqual(validPayload);
  });

  it('rejects unsupported JSON Schema keywords at root and nested levels with AiRequestInvalidError', () => {
    const unsupportedSchemas = [
      { type: 'object', allOf: [{ type: 'object' }] },
      { type: 'string', pattern: '^[a-z]+$' },
      { type: 'string', format: 'email' },
      { type: 'number', exclusiveMinimum: 0 },
      { type: 'array', uniqueItems: true },
      { type: 'object', $ref: '#/definitions/Foo' },
      { type: 'object', unknownKeyword: true },
      {
        type: 'object',
        properties: {
          nested: { type: 'string', minProperties: 1 },
        },
      },
      {
        type: 'array',
        items: { type: 'number', multipleOf: 2 },
      },
    ];

    for (const badSchema of unsupportedSchemas) {
      expect(() =>
        validateLlmRequest(makeValidRequest(badSchema as unknown as JsonSchema)),
      ).toThrow(AiRequestInvalidError);
      expect(() => validateJsonSchemaValue({}, badSchema as unknown as JsonSchema)).toThrow(
        AiRequestInvalidError,
      );
    }
  });

  it('rejects non-boolean additionalProperties instead of treating object-valued schemas as unrestricted', () => {
    const objectAdditionalProps = {
      type: 'object',
      properties: { a: { type: 'string' } },
      additionalProperties: { type: 'string' },
    } as unknown as JsonSchema;

    expect(() => validateLlmRequest(makeValidRequest(objectAdditionalProps))).toThrow(
      AiRequestInvalidError,
    );
    expect(() => validateJsonSchemaValue({ a: 'ok', extra: 123 }, objectAdditionalProps)).toThrow(
      AiRequestInvalidError,
    );

    const stringAdditionalProps = {
      type: 'object',
      additionalProperties: 'false',
    } as unknown as JsonSchema;
    expect(() => validateLlmRequest(makeValidRequest(stringAdditionalProps))).toThrow(
      AiRequestInvalidError,
    );
  });

  it('rejects malformed required, enum, const, description, properties, and items', () => {
    const malformedSchemas: unknown[] = [
      null,
      [],
      'string',
      { type: 'invalid_type' },
      { type: 'string', description: 123 },
      { type: 'object', required: 'a' },
      { type: 'object', required: ['a', 123] },
      { type: 'string', required: ['a'] },
      { type: 'object', properties: null },
      { type: 'object', properties: [] },
      { type: 'string', properties: {} },
      { type: 'array', items: 'string' },
      { type: 'object', items: { type: 'string' } },
      { type: 'string', enum: [] },
      { type: 'string', enum: 'a' },
      { type: 'string', enum: [{ nested: true }] },
      { type: 'number', enum: [Number.NaN] },
      { type: 'number', enum: [Number.POSITIVE_INFINITY] },
      { type: 'string', const: { nested: true } },
      { type: 'number', const: Number.NaN },
      { type: 'number', const: Number.NEGATIVE_INFINITY },
    ];

    for (const badSchema of malformedSchemas) {
      expect(() => validateLlmRequest(makeValidRequest(badSchema as JsonSchema))).toThrow(
        AiRequestInvalidError,
      );
    }
  });

  it('rejects malformed or non-finite string, array, and numeric constraints', () => {
    const badConstraints: unknown[] = [
      { type: 'string', minLength: -1 },
      { type: 'string', minLength: 1.5 },
      { type: 'string', maxLength: Number.NaN },
      { type: 'string', maxLength: Number.POSITIVE_INFINITY },
      { type: 'string', minLength: '5' },
      { type: 'string', minLength: 5, maxLength: 3 },
      { type: 'number', minLength: 1 },
      { type: 'array', minItems: -1 },
      { type: 'array', maxItems: 2.5 },
      { type: 'array', minItems: Number.POSITIVE_INFINITY },
      { type: 'array', minItems: 3, maxItems: 1 },
      { type: 'object', minItems: 1 },
      { type: 'number', minimum: Number.NaN },
      { type: 'number', maximum: Number.POSITIVE_INFINITY },
      { type: 'integer', minimum: '0' },
      { type: 'number', minimum: 10, maximum: 5 },
      { type: 'string', minimum: 0 },
    ];

    for (const badSchema of badConstraints) {
      expect(() => validateLlmRequest(makeValidRequest(badSchema as JsonSchema))).toThrow(
        AiRequestInvalidError,
      );
    }
  });

  it('rejects invalid generated output with AiOutputRejectedError for valid schemas', () => {
    const schema: JsonSchema = {
      type: 'object',
      additionalProperties: false,
      required: ['count', 'label'],
      properties: {
        count: { type: 'integer', minimum: 1, maximum: 10 },
        label: { type: 'string', minLength: 2, maxLength: 5 },
      },
    };

    expect(() => parseAndValidateStructuredOutput({ count: 0, label: 'ok' }, schema)).toThrow(
      AiOutputRejectedError,
    );
    expect(() => parseAndValidateStructuredOutput({ count: 1.5, label: 'ok' }, schema)).toThrow(
      AiOutputRejectedError,
    );
    expect(() => parseAndValidateStructuredOutput({ count: 2, label: 'x' }, schema)).toThrow(
      AiOutputRejectedError,
    );
    expect(() =>
      parseAndValidateStructuredOutput({ count: 2, label: 'ok', extra: true }, schema),
    ).toThrow(AiOutputRejectedError);
  });
});
