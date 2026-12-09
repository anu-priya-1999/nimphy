import { isBookFormat, isProvenance, isSupportedCurrency } from '@nimphy/domain';
import {
  AiContextInvalidError,
  AiOutputRejectedError,
  AiPromptInvalidError,
} from '../errors/ai-error';
import { parseAndValidateStructuredOutput } from '../port/schema-validator';
import type { JsonSchema } from '../port/types';
import {
  MEMO_DRAFT_PROMPT_ID,
  MEMO_DRAFT_V1_SCHEMA,
  MEMO_DRAFT_V1_VERSION,
  type MemoDraftOutput,
} from '../prompts/memo-draft-v1';
import { NumberTokenRegistry } from '../tokens/number-token-registry';
import { validateCoverageAndSources } from './coverage-and-sources';
import { validateMemoNumberGrounding } from './number-grounding';
import { validateProhibitedLanguage } from './prohibited-language';
import type {
  MemoValidationIssue,
  MemoValidationResult,
  MemoValidatorInput,
  ValidatedMemoDraft,
} from './types';

function deepCloneAndFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const cloned = value.map((item) => deepCloneAndFreeze(item));
    return Object.freeze(cloned) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    copy[key] = deepCloneAndFreeze(entry);
  }
  return Object.freeze(copy) as T;
}

function validateNonWhitespaceTextFields(draft: MemoDraftOutput): MemoValidationIssue[] {
  const issues: MemoValidationIssue[] = [];

  if (draft.summary.trim().length === 0) {
    issues.push({
      code: 'EMPTY_TEXT_FIELD',
      path: '$.summary',
      message: 'Summary must not be whitespace-only',
    });
  }

  for (let sIdx = 0; sIdx < draft.sections.length; sIdx += 1) {
    const section = draft.sections[sIdx];
    if (!section) {
      continue;
    }
    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const paragraph = section.paragraphs[pIdx];
      if (paragraph && paragraph.text.trim().length === 0) {
        issues.push({
          code: 'EMPTY_TEXT_FIELD',
          path: `$.sections[${sIdx}].paragraphs[${pIdx}].text`,
          message: 'Paragraph text must not be whitespace-only',
        });
      }
    }
  }

  for (let i = 0; i < draft.uncertainties.length; i += 1) {
    const item = draft.uncertainties[i];
    if (item !== undefined && item.trim().length === 0) {
      issues.push({
        code: 'EMPTY_TEXT_FIELD',
        path: `$.uncertainties[${i}]`,
        message: 'Uncertainty note must not be whitespace-only',
      });
    }
  }

  for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
    const item = draft.missingEvidenceNotes[i];
    if (item !== undefined && item.trim().length === 0) {
      issues.push({
        code: 'EMPTY_TEXT_FIELD',
        path: `$.missingEvidenceNotes[${i}]`,
        message: 'Missing-evidence note must not be whitespace-only',
      });
    }
  }

  for (let i = 0; i < draft.questionsToInvestigate.length; i += 1) {
    const item = draft.questionsToInvestigate[i];
    if (item !== undefined && item.trim().length === 0) {
      issues.push({
        code: 'EMPTY_TEXT_FIELD',
        path: `$.questionsToInvestigate[${i}]`,
        message: 'Question to investigate must not be whitespace-only',
      });
    }
  }

  return issues;
}

const CANONICAL_MEMO_SCHEMAS: Readonly<Record<string, JsonSchema>> = Object.freeze({
  [`${MEMO_DRAFT_PROMPT_ID}@${MEMO_DRAFT_V1_VERSION}`]: MEMO_DRAFT_V1_SCHEMA,
});

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function assertValidContextRuleRef(ruleRef: unknown): void {
  if (!isPlainObject(ruleRef)) {
    throw new AiContextInvalidError('Invalid context.ruleRef passed to memo validator');
  }
  if (
    !isNonEmptyString(ruleRef['packKey']) ||
    !isNonEmptyString(ruleRef['version']) ||
    !isNonEmptyString(ruleRef['marketplace'])
  ) {
    throw new AiContextInvalidError(
      'Invalid context.ruleRef metadata passed to memo validator (packKey, version, marketplace required)',
    );
  }
  if (!isBookFormat(ruleRef['format'])) {
    throw new AiContextInvalidError('Unsupported context.ruleRef.format passed to memo validator');
  }
  if (!isSupportedCurrency(ruleRef['currency'])) {
    throw new AiContextInvalidError(
      'Unsupported context.ruleRef.currency passed to memo validator',
    );
  }
}

