import { describe, expect, it } from 'vitest';
import {
  escapeMarkdownInline,
  escapeMarkdownParagraphs,
  normalizeUntrustedText,
  renderSafeCodeFence,
  renderSafeInlineCode,
} from './escape';

describe('Markdown escaping utilities', () => {
  it('neutralizes HTML tags, scripts, and event handlers', () => {
    const payload = '<script>alert(1)</script><img src=x onerror="alert(1)">';
    const escaped = escapeMarkdownInline(payload);

    expect(escaped).not.toContain('<script>');
    expect(escaped).not.toContain('</script>');
    expect(escaped).not.toContain('<img');
    expect(escaped).toContain('&lt;script&gt;');
    expect(escaped).toContain('&lt;img');
  });

  it('neutralizes Markdown links, images, and reference definitions', () => {
    const linkPayload = '[click](https://evil.com) ![img](https://evil.com/x.png)';
    const escapedLink = escapeMarkdownInline(linkPayload);
    expect(escapedLink).not.toMatch(/(?<!\\)\[/);
    expect(escapedLink).not.toMatch(/(?<!\\)\]/);
    expect(escapedLink).not.toMatch(/(?<!\\)!/);
    expect(escapedLink).toContain('https\\://evil.com');

    const refDef = '[phish]: https://evil.com "Click"';
    const escapedRef = escapeMarkdownParagraphs(refDef);
    expect(escapedRef.startsWith('\\[phish\\]\\:')).toBe(true);
    expect(escapedRef).toContain('https\\://evil.com');
  });

  it('neutralizes javascript/data URLs and GFM autolinks', () => {
    expect(escapeMarkdownInline('javascript:alert(1)')).toContain('javascript\\:alert\\(1\\)');
    expect(escapeMarkdownInline('data:text/html,<script>alert(1)</script>')).toContain(
      'data\\:text/html,&lt;script&gt;',
    );
    expect(escapeMarkdownInline('Visit https://evil.com or www.evil.com')).toBe(
      'Visit https\\://evil.com or www\\.evil.com',
    );
    expect(escapeMarkdownInline('<https://evil.com>')).toBe('&lt;https\\://evil.com&gt;');
  });

  it('prevents heading, blockquote, list, table, and code-fence injections', () => {
    const injected = '# Heading\n> Quote\n- List\n1. Ordered\n| a | b |\n```js\nalert(1)\n```';
    const inlineEscaped = escapeMarkdownInline(injected);
    expect(inlineEscaped).not.toContain('\n');
    expect(inlineEscaped).toContain('\\# Heading');
    expect(inlineEscaped).toContain('&gt; Quote');
    expect(inlineEscaped).toContain('\\| a \\| b \\|');
    expect(inlineEscaped).toContain('\\`\\`\\`js');

    const paraEscaped = escapeMarkdownParagraphs('# Heading\n\n> Quote\n\n1. Ordered');
    expect(paraEscaped).toBe('\\# Heading\n\n&gt; Quote\n\n1\\. Ordered');
  });

  it('preserves paragraph boundaries while collapsing single newlines inside a paragraph', () => {
    const input = 'First line\n# Not a heading\n\nSecond paragraph\nwith wrapped line.';
    const result = escapeMarkdownParagraphs(input);

    expect(result).toBe('First line \\# Not a heading\n\nSecond paragraph with wrapped line.');
  });

  it('normalizes control characters, zero-width characters, and lone surrogates', () => {
    const dirty = 'Hello\u0000\u200B\u202EWorld\r\nNext\uD800End';
    const normalized = normalizeUntrustedText(dirty);

    expect(normalized).toBe('HelloWorld\nNext\uFFFDEnd');
  });

  it('renders code fences immune to backtick breakout', () => {
    const content = '{"payload":"```\\n# Injected\\n````"}';
    const fenced = renderSafeCodeFence(content, 'json');

    expect(fenced.startsWith('`````json\n')).toBe(true);
    expect(fenced.endsWith('\n`````')).toBe(true);
    expect(fenced).toContain(content);
  });

  it('renders inline code spans with dynamic delimiters and without prose escaping', () => {
    expect(renderSafeInlineCode('gpt-4_turbo:v1(test)')).toBe('`gpt-4_turbo:v1(test)`');
    expect(renderSafeInlineCode('foo`bar')).toBe('``foo`bar``');
    expect(renderSafeInlineCode('a``b`c')).toBe('```a``b`c```');
    expect(renderSafeInlineCode('`wrapped`')).toBe('`` `wrapped` ``');
    expect(renderSafeInlineCode('   ')).toBe('');
  });

  it('neutralizes GFM email addresses and bare domains without breaking decimal numbers', () => {
    expect(escapeMarkdownInline('Contact alice@example.com or bob+tag@sub.evil.co.uk')).toBe(
      'Contact alice\\@example\\.com or bob+tag\\@sub\\.evil\\.co\\.uk',
    );
    expect(escapeMarkdownInline('Visit evil.com or phishing.co.uk/login')).toBe(
      'Visit evil\\.com or phishing\\.co\\.uk/login',
    );
    expect(escapeMarkdownInline('Net is 4494.00 USD on v1.0.0')).toBe(
      'Net is 4494.00 USD on v1.0.0',
    );
  });
});
