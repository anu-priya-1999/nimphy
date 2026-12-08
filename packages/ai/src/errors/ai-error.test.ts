import { DomainError } from '@nimphy/domain';
import { describe, expect, it } from 'vitest';
import {
  AI_ERROR_CODES,
  AiBudgetExceededError,
  AiContextInvalidError,
  AiError,
  AiNumberTokenError,
  AiOutputRejectedError,
  AiPromptInvalidError,
  AiProviderUnavailableError,
  AiRequestInvalidError,
} from './ai-error';

describe('AI Error Hierarchy', () => {
  it('inherits from AiError and DomainError with stable machine-readable codes', () => {
    const instances = [
      new AiProviderUnavailableError('timeout'),
      new AiOutputRejectedError('bad json'),
      new AiBudgetExceededError('cap reached'),
      new AiRequestInvalidError('missing prompt'),
      new AiContextInvalidError('bad currency'),
      new AiPromptInvalidError('unknown version'),
      new AiNumberTokenError('collision'),
    ];

    expect(instances.map((err) => err.code)).toEqual([...AI_ERROR_CODES]);
    for (const err of instances) {
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(DomainError);
      expect(err).toBeInstanceOf(AiError);
    }
  });

  it('redacts sensitive values and emails from error messages', () => {
    const err = new AiProviderUnavailableError(
      'Failed for user@example.com with Bearer sk-secretkey1234567890',
    );
    expect(err.message).not.toContain('user@example.com');
    expect(err.message).not.toContain('sk-secretkey1234567890');
    expect(err.message).toContain('[REDACTED]');
  });
});
