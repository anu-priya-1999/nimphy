import type { MemoDraftOutput } from '../prompts/memo-draft-v1';
import type { MemoValidationIssue } from './types';

export interface ProhibitedLanguageRule {
  readonly id: string;
  readonly description: string;
  readonly pattern: RegExp;
}

/**
 * Explicit, deterministic AIR-08 prohibited-language policy.
 *
 * Limitations:
 * - Operates via normalized English lexical/phrase rules and clause-local negation detection.
 * - Cannot guarantee detection of every implicit, metaphorical, or non-English promise.
 */
export const PROHIBITED_LANGUAGE_RULES: readonly ProhibitedLanguageRule[] = Object.freeze([
  {
    id: 'GUARANTEE_CLAIM',
    description: 'Direct guarantee language (guarantee, guarantees, guaranteed, guaranteeing)',
    pattern: /\b(?:guarantee|guarantees|guaranteed|guaranteeing)\b/gi,
  },
  {
    id: 'WILL_EARN_OR_PROFIT',
    description: 'Direct promise of earnings, profit, revenue, or break-even',
    pattern:
      /\b(?:will|shall|is\s+going\s+to|are\s+going\s+to)\s+(?:definitely\s+|certainly\s+|surely\s+|undoubtedly\s+)?(?:earn|make|generate|yield|deliver|achieve|reach|produce|bring\s+in|net|profit)\b/gi,
  },
  {
    id: 'CERTAIN_OUTCOME',
    description: 'Claims of certain, assured, inevitable, or risk-free commercial outcomes',
    pattern:
      /\b(?:certain|assured|inevitable|undeniable|risk[- ]free|foolproof|fail[- ]safe|surefire|sure[- ]fire)\s+(?:profit|profits|return|returns|earnings|income|revenue|sales|success|break[- ]even|outcome|outcomes)\b/gi,
  },
  {
    id: 'PROMISED_RETURN',
    description: 'Direct promise of financial return, sales, or commercial outcome',
    pattern:
      /\b(?:promise|promises|promised|promising)\s+(?:you\s+)?(?:a\s+|an\s+|the\s+)?(?:profit|profits|return|returns|earnings|income|revenue|sales|outcome|outcomes)\b/gi,
  },
  {
    id: 'ZERO_RISK',
    description: 'Claims of zero or no commercial/financial risk',
    pattern: /\b(?:zero|no)\s+(?:financial\s+|commercial\s+|downside\s+)?risk\b/gi,
  },
]);

const NEGATION_OR_CAVEAT_PREFIX_REGEX =
  /(?:^|[\s,(])(?:not|never|no|without(?:\s+any)?|cannot|can't|can\s+not|do\s+not|don't|does\s+not|doesn't|did\s+not|didn't|rather\s+than|instead\s+of|far\s+from|hardly|neither|nor|unlikely\s+to|non|un)(?:\s+(?:a|an|the|be|any|expected|projected))*\s*$/i;

const CLAUSE_BOUNDARY_REGEX = /[.;!?—:]/;

/**
 * Normalizes text for deterministic prohibited-language scanning:
 * NFKC normalization, zero-width/soft-hyphen stripping, quote normalization, and whitespace collapse.
 */
export function normalizeForPolicyScan(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function hasClauseLocalNegation(normalizedText: string, matchIndex: number): boolean {
  const prefixWindowStart = Math.max(0, matchIndex - 80);
  const rawPrefix = normalizedText.slice(prefixWindowStart, matchIndex);

  // Stop at the most recent clause boundary so a negation in an earlier sentence cannot excuse a later promise.
  let lastBoundary = -1;
  for (let i = rawPrefix.length - 1; i >= 0; i -= 1) {
    const ch = rawPrefix[i];
    if (ch && CLAUSE_BOUNDARY_REGEX.test(ch)) {
      lastBoundary = i;
      break;
    }
  }
  const clausePrefix = lastBoundary >= 0 ? rawPrefix.slice(lastBoundary + 1) : rawPrefix;

  return NEGATION_OR_CAVEAT_PREFIX_REGEX.test(clausePrefix);
}

function scanTextForProhibitedLanguage(
  rawText: string,
  path: string,
  issues: MemoValidationIssue[],
): void {
  const normalized = normalizeForPolicyScan(rawText);

  for (const rule of PROHIBITED_LANGUAGE_RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    let match: RegExpExecArray | null = regex.exec(normalized);
    while (match !== null) {
      const idx = match.index;
      // ZERO_RISK ("no risk") is itself a promise; negation-caveat exemption applies to guarantee/promise verbs.
      const isCaveat = rule.id !== 'ZERO_RISK' && hasClauseLocalNegation(normalized, idx);
      if (!isCaveat) {
        issues.push({
          code: 'PROHIBITED_LANGUAGE',
          path,
          message: `Prohibited guarantee/promise language (${rule.id}) detected at ${path}`,
        });
        break;
      }
      match = regex.exec(normalized);
    }
  }
}

/**
 * Scans all user-visible text fields of a MemoDraftOutput for AIR-08 prohibited language.
 */
export function validateProhibitedLanguage(draft: MemoDraftOutput): MemoValidationIssue[] {
  const issues: MemoValidationIssue[] = [];

  scanTextForProhibitedLanguage(draft.summary, '$.summary', issues);

  for (let sIdx = 0; sIdx < draft.sections.length; sIdx += 1) {
    const section = draft.sections[sIdx];
    if (!section) {
      continue;
    }
    scanTextForProhibitedLanguage(section.heading, `$.sections[${sIdx}].heading`, issues);
    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const paragraph = section.paragraphs[pIdx];
      if (paragraph) {
        scanTextForProhibitedLanguage(
          paragraph.text,
          `$.sections[${sIdx}].paragraphs[${pIdx}].text`,
          issues,
        );
      }
    }
  }

  for (let i = 0; i < draft.uncertainties.length; i += 1) {
    const note = draft.uncertainties[i];
    if (note !== undefined) {
      scanTextForProhibitedLanguage(note, `$.uncertainties[${i}]`, issues);
    }
  }

  for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
    const note = draft.missingEvidenceNotes[i];
    if (note !== undefined) {
      scanTextForProhibitedLanguage(note, `$.missingEvidenceNotes[${i}]`, issues);
    }
  }

  for (let i = 0; i < draft.questionsToInvestigate.length; i += 1) {
    const question = draft.questionsToInvestigate[i];
    if (question !== undefined) {
      scanTextForProhibitedLanguage(question, `$.questionsToInvestigate[${i}]`, issues);
    }
  }

  return issues;
}
