/**
 * Pure Markdown escaping and untrusted-text normalization utilities (M-06).
 *
 * Treats all user-controlled text, memo prose, evidence summaries, and source
 * references as untrusted input to prevent HTML, script, link, image, autolink,
 * code-fence, reference-definition, table, and heading injections.
 */

const ZERO_WIDTH_AND_BIDI_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const DISALLOWED_CONTROL_CHARS_REGEX = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const BARE_DOMAIN_REGEX =
  /(?<![:/\\.\w-])(?!www\.)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,63})\b/gi;

/**
 * Replaces lone/unpaired UTF-16 surrogates with U+FFFD so output is always valid UTF-8.
 */
function replaceLoneSurrogates(text: string): string {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < text.length) {
        const next = text.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          result += text[i]! + text[i + 1]!;
          i++;
          continue;
        }
      }
      result += '\uFFFD';
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      result += '\uFFFD';
    } else {
      result += text[i]!;
    }
  }
  return result;
}

/**
 * Normalizes line endings, tabs, control characters, zero-width/bidi characters,
 * and lone surrogates in untrusted text.
 */
export function normalizeUntrustedText(text: string): string {
  return replaceLoneSurrogates(text)
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(DISALLOWED_CONTROL_CHARS_REGEX, '')
    .replace(ZERO_WIDTH_AND_BIDI_REGEX, '');
}

function escapeMarkdownMetacharacters(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, '\\`')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/!/g, '\\!')
    .replace(/#/g, '\\#')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/~/g, '\\~')
    .replace(/\|/g, '\\|')
    .replace(BARE_DOMAIN_REGEX, (domain) => domain.replace(/\./g, '\\.'))
    .replace(/:/g, '\\:')
    .replace(/@/g, '\\@')
    .replace(/\bwww\./gi, (match) => `${match.slice(0, 3)}\\.`)
    .replace(/^([-+=])/, '\\$1')
    .replace(/^(\d+)\.(?=\s|$)/, '$1\\.');
}

/**
 * Escapes untrusted text for single-line / inline Markdown contexts
 * (titles, labels, table cells, list items, and source references).
 * Collapses newlines to spaces so structure cannot be broken.
 */
export function escapeMarkdownInline(text: string): string {
  const normalized = normalizeUntrustedText(text).replace(/\n+/g, ' ').trim();
  return escapeMarkdownMetacharacters(normalized);
}

/**
 * Escapes untrusted multi-paragraph text while preserving paragraph boundaries (`\n\n`).
 * Single newlines within a paragraph are collapsed to spaces so untrusted lines
 * cannot introduce headings, blockquotes, lists, code fences, or reference definitions.
 */
export function escapeMarkdownParagraphs(text: string): string {
  const normalized = normalizeUntrustedText(text);
  const rawParagraphs = normalized.split(/\n{2,}/);
  const escapedParagraphs: string[] = [];

  for (const para of rawParagraphs) {
    const collapsed = para.replace(/\n+/g, ' ').trim();
    if (collapsed.length === 0) {
      continue;
    }
    escapedParagraphs.push(escapeMarkdownMetacharacters(collapsed));
  }

  return escapedParagraphs.join('\n\n');
}

function maxConsecutiveBackticks(text: string): number {
  let maxRun = 0;
  let currentRun = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '`') {
      currentRun++;
      if (currentRun > maxRun) {
        maxRun = currentRun;
      }
    } else {
      currentRun = 0;
    }
  }
  return maxRun;
}

/**
 * Renders an inline Markdown code span using a backtick delimiter strictly longer
 * than any consecutive backtick run in `content`, preventing code-span breakout
 * without applying prose Markdown escaping inside the code span.
 */
export function renderSafeInlineCode(content: string): string {
  const normalized = normalizeUntrustedText(content).replace(/\n+/g, ' ').trim();
  if (normalized.length === 0) {
    return '';
  }
  const delimiter = '`'.repeat(maxConsecutiveBackticks(normalized) + 1);
  if (normalized.startsWith('`') || normalized.endsWith('`')) {
    return `${delimiter} ${normalized} ${delimiter}`;
  }
  return `${delimiter}${normalized}${delimiter}`;
}

/**
 * Renders a fenced code block using a backtick fence strictly longer than any
 * consecutive backtick run in `content`, preventing code-fence breakout.
 */
export function renderSafeCodeFence(content: string, language = 'json'): string {
  const normalized = normalizeUntrustedText(content);
  const fence = '`'.repeat(Math.max(4, maxConsecutiveBackticks(normalized) + 1));
  const safeLang = language.replace(/[^a-zA-Z0-9_-]/g, '');
  return `${fence}${safeLang}\n${normalized}\n${fence}`;
}
