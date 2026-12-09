import type { MemoDraftOutput } from '../prompts/memo-draft-v1';
import {
  NUMBER_TOKEN_EXACT_REGEX,
  NUMBER_TOKEN_GLOBAL_REGEX,
  type NumberTokenRegistry,
} from '../tokens/number-token-registry';
import type { MemoValidationIssue } from './types';

/**
 * Explicit, narrow editorial whitelist for non-quantitative structural references
 * permitted by doc 09 §7 (e.g. "3 scenarios" / "three scenarios").
 *
 * Monetary, date, percentage, decimal, signed, and unit/sales-volume expressions
 * are never permitted by this whitelist.
 */
export const TRIVIAL_NUMBER_WHITELIST_DESCRIPTION =
  'Only the standalone editorial count "3 scenarios" (without currency, sign, decimal, percentage, or date separators) is whitelisted.';

const WHITELISTED_EDITORIAL_PHRASE_REGEX = /\b3\s+scenarios\b/gi;

// Matches any `{{...}}` or unclosed `{{` / `}}` brace sequence so malformed tokens fail closed.
const ANY_BRACE_TOKEN_REGEX = /\{\{[^}]*\}\}|\{\{|\}\}/g;

// Matches numeric expressions: currency-prefixed/suffixed values, signed numbers,
// grouped thousands, decimals, percentages, dates, ranges, and standalone digit sequences.
const NUMERIC_EXPRESSION_REGEX =
  /(?:[$€£¥₹]\s*)?[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*%|\s*(?:USD|EUR|GBP|CAD|AUD|JPY|CHF)\b)?(?:\s*[-–/]\s*(?:[$€£¥₹]\s*)?[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:\s*%)?)*|\.\d+/gi;

const UNICODE_DIGIT_REGEX = /\p{Nd}/u;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Masks exact missingEvidence field identifiers inside missingEvidenceNotes
 * (e.g. `fixedCosts[0]`) so field indices are not misclassified as ungrounded numbers.
 */
function maskMissingEvidenceIdentifiers(text: string, missingEvidence: readonly string[]): string {
  let masked = text;
  // Sort longest-first so composite identifiers are masked before shorter prefixes.
  const sorted = [...missingEvidence].sort((a, b) => b.length - a.length);
  for (const fieldId of sorted) {
    if (fieldId.length === 0) {
      continue;
    }
    const escaped = escapeRegExp(fieldId);
    const pattern = new RegExp(
      `(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_\\[]|\\.[A-Za-z0-9_])`,
      'g',
    );
    masked = masked.replace(pattern, ' __MISSING_FIELD__ ');
  }
  return masked;
}

/**
 * Masks whitelisted editorial phrases only when they do not carry monetary,
 * sign, decimal, percentage, or date/range punctuation.
 */
function maskWhitelistedEditorialNumbers(text: string): string {
  return text.replace(WHITELISTED_EDITORIAL_PHRASE_REGEX, (match, offset: number, full: string) => {
    const before = offset > 0 ? full.slice(Math.max(0, offset - 3), offset) : '';
    const after = full.slice(offset + match.length, offset + match.length + 4);
    const afterTrimmed = after.trimStart();
    if (
      /[$€£¥₹+\-.,/]$/.test(before.trimEnd()) ||
      /^[$€£¥₹%+\-/\d]/.test(afterTrimmed) ||
      /^[.,]\d/.test(after)
    ) {
      return match;
    }
    return ' __WHITELISTED_EDITORIAL__ ';
  });
}

function inspectTokensAndLiterals(
  rawText: string,
  path: string,
  tokenRegistry: NumberTokenRegistry,
  issues: MemoValidationIssue[],
  options: { readonly missingEvidenceToMask?: readonly string[] } = {},
): readonly string[] {
  const normalized = rawText.normalize('NFKC');
  const foundTokens: string[] = [];

  // 1. Inspect every `{{...}}` or dangling `{{` / `}}` sequence.
  let masked = normalized.replace(ANY_BRACE_TOKEN_REGEX, (candidate) => {
    const exactMatch = NUMBER_TOKEN_EXACT_REGEX.exec(candidate);
    if (!exactMatch || !exactMatch[1]) {
      issues.push({
        code: 'MALFORMED_NUMBER_TOKEN',
        path,
        message: `Malformed number token syntax at ${path}`,
      });
      return ' __MALFORMED_TOKEN__ ';
    }

    const key = exactMatch[1];
    if (!tokenRegistry.has(key)) {
      issues.push({
        code: 'UNGROUNDED_NUMBER_TOKEN',
        path,
        message: `Unknown number token "{{N:${key}}}" at ${path}`,
      });
      return ' __UNKNOWN_TOKEN__ ';
    }

    foundTokens.push(`{{N:${key}}}`);
    return ' __VALID_TOKEN__ ';
  });

  // 2. Mask exact missing-evidence identifiers when inspecting missingEvidenceNotes.
  if (options.missingEvidenceToMask && options.missingEvidenceToMask.length > 0) {
    masked = maskMissingEvidenceIdentifiers(masked, options.missingEvidenceToMask);
  }

  // 3. Mask narrowly whitelisted editorial numbers (e.g., "3 scenarios").
  masked = maskWhitelistedEditorialNumbers(masked);

  // 4. Reject any remaining numeric expression or Unicode decimal digit.
  const numericMatches = masked.match(NUMERIC_EXPRESSION_REGEX);
  if (numericMatches && numericMatches.length > 0) {
    issues.push({
      code: 'UNGROUNDED_NUMERIC_LITERAL',
      path,
      message: `Ungrounded numeric literal detected in text at ${path}`,
    });
  } else if (UNICODE_DIGIT_REGEX.test(masked)) {
    issues.push({
      code: 'UNGROUNDED_NUMERIC_LITERAL',
      path,
      message: `Ungrounded numeric digit detected in text at ${path}`,
    });
  }

  return foundTokens;
}

