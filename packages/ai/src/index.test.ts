import { describe, expect, it } from 'vitest';
import * as RootAi from './index';

describe('@nimphy/ai Public Entrypoint', () => {
  it('exports module metadata and all core abstractions', () => {
    expect(RootAi.AI_MODULE_NAME).toBe('ai');
    expect(RootAi.AI_MODULE_VERSION).toBe('0.1.0');

    expect(RootAi.AiError).toBeDefined();
    expect(RootAi.AiProviderUnavailableError).toBeDefined();
    expect(RootAi.AiOutputRejectedError).toBeDefined();
    expect(RootAi.AiBudgetExceededError).toBeDefined();
    expect(RootAi.AiRequestInvalidError).toBeDefined();
    expect(RootAi.AiContextInvalidError).toBeDefined();
    expect(RootAi.AiPromptInvalidError).toBeDefined();
    expect(RootAi.AiNumberTokenError).toBeDefined();

    expect(RootAi.validateJsonSchemaValue).toBeDefined();
    expect(RootAi.parseAndValidateStructuredOutput).toBeDefined();
    expect(RootAi.validateLlmRequest).toBeDefined();

    expect(RootAi.NumberTokenRegistry).toBeDefined();
    expect(RootAi.formatNumberToken).toBeDefined();
    expect(RootAi.buildModelContext).toBeDefined();
    expect(RootAi.sanitizeUntrustedText).toBeDefined();

    expect(RootAi.PromptRegistry).toBeDefined();
    expect(RootAi.DEFAULT_PROMPT_REGISTRY).toBeDefined();
    expect(RootAi.MEMO_DRAFT_V1_TEMPLATE).toBeDefined();
    expect(RootAi.MEMO_DRAFT_V1_SCHEMA).toBeDefined();

    expect(RootAi.FakeLlmAdapter).toBeDefined();
    expect(RootAi.FAKE_LLM_DEFAULT_MODEL_ID).toBe('fake-deterministic-v1');

    expect(RootAi.MEMO_VALIDATION_ISSUE_CODES).toBeDefined();
    expect(RootAi.PROHIBITED_LANGUAGE_RULES).toBeDefined();
    expect(RootAi.TRIVIAL_NUMBER_WHITELIST_DESCRIPTION).toBeDefined();
    expect(RootAi.normalizeForPolicyScan).toBeDefined();
    expect(RootAi.validateMemoDraft).toBeDefined();
    expect(RootAi.validateMemoDraftResult).toBeDefined();
  });
});