function assertValidatorPreconditions(input: MemoValidatorInput): {
  readonly promptId: string;
  readonly promptVersion: string;
  readonly schema: JsonSchema;
} {
  if (!isPlainObject(input)) {
    throw new AiContextInvalidError('Validator input must be a non-null object');
  }

  const promptId = input.promptId ?? MEMO_DRAFT_PROMPT_ID;
  const promptVersion = input.promptVersion ?? MEMO_DRAFT_V1_VERSION;
  const contractKey = `${promptId}@${promptVersion}`;
  const schema = Object.hasOwn(CANONICAL_MEMO_SCHEMAS, contractKey)
    ? CANONICAL_MEMO_SCHEMAS[contractKey]
    : undefined;

  if (!schema) {
    throw new AiPromptInvalidError(
      `Unsupported memo prompt contract "${contractKey}" for validator`,
      { promptId, promptVersion },
    );
  }

  const context = input.context as unknown;
  if (!isPlainObject(context)) {
    throw new AiContextInvalidError('Invalid SanitizedModelContext passed to memo validator');
  }

  assertValidContextRuleRef(context['ruleRef']);

  if (typeof context['hasUncertainty'] !== 'boolean') {
    throw new AiContextInvalidError('Invalid context.hasUncertainty passed to memo validator');
  }

  if (
    !Array.isArray(context['provenance']) ||
    !context['provenance'].every(
      (entry) =>
        isPlainObject(entry) &&
        typeof entry['field'] === 'string' &&
        isProvenance(entry['provenance']),
    )
  ) {
    throw new AiContextInvalidError('Invalid context.provenance passed to memo validator');
  }

  if (
    !Array.isArray(context['missingEvidence']) ||
    !context['missingEvidence'].every((item) => isNonEmptyString(item))
  ) {
    throw new AiContextInvalidError('Invalid context.missingEvidence passed to memo validator');
  }

  if (
    !Array.isArray(context['evidenceSummaries']) ||
    !context['evidenceSummaries'].every(
      (item) =>
        isPlainObject(item) &&
        typeof item['kind'] === 'string' &&
        typeof item['fieldPath'] === 'string' &&
        isProvenance(item['provenance']) &&
        typeof item['summary'] === 'string',
    )
  ) {
    throw new AiContextInvalidError('Invalid context.evidenceSummaries passed to memo validator');
  }

  if (!(input.tokenRegistry instanceof NumberTokenRegistry)) {
    throw new AiContextInvalidError('Invalid NumberTokenRegistry passed to memo validator');
  }

  return { promptId, promptVersion, schema };
}

/**
 * Pure, deterministic, fail-closed validator for AI-generated Business Case Memo drafts.
 * Enforces schema validity, number & token grounding, AIR-08 prohibited-language rules,
 * uncertainty & missing-evidence coverage, disclaimer acknowledgement, and external-source grounding.
 *
 * Throws AiOutputRejectedError with structured `details.issues` on any output violation.
 */
export function validateMemoDraft(input: MemoValidatorInput): ValidatedMemoDraft {
  const { promptId, promptVersion, schema } = assertValidatorPreconditions(input);

  let parsedDraft: MemoDraftOutput;
  try {
    parsedDraft = parseAndValidateStructuredOutput<MemoDraftOutput>(input.rawOutput, schema);
  } catch (error) {
    if (error instanceof AiOutputRejectedError) {
      const path =
        error.details && typeof error.details['path'] === 'string' ? error.details['path'] : '$';
      const issue: MemoValidationIssue = Object.freeze({
        code: 'MEMO_SCHEMA_INVALID',
        path,
        message: error.message,
      });
      throw new AiOutputRejectedError(error.message, {
        promptId,
        promptVersion,
        issueCount: 1,
        issues: Object.freeze([issue]),
      });
    }
    throw error;
  }

  const issues: MemoValidationIssue[] = [
    ...validateNonWhitespaceTextFields(parsedDraft),
    ...validateMemoNumberGrounding(parsedDraft, input.tokenRegistry, input.context.missingEvidence),
    ...validateProhibitedLanguage(parsedDraft),
    ...validateCoverageAndSources(parsedDraft, input.context),
  ];

  if (issues.length > 0) {
    const frozenIssues = Object.freeze(issues.map((issue) => Object.freeze({ ...issue })));
    const first = frozenIssues[0];
    throw new AiOutputRejectedError(
      `Memo output rejected (${frozenIssues.length} validation issue(s)): ${first?.message ?? 'validation failed'}`,
      {
        promptId,
        promptVersion,
        issueCount: frozenIssues.length,
        issues: frozenIssues,
      },
    );
  }

  return Object.freeze({
    promptId,
    promptVersion,
    draft: deepCloneAndFreeze(parsedDraft),
  });
}

/**
 * Non-throwing wrapper around `validateMemoDraft` returning a discriminated union result.
 */
export function validateMemoDraftResult(input: MemoValidatorInput): MemoValidationResult {
  try {
    const value = validateMemoDraft(input);
    return Object.freeze({ ok: true, value });
  } catch (error) {
    if (error instanceof AiOutputRejectedError) {
      const rawIssues = error.details?.['issues'];
      const issues = Array.isArray(rawIssues)
        ? (rawIssues as readonly MemoValidationIssue[])
        : Object.freeze([
            Object.freeze({
              code: 'MEMO_SCHEMA_INVALID' as const,
              path: '$',
              message: error.message,
            }),
          ]);
      return Object.freeze({
        ok: false,
        issues,
        error,
      });
    }
    throw error;
  }
}
