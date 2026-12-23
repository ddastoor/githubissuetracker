import { describe, expect, it } from 'vitest';
import { parseGitHubRepoAssetUrl, renderSafeMarkdown } from '../../src/utils/markdown';

describe('markdown sanitization and URL parsing', () => {
  it('renders GFM markdown safely including underline tags and sets safe link attributes', () => {
    const html = renderSafeMarkdown(
      '## Bug Summary\n\nCheck [GitHub](https://github.com), <u>underlined</u>, <ins>inserted</ins>, and `code`.\n\n- [x] Done\n- [ ] Todo',
    );
    expect(html).toContain('<h2>Bug Summary</h2>');
    expect(html).toContain('<u>underlined</u>');
    expect(html).toContain('<ins>inserted</ins>');
    expect(html).toContain('<code>code</code>');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('strips malicious scripts, inline event handlers, iframes, and javascript URLs', () => {
    const dangerous = [
      '<script>window.__xss = true</script>',
      '<img src="https://example.com/a.png" onerror="alert(1)" />',
      '<a href="javascript:alert(2)">Click</a>',
      '<iframe src="https://evil.example"></iframe>',
      '<div onclick="alert(3)" style="color:red">hi</div>',
    ].join('\n');

    const sanitized = renderSafeMarkdown(dangerous);
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('onerror');
    expect(sanitized).not.toContain('javascript:');
    expect(sanitized).not.toContain('<iframe');
    expect(sanitized).not.toContain('onclick');
    expect(sanitized).not.toContain('style=');
  });

  it('returns empty string for blank or nullish markdown', () => {
    expect(renderSafeMarkdown('')).toBe('');
    expect(renderSafeMarkdown(null)).toBe('');
    expect(renderSafeMarkdown('   \n ')).toBe('');
  });

  it('parses GitHub blob and raw.githubusercontent.com asset URLs', () => {
    expect(
      parseGitHubRepoAssetUrl(
        'https://github.com/ddastoor/private-app/blob/issue-attachments/attachments/2026/12/abc-shot.png?raw=true',
      ),
    ).toEqual({
      owner: 'ddastoor',
      repo: 'private-app',
      ref: 'issue-attachments',
      path: 'attachments/2026/12/abc-shot.png',
    });

    expect(
      parseGitHubRepoAssetUrl(
        'https://raw.githubusercontent.com/acme/repo/main/docs/img%20one.png',
      ),
    ).toEqual({
      owner: 'acme',
      repo: 'repo',
      ref: 'main',
      path: 'docs/img one.png',
    });

    expect(parseGitHubRepoAssetUrl('https://example.com/photo.png')).toBeNull();
    expect(parseGitHubRepoAssetUrl('not-a-url')).toBeNull();
  });
});