/**
 * Validates all numeric tokens, numberRefs, and numeric literals across every user-visible
 * field in a MemoDraftOutput against the authoritative NumberTokenRegistry.
 */
export function validateMemoNumberGrounding(
  draft: MemoDraftOutput,
  tokenRegistry: NumberTokenRegistry,
  missingEvidence: readonly string[],
): MemoValidationIssue[] {
  const issues: MemoValidationIssue[] = [];

  // Summary
  inspectTokensAndLiterals(draft.summary, '$.summary', tokenRegistry, issues);

  // Sections: headings + paragraphs + numberRefs consistency
  for (let sIdx = 0; sIdx < draft.sections.length; sIdx += 1) {
    const section = draft.sections[sIdx];
    if (!section) {
      continue;
    }
    inspectTokensAndLiterals(section.heading, `$.sections[${sIdx}].heading`, tokenRegistry, issues);

    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const paragraph = section.paragraphs[pIdx];
      if (!paragraph) {
        continue;
      }
      const pPath = `$.sections[${sIdx}].paragraphs[${pIdx}]`;
      const inlineTokens = inspectTokensAndLiterals(
        paragraph.text,
        `${pPath}.text`,
        tokenRegistry,
        issues,
      );

      const inlineSet = new Set(inlineTokens);
      const refSet = new Set<string>();

      for (let rIdx = 0; rIdx < paragraph.numberRefs.length; rIdx += 1) {
        const ref = paragraph.numberRefs[rIdx];
        if (ref === undefined) {
          continue;
        }
        const refPath = `${pPath}.numberRefs[${rIdx}]`;
        const match = NUMBER_TOKEN_EXACT_REGEX.exec(ref);
        if (!match || !match[1]) {
          issues.push({
            code: 'MALFORMED_NUMBER_TOKEN',
            path: refPath,
            message: `Malformed numberRef token at ${refPath}`,
          });
          continue;
        }
        const key = match[1];
        if (!tokenRegistry.has(key)) {
          issues.push({
            code: 'UNKNOWN_NUMBER_REF',
            path: refPath,
            message: `Unknown numberRef "{{N:${key}}}" at ${refPath}`,
          });
          continue;
        }
        const canonicalToken = `{{N:${key}}}`;
        refSet.add(canonicalToken);

        if (!inlineSet.has(canonicalToken)) {
          issues.push({
            code: 'UNUSED_NUMBER_REF',
            path: refPath,
            message: `Declared numberRef "${canonicalToken}" is not cited in paragraph text`,
          });
        }
      }

      for (const inlineToken of inlineSet) {
        if (!refSet.has(inlineToken)) {
          issues.push({
            code: 'UNREFERENCED_INLINE_TOKEN',
            path: `${pPath}.numberRefs`,
            message: `Inline token "${inlineToken}" is missing from paragraph numberRefs`,
          });
        }
      }
    }
  }

  // Uncertainties
  for (let i = 0; i < draft.uncertainties.length; i += 1) {
    const note = draft.uncertainties[i];
    if (note !== undefined) {
      inspectTokensAndLiterals(note, `$.uncertainties[${i}]`, tokenRegistry, issues);
    }
  }

  // Missing-evidence notes (allow exact missingEvidence field identifiers)
  for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
    const note = draft.missingEvidenceNotes[i];
    if (note !== undefined) {
      inspectTokensAndLiterals(note, `$.missingEvidenceNotes[${i}]`, tokenRegistry, issues, {
        missingEvidenceToMask: missingEvidence,
      });
    }
  }

  // Questions to investigate
  for (let i = 0; i < draft.questionsToInvestigate.length; i += 1) {
    const question = draft.questionsToInvestigate[i];
    if (question !== undefined) {
      inspectTokensAndLiterals(question, `$.questionsToInvestigate[${i}]`, tokenRegistry, issues);
    }
  }

  void NUMBER_TOKEN_GLOBAL_REGEX;
  return issues;
}
