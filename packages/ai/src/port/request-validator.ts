import { isValidCorrelationId } from '@nimphy/domain';
import { AiRequestInvalidError } from '../errors/ai-error';
import { validateJsonSchemaDefinition } from './schema-validator';
import type { LlmStructuredRequest } from './types';

/**
 * Validates an LlmStructuredRequest at the LlmPort boundary.
 * Fails closed with AiRequestInvalidError before any provider call is attempted.
 */
export function validateLlmRequest<T>(request: LlmStructuredRequest<T>): void {
  if (typeof request !== 'object' || request === null) {
    throw new AiRequestInvalidError('LLM request must be a non-null object');
  }
  if (typeof request.promptId !== 'string' || request.promptId.trim().length === 0) {
    throw new AiRequestInvalidError('promptId must be a non-empty string');
  }
  if (typeof request.promptVersion !== 'string' || request.promptVersion.trim().length === 0) {
    throw new AiRequestInvalidError('promptVersion must be a non-empty string');
  }
  if (typeof request.system !== 'string' || request.system.trim().length === 0) {
    throw new AiRequestInvalidError('system prompt must be a non-empty string');
  }
  if (typeof request.user !== 'string' || request.user.trim().length === 0) {
    throw new AiRequestInvalidError('user prompt must be a non-empty string');
  }
  if (
    typeof request.maxOutputTokens !== 'number' ||
    !Number.isSafeInteger(request.maxOutputTokens) ||
    request.maxOutputTokens <= 0
  ) {
    throw new AiRequestInvalidError('maxOutputTokens must be a positive safe integer');
  }
  if (
    typeof request.timeoutMs !== 'number' ||
    !Number.isSafeInteger(request.timeoutMs) ||
    request.timeoutMs <= 0
  ) {
    throw new AiRequestInvalidError('timeoutMs must be a positive safe integer');
  }
  if (request.temperature !== undefined) {
    if (
      typeof request.temperature !== 'number' ||
      !Number.isFinite(request.temperature) ||
      request.temperature < 0 ||
      request.temperature > 2
    ) {
      throw new AiRequestInvalidError('temperature must be a finite number between 0 and 2');
    }
  }
  if (request.correlationId !== undefined && !isValidCorrelationId(request.correlationId)) {
    throw new AiRequestInvalidError('correlationId failed format validation');
  }
  validateJsonSchemaDefinition(request.schema);
}
