import { AiOutputRejectedError, AiRequestInvalidError } from '../errors/ai-error';
import type { JsonSchema } from './types';

const ALLOWED_SCHEMA_TYPES = new Set([
  'object',
  'array',
  'string',
  'number',
  'integer',
  'boolean',
  'null',
]);

const SUPPORTED_SCHEMA_KEYWORDS = new Set([
  'type',
  'description',
  'properties',
  'required',
  'additionalProperties',
  'items',
  'enum',
  'const',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidSchemaPrimitiveLiteral(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  return false;
}

function validateNonNegativeSafeIntKeyword(
  value: unknown,
  path: string,
  keyword: string,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new AiRequestInvalidError(
      `Invalid ${path}.${keyword}: expected a non-negative safe integer`,
    );
  }
  return value;
}

function validateFiniteNumberKeyword(
  value: unknown,
  path: string,
  keyword: string,
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AiRequestInvalidError(`Invalid ${path}.${keyword}: expected a finite number`);
  }
  return value;
}

/**
 * Recursively validates a JsonSchema definition against the supported strict subset.
 * Fails closed with AiRequestInvalidError on unsupported keywords or malformed constraints.
 */
export function validateJsonSchemaDefinition(schema: unknown, path = 'schema'): void {
  if (!isPlainRecord(schema)) {
    throw new AiRequestInvalidError(`Invalid ${path}: expected JSON schema object`);
  }

  for (const key of Object.keys(schema)) {
    if (!SUPPORTED_SCHEMA_KEYWORDS.has(key)) {
      throw new AiRequestInvalidError(
        `Invalid ${path}.${key}: unsupported JSON Schema keyword "${key}"`,
      );
    }
  }

  const candidate = schema as Partial<JsonSchema>;
  if (typeof candidate.type !== 'string' || !ALLOWED_SCHEMA_TYPES.has(candidate.type)) {
    throw new AiRequestInvalidError(`Invalid ${path}.type: unsupported or missing schema type`);
  }

  if (candidate.description !== undefined && typeof candidate.description !== 'string') {
    throw new AiRequestInvalidError(`Invalid ${path}.description: expected string`);
  }

  if (candidate.const !== undefined && !isValidSchemaPrimitiveLiteral(candidate.const)) {
    throw new AiRequestInvalidError(
      `Invalid ${path}.const: expected string, finite number, boolean, or null`,
    );
  }

  if (candidate.enum !== undefined) {
    if (!Array.isArray(candidate.enum) || candidate.enum.length === 0) {
      throw new AiRequestInvalidError(`Invalid ${path}.enum: expected a non-empty array`);
    }
    for (let i = 0; i < candidate.enum.length; i += 1) {
      if (!isValidSchemaPrimitiveLiteral(candidate.enum[i])) {
        throw new AiRequestInvalidError(
          `Invalid ${path}.enum[${i}]: expected string, finite number, boolean, or null`,
        );
      }
    }
  }

  if (candidate.properties !== undefined) {
    if (candidate.type !== 'object') {
      throw new AiRequestInvalidError(
        `Invalid ${path}.properties: only supported for "object" schemas`,
      );
    }
    if (!isPlainRecord(candidate.properties)) {
      throw new AiRequestInvalidError(`Invalid ${path}.properties: expected object`);
    }
    for (const [key, propSchema] of Object.entries(candidate.properties)) {
      validateJsonSchemaDefinition(propSchema, `${path}.properties.${key}`);
    }
  }

  if (candidate.required !== undefined) {
    if (candidate.type !== 'object') {
      throw new AiRequestInvalidError(
        `Invalid ${path}.required: only supported for "object" schemas`,
      );
    }
    if (!Array.isArray(candidate.required)) {
      throw new AiRequestInvalidError(`Invalid ${path}.required: expected array of strings`);
    }
    for (let i = 0; i < candidate.required.length; i += 1) {
      if (typeof candidate.required[i] !== 'string') {
        throw new AiRequestInvalidError(`Invalid ${path}.required[${i}]: expected string`);
      }
    }
  }

  if (candidate.additionalProperties !== undefined) {
    if (candidate.type !== 'object') {
      throw new AiRequestInvalidError(
        `Invalid ${path}.additionalProperties: only supported for "object" schemas`,
      );
    }
    if (typeof candidate.additionalProperties !== 'boolean') {
      throw new AiRequestInvalidError(`Invalid ${path}.additionalProperties: expected boolean`);
    }
  }

  if (candidate.items !== undefined) {
    if (candidate.type !== 'array') {
      throw new AiRequestInvalidError(`Invalid ${path}.items: only supported for "array" schemas`);
    }
    validateJsonSchemaDefinition(candidate.items, `${path}.items`);
  }

  if (candidate.minLength !== undefined || candidate.maxLength !== undefined) {
    if (candidate.type !== 'string') {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minLength/maxLength only supported for "string" schemas`,
      );
    }
    const minLength = validateNonNegativeSafeIntKeyword(candidate.minLength, path, 'minLength');
    const maxLength = validateNonNegativeSafeIntKeyword(candidate.maxLength, path, 'maxLength');
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minLength (${minLength}) cannot exceed maxLength (${maxLength})`,
      );
    }
  }

  if (candidate.minItems !== undefined || candidate.maxItems !== undefined) {
    if (candidate.type !== 'array') {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minItems/maxItems only supported for "array" schemas`,
      );
    }
    const minItems = validateNonNegativeSafeIntKeyword(candidate.minItems, path, 'minItems');
    const maxItems = validateNonNegativeSafeIntKeyword(candidate.maxItems, path, 'maxItems');
    if (minItems !== undefined && maxItems !== undefined && minItems > maxItems) {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minItems (${minItems}) cannot exceed maxItems (${maxItems})`,
      );
    }
  }

  if (candidate.minimum !== undefined || candidate.maximum !== undefined) {
    if (candidate.type !== 'number' && candidate.type !== 'integer') {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minimum/maximum only supported for "number" or "integer" schemas`,
      );
    }
    const minimum = validateFiniteNumberKeyword(candidate.minimum, path, 'minimum');
    const maximum = validateFiniteNumberKeyword(candidate.maximum, path, 'maximum');
    if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
      throw new AiRequestInvalidError(
        `Invalid ${path}: minimum (${minimum}) cannot exceed maximum (${maximum})`,
      );
    }
  }
}

function validatePrimitiveType(value: unknown, schema: JsonSchema, path: string): void {
  switch (schema.type) {
    case 'null':
      if (value !== null) {
        throw new AiOutputRejectedError(`Expected null at ${path}`, { path, expected: 'null' });
      }
      return;
    case 'boolean':
      if (typeof value !== 'boolean') {
        throw new AiOutputRejectedError(`Expected boolean at ${path}`, {
          path,
          expected: 'boolean',
        });
      }
      return;
    case 'string':
      if (typeof value !== 'string') {
        throw new AiOutputRejectedError(`Expected string at ${path}`, {
          path,
          expected: 'string',
        });
      }
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        throw new AiOutputRejectedError(
          `String at ${path} is shorter than minLength ${schema.minLength}`,
          { path, minLength: schema.minLength },
        );
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        throw new AiOutputRejectedError(`String at ${path} exceeds maxLength ${schema.maxLength}`, {
          path,
          maxLength: schema.maxLength,
        });
      }
      return;
    case 'number':
    case 'integer':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new AiOutputRejectedError(`Expected finite ${schema.type} at ${path}`, {
          path,
          expected: schema.type,
        });
      }
      if (schema.type === 'integer' && !Number.isInteger(value)) {
        throw new AiOutputRejectedError(`Expected integer at ${path}`, {
          path,
          expected: 'integer',
        });
      }
      if (schema.minimum !== undefined && value < schema.minimum) {
        throw new AiOutputRejectedError(`Number at ${path} is below minimum ${schema.minimum}`, {
          path,
          minimum: schema.minimum,
        });
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        throw new AiOutputRejectedError(`Number at ${path} exceeds maximum ${schema.maximum}`, {
          path,
          maximum: schema.maximum,
        });
      }
      return;
    case 'array':
    case 'object':
      return;
  }
}

/**
 * Validates an unknown value against a strict JsonSchema definition.
 * Fails closed with AiRequestInvalidError if the schema itself is invalid/unsupported,
 * and throws AiOutputRejectedError on any output structural or constraint violation.
 */
export function validateJsonSchemaValue(value: unknown, schema: JsonSchema, path = '$'): void {
  validateJsonSchemaDefinition(schema, 'schema');
  validateJsonSchemaValueNode(value, schema, path);
}

function validateJsonSchemaValueNode(value: unknown, schema: JsonSchema, path: string): void {
  if (schema.const !== undefined && value !== schema.const) {
    throw new AiOutputRejectedError(`Value at ${path} does not match const constraint`, {
      path,
      expectedConst: schema.const,
    });
  }

  if (
    schema.enum !== undefined &&
    !schema.enum.includes(value as string | number | boolean | null)
  ) {
    throw new AiOutputRejectedError(`Value at ${path} is not in allowed enum`, {
      path,
      allowed: schema.enum,
    });
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value)) {
      throw new AiOutputRejectedError(`Expected array at ${path}`, { path, expected: 'array' });
    }
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      throw new AiOutputRejectedError(
        `Array at ${path} has fewer than minItems ${schema.minItems}`,
        { path, minItems: schema.minItems },
      );
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      throw new AiOutputRejectedError(`Array at ${path} exceeds maxItems ${schema.maxItems}`, {
        path,
        maxItems: schema.maxItems,
      });
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i += 1) {
        validateJsonSchemaValueNode(value[i], schema.items, `${path}[${i}]`);
      }
    }
    return;
  }

  if (schema.type === 'object') {
    if (!isPlainRecord(value)) {
      throw new AiOutputRejectedError(`Expected object at ${path}`, { path, expected: 'object' });
    }

    if (schema.required) {
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key) || value[key] === undefined) {
          throw new AiOutputRejectedError(`Missing required property "${key}" at ${path}`, {
            path,
            property: key,
          });
        }
      }
    }

    const properties = schema.properties ?? {};
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(properties, key)) {
        const propSchema = properties[key];
        if (propSchema) {
          validateJsonSchemaValueNode(value[key], propSchema, `${path}.${key}`);
        }
      } else if (schema.additionalProperties === false) {
        throw new AiOutputRejectedError(`Unexpected property "${key}" at ${path}`, {
          path,
          property: key,
        });
      }
    }
    return;
  }

  validatePrimitiveType(value, schema, path);
}

/**
 * Parses raw LLM output (JSON string or unknown value) and validates it against the request schema
 * and optional caller-provided type parser.
 */
export function parseAndValidateStructuredOutput<T>(
  rawOutput: unknown,
  schema: JsonSchema,
  parseOutput?: (value: unknown) => T,
): T {
  let decoded: unknown = rawOutput;
  if (typeof rawOutput === 'string') {
    const trimmed = rawOutput.trim();
    if (trimmed.length === 0) {
      throw new AiOutputRejectedError('LLM returned an empty string instead of JSON');
    }
    try {
      decoded = JSON.parse(trimmed) as unknown;
    } catch {
      throw new AiOutputRejectedError('LLM returned malformed JSON output');
    }
  }

  validateJsonSchemaValue(decoded, schema, '$');

  if (parseOutput) {
    try {
      return parseOutput(decoded);
    } catch (error) {
      if (error instanceof AiOutputRejectedError) {
        throw error;
      }
      throw new AiOutputRejectedError(
        error instanceof Error ? error.message : 'Structured output parser rejected value',
      );
    }
  }

  return decoded as T;
}
