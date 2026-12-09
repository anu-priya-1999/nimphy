import { isUncertain } from '@nimphy/domain';
import type { SanitizedModelContext } from '../context/types';
import type { MemoDraftOutput } from '../prompts/memo-draft-v1';
import { normalizeForPolicyScan } from './prohibited-language';
import type { MemoValidationIssue } from './types';

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;

const EXTERNAL_REPORT_PHRASE_REGEX =
  /\b(?:market|industry|benchmark|publishing|official)\s+(?:report|study|survey|forecast|data|analysis)\b/gi;

const EXTERNAL_RESEARCH_BRAND_REGEX =
  /\b(?:nielsen(?:\s+bookscan)?|bookscan|bowker|statista|ibisworld|gartner|mckinsey|publishers\s+weekly)\b/gi;

const ATTRIBUTION_PHRASE_REGEX =
  /\b(?:[Aa]ccording\s+to|[Rr]eported\s+by|[Pp]ublished\s+by|[Cc]ited\s+(?:by|from)|[Ss]ourced\s+from|[Ss]ource\s*:)\s+(?:(?:the|a|an)\s+)?([A-Z][A-Za-z0-9_&'.,-]*(?:\s+[A-Z0-9][A-Za-z0-9_&'.,-]*){0,5})/g;

const NO_MISSING_EVIDENCE_STATEMENT_REGEX =
  /\b(?:no|none)\s+(?:missing\s+evidence|evidence\s+gaps?)\b/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsFieldIdentifier(text: string, fieldId: string): boolean {
  if (fieldId.length === 0) {
    return false;
  }
  const escaped = escapeRegExp(fieldId);
  const pattern = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_\\[]|\\.[A-Za-z0-9_])`);
  return pattern.test(text);
}

/**
 * Deterministic URL canonicalization for exact external-source identity comparison.
 *
 * Security & fragment policy:
 * - Only `http:` and `https:` URLs are accepted; malformed URLs fail closed (`null`).
 * - Rejects any URL carrying username/password credentials or `@` in the authority.
 * - Preserves query strings and fragments (`#...`) in the canonical form so an
 *   untrusted fragment or query variation never aliases a trusted URL.
 * - Normalizes scheme, host (including default ports via WHATWG URL), and trailing slashes.
 */
