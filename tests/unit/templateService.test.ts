import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubClient } from '../../src/api/githubClient';
import {
  BUILTIN_TEMPLATES,
  decodeBase64Utf8,
  discoverRepoTemplates,
  parseMarkdownTemplate,
  parseYamlIssueForm,
} from '../../src/services/templateService';

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

describe('templateService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('provides four coding-agent-friendly built-in templates', () => {
    expect(BUILTIN_TEMPLATES.map((t) => t.name)).toEqual([
      'Bug Report',
      'Feature Request',
      'Improvement',
      'General Task',
    ]);
    for (const tpl of BUILTIN_TEMPLATES) {
      expect(tpl.body).toContain('Acceptance Criteria');
    }
  });

  it('parses Markdown templates with and without YAML frontmatter', () => {
    const md = `---
name: Custom Bug
about: Report a regression
title: "[Bug]: "
labels: bug, triage
assignees: alice
---
## Steps
1. Click button
`;
    const parsed = parseMarkdownTemplate('bug_report.md', md);
    expect(parsed.name).toBe('Custom Bug');
    expect(parsed.defaultTitle).toBe('[Bug]: ');
    expect(parsed.labels).toEqual(['bug', 'triage']);
    expect(parsed.assignees).toEqual(['alice']);
    expect(parsed.body).toContain('## Steps');
    expect(parsed.isYamlForm).toBe(false);

    const plain = parseMarkdownTemplate('simple_task.md', '## Plain body');
    expect(plain.name).toBe('simple task');
    expect(plain.body).toBe('## Plain body');
  });

  it('converts GitHub YAML Issue Forms into Markdown scaffolds and marks isYamlForm=true', () => {
    const yml = `name: Bug Form
description: Structured bug report
title: "[Bug]: "
labels: ["bug"]
body:
  - type: markdown
    attributes:
      value: Thanks for filing a bug!
  - type: input
    attributes:
      label: Affected Area
      placeholder: e.g. Issue list
  - type: dropdown
    attributes:
      label: Severity
      options:
        - High
        - Medium
  - type: checkboxes
    attributes:
      label: Verification
      options:
        - label: Checked latest release
`;
    const parsed = parseYamlIssueForm('bug.yml', yml);
    expect(parsed).not.toBeNull();
    expect(parsed?.isYamlForm).toBe(true);
    expect(parsed?.name).toBe('Bug Form');
    expect(parsed?.labels).toEqual(['bug']);
    expect(parsed?.body).toContain('Thanks for filing a bug!');
    expect(parsed?.body).toContain('### Affected Area');
    expect(parsed?.body).toContain('High | Medium');
    expect(parsed?.body).toContain('- [ ] Checked latest release');

    expect(parseYamlIssueForm('broken.yml', ':::not-yaml:::')).toBeNull();
  });

  it('discovers repository templates, skips config.yml, and handles 404 gracefully', async () => {
    const sampleMd = '---\nname: Repo Bug\n---\nBody text ✓';
    const sampleYml = 'name: Repo Form\nbody:\n  - type: textarea\n    attributes:\n      label: Details\n';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.endsWith('/contents/.github/ISSUE_TEMPLATE')) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                { name: 'config.yml', path: '.github/ISSUE_TEMPLATE/config.yml', type: 'file', sha: '1', size: 10 },
                { name: 'bug.md', path: '.github/ISSUE_TEMPLATE/bug.md', type: 'file', sha: '2', size: 20 },
                { name: 'form.yml', path: '.github/ISSUE_TEMPLATE/form.yml', type: 'file', sha: '3', size: 20 },
              ]),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith('bug.md')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ name: 'bug.md', path: '.github/ISSUE_TEMPLATE/bug.md', type: 'file', sha: '2', size: 20, content: toBase64Utf8(sampleMd) }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith('form.yml')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ name: 'form.yml', path: '.github/ISSUE_TEMPLATE/form.yml', type: 'file', sha: '3', size: 20, content: toBase64Utf8(sampleYml) }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response('', { status: 404 }));
      }),
    );

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const discovered = await discoverRepoTemplates(client, 'dev', 'app');
    expect(discovered.map((t) => t.name)).toEqual(['Repo Bug', 'Repo Form']);
    expect(discovered[0].body).toContain('Body text ✓');
    expect(discovered[1].isYamlForm).toBe(true);

    // 404 graceful fallback
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    expect(await discoverRepoTemplates(client, 'dev', 'no-templates')).toEqual([]);
    expect(decodeBase64Utf8(toBase64Utf8('Hello 🚀'))).toBe('Hello 🚀');
  });
});