function normalizeUrl(rawUrl: string): string | null {
  const stripped = rawUrl.replace(/[.,;:!?)]+$/, '');
  const withScheme = stripped.toLowerCase().startsWith('www.') ? `https://${stripped}` : stripped;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.hostname.length === 0) {
      return null;
    }
    const authority = withScheme.slice(parsed.protocol.length + 2).split(/[/?#]/)[0] ?? '';
    if (parsed.username !== '' || parsed.password !== '' || authority.includes('@')) {
      return null;
    }
    const normalizedPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    const hash = parsed.hash !== '' ? parsed.hash : withScheme.includes('#') ? '#' : '';
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${normalizedPath}${parsed.search}${hash}`;
  } catch {
    return null;
  }
}

function extractNormalizedUrls(normalizedText: string): readonly (string | null)[] {
  const matches = normalizedText.match(URL_REGEX);
  if (!matches) {
    return [];
  }
  return matches.map((m) => normalizeUrl(m));
}

function collectTrustedEvidenceUrls(context: SanitizedModelContext): Set<string> {
  const trusted = new Set<string>();
  for (const item of context.evidenceSummaries) {
    // Only official_fact evidence items may authorize external URLs.
    if (item.provenance === 'official_fact') {
      const normalizedSummary = normalizeForPolicyScan(item.summary);
      for (const url of extractNormalizedUrls(normalizedSummary)) {
        if (url !== null) {
          trusted.add(url);
        }
      }
    }
  }
  return trusted;
}

function normalizeSourceIdentifier(raw: string): string {
  return normalizeForPolicyScan(raw)
    .replace(/[.,;:!?]+$/, '')
    .toLowerCase()
    .trim();
}

function collectTrustedSourceIdentifiers(context: SanitizedModelContext): ReadonlySet<string> {
  const sources = new Set<string>();
  const normalizedPackKey = normalizeSourceIdentifier(context.ruleRef.packKey);
  if (normalizedPackKey.length > 0) {
    sources.add(normalizedPackKey);
  }
  return sources;
}

function isSourceGrounded(candidate: string, trustedSources: ReadonlySet<string>): boolean {
  const normalized = normalizeSourceIdentifier(candidate);
  if (normalized.length === 0) {
    return false;
  }
  return trustedSources.has(normalized);
}

function scanExternalSourcesInText(
  rawText: string,
  path: string,
  trustedUrls: ReadonlySet<string>,
  trustedSources: ReadonlySet<string>,
  issues: MemoValidationIssue[],
): void {
  const text = normalizeForPolicyScan(rawText);

  // 1. Check URLs
  for (const url of extractNormalizedUrls(text)) {
    if (url === null || !trustedUrls.has(url)) {
      issues.push({
        code: 'UNSUPPORTED_EXTERNAL_URL',
        path,
        message: `Unsupported external URL referenced at ${path}`,
      });
      break;
    }
  }

  // 2. Check named external report phrases and research brands
  let hasUnsupportedSource = false;

  const reportMatches = text.match(EXTERNAL_REPORT_PHRASE_REGEX);
  if (reportMatches) {
    for (const phrase of reportMatches) {
      if (!isSourceGrounded(phrase, trustedSources)) {
        hasUnsupportedSource = true;
        break;
      }
    }
  }

  if (!hasUnsupportedSource) {
    const brandMatches = text.match(EXTERNAL_RESEARCH_BRAND_REGEX);
    if (brandMatches) {
      for (const brand of brandMatches) {
        if (!isSourceGrounded(brand, trustedSources)) {
          hasUnsupportedSource = true;
          break;
        }
      }
    }
  }

  if (!hasUnsupportedSource) {
    const attrRegex = new RegExp(ATTRIBUTION_PHRASE_REGEX.source, ATTRIBUTION_PHRASE_REGEX.flags);
    let attrMatch: RegExpExecArray | null = attrRegex.exec(text);
    while (attrMatch !== null) {
      const attributed = attrMatch[1];
      if (attributed && !isSourceGrounded(attributed, trustedSources)) {
        hasUnsupportedSource = true;
        break;
      }
      attrMatch = attrRegex.exec(text);
    }
  }

  if (hasUnsupportedSource) {
    issues.push({
      code: 'UNSUPPORTED_EXTERNAL_SOURCE',
      path,
      message: `Unsupported external data source or report cited at ${path}`,
    });
  }
}

/**
 * Validates uncertainty coverage, missing-evidence coverage, disclaimer acknowledgement,
 * and external URL/source grounding against the supplied SanitizedModelContext.
 */
export function validateCoverageAndSources(
  draft: MemoDraftOutput,
  context: SanitizedModelContext,
): MemoValidationIssue[] {
  const issues: MemoValidationIssue[] = [];

  // 1. Disclaimer acknowledgement (AIR-03 / §7)
  if (draft.disclaimerAcknowledged !== true) {
    issues.push({
      code: 'DISCLAIMER_NOT_ACKNOWLEDGED',
      path: '$.disclaimerAcknowledged',
      message: 'Illustrative-scenario disclaimer must be acknowledged',
    });
  }

  // 2. Uncertainty coverage (AIR-09 / §7)
  const hasUncertainProvenance =
    context.hasUncertainty || context.provenance.some((entry) => isUncertain(entry.provenance));

  if (hasUncertainProvenance && draft.uncertainties.length === 0) {
    issues.push({
      code: 'MISSING_UNCERTAINTY_COVERAGE',
      path: '$.uncertainties',
      message: 'Uncertainties must be non-empty when estimate or assumption provenance exists',
    });
  }

  // 3. Missing-evidence coverage (AIR-10 / §7)
  const knownContextFields = new Set<string>([
    ...context.provenance.map((p) => p.field),
    ...context.evidenceSummaries.map((e) => e.fieldPath),
  ]);

  if (context.missingEvidence.length > 0) {
    const coveredFields = new Set<string>();

    for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
      const note = draft.missingEvidenceNotes[i];
      if (note === undefined) {
        continue;
      }

      let matchedAnyMissing = false;
      for (const fieldId of context.missingEvidence) {
        if (containsFieldIdentifier(note, fieldId)) {
          coveredFields.add(fieldId);
          matchedAnyMissing = true;
        }
      }

      if (!matchedAnyMissing) {
        issues.push({
          code: 'FABRICATED_MISSING_EVIDENCE',
          path: `$.missingEvidenceNotes[${i}]`,
          message: `Missing-evidence note at $.missingEvidenceNotes[${i}] does not map to any supplied missingEvidence item`,
        });
      }
    }

    for (const fieldId of context.missingEvidence) {
      if (!coveredFields.has(fieldId)) {
        issues.push({
          code: 'MISSING_EVIDENCE_INCOMPLETE',
          path: '$.missingEvidenceNotes',
          message: `Supplied missingEvidence item "${fieldId}" is not covered in missingEvidenceNotes`,
        });
      }
    }
  } else {
    for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
      const note = draft.missingEvidenceNotes[i];
      if (note === undefined) {
        continue;
      }
      const mentionsKnownField = Array.from(knownContextFields).some((fieldId) =>
        containsFieldIdentifier(note, fieldId),
      );
      const isNoneStatement = NO_MISSING_EVIDENCE_STATEMENT_REGEX.test(note) && !mentionsKnownField;
      if (!isNoneStatement) {
        issues.push({
          code: 'FABRICATED_MISSING_EVIDENCE',
          path: `$.missingEvidenceNotes[${i}]`,
          message: `Missing-evidence note at $.missingEvidenceNotes[${i}] claims missing evidence when none was supplied`,
        });
      }
    }
  }

  // 4. External URL and named-source grounding (AIR-07 / §7)
  const trustedUrls = collectTrustedEvidenceUrls(context);
  const trustedSources = collectTrustedSourceIdentifiers(context);

  scanExternalSourcesInText(draft.summary, '$.summary', trustedUrls, trustedSources, issues);

  for (let sIdx = 0; sIdx < draft.sections.length; sIdx += 1) {
    const section = draft.sections[sIdx];
    if (!section) {
      continue;
    }
    scanExternalSourcesInText(
      section.heading,
      `$.sections[${sIdx}].heading`,
      trustedUrls,
      trustedSources,
      issues,
    );
    for (let pIdx = 0; pIdx < section.paragraphs.length; pIdx += 1) {
      const paragraph = section.paragraphs[pIdx];
      if (paragraph) {
        scanExternalSourcesInText(
          paragraph.text,
          `$.sections[${sIdx}].paragraphs[${pIdx}].text`,
          trustedUrls,
          trustedSources,
          issues,
        );
      }
    }
  }

  for (let i = 0; i < draft.uncertainties.length; i += 1) {
    const note = draft.uncertainties[i];
    if (note !== undefined) {
      scanExternalSourcesInText(note, `$.uncertainties[${i}]`, trustedUrls, trustedSources, issues);
    }
  }

  for (let i = 0; i < draft.missingEvidenceNotes.length; i += 1) {
    const note = draft.missingEvidenceNotes[i];
    if (note !== undefined) {
      scanExternalSourcesInText(
        note,
        `$.missingEvidenceNotes[${i}]`,
        trustedUrls,
        trustedSources,
        issues,
      );
    }
  }

  for (let i = 0; i < draft.questionsToInvestigate.length; i += 1) {
    const question = draft.questionsToInvestigate[i];
    if (question !== undefined) {
      scanExternalSourcesInText(
        question,
        `$.questionsToInvestigate[${i}]`,
        trustedUrls,
        trustedSources,
        issues,
      );
    }
  }

  return issues;
}
