import yaml from 'js-yaml';
import type { GitHubClient } from '../api/githubClient';
import { GitHubApiError } from '../api/githubClient';

export interface IssueTemplate {
  id: string;
  name: string;
  description: string;
  source: 'builtin' | 'repository';
  isYamlForm: boolean;
  defaultTitle: string;
  body: string;
  labels: string[];
  assignees: string[];
}

export const BUILTIN_TEMPLATES: ReadonlyArray<IssueTemplate> = [
  {
    id: 'builtin-bug',
    name: 'Bug Report',
    description: 'Report broken behavior with steps and acceptance criteria',
    source: 'builtin',
    isYamlForm: false,
    defaultTitle: '',
    labels: ['bug'],
    assignees: [],
    body: `## Context
Brief description of what broke and where it occurs.

## Steps to Reproduce
1. 
2. 

## Expected vs Actual Behavior
- **Expected:** 
- **Actual:** 

## Acceptance Criteria
- [ ] Root cause fixed
- [ ] Regression test added

## Relevant Files / Screenshots
`,
  },
  {
    id: 'builtin-feature',
    name: 'Feature Request',
    description: 'Specify a new capability clearly for implementation or coding agents',
    source: 'builtin',
    isYamlForm: false,
    defaultTitle: '',
    labels: ['enhancement'],
    assignees: [],
    body: `## Context & Goal
What problem does this solve and why is it needed?

## Proposed Behavior
Describe the desired user flow or API behavior.

## Acceptance Criteria
- [ ] 
- [ ] Tests cover new behavior

## Constraints & Relevant Files
`,
  },
  {
    id: 'builtin-improvement',
    name: 'Improvement',
    description: 'Refine performance, UX, ergonomics, or architecture',
    source: 'builtin',
    isYamlForm: false,
    defaultTitle: '',
    labels: [],
    assignees: [],
    body: `## Current State
Describe how it works today and its limitations.

## Proposed Improvement
Describe the cleaner, faster, or more reliable target behavior.

## Acceptance Criteria
- [ ] 

## Scope / Relevant Files
`,
  },
  {
    id: 'builtin-task',
    name: 'General Task',
    description: 'Concise actionable task or chore',
    source: 'builtin',
    isYamlForm: false,
    defaultTitle: '',
    labels: [],
    assignees: [],
    body: `## Objective


## Details & Context


## Acceptance Criteria
- [ ] 
`,
  },
];

export function decodeBase64Utf8(base64: string): string {
  const cleaned = base64.replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function normalizeStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

export function parseMarkdownTemplate(filename: string, rawContent: string): IssueTemplate {
  const fallbackName = filename.replace(/\.md$/i, '').replace(/[-_]+/g, ' ');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(rawContent);

  if (!fmMatch) {
    return {
      id: `repo-md-${filename}`,
      name: fallbackName,
      description: 'Repository Markdown template',
      source: 'repository',
      isYamlForm: false,
      defaultTitle: '',
      body: rawContent.trim(),
      labels: [],
      assignees: [],
    };
  }

  let meta: Record<string, unknown> = {};
  try {
    const parsed = yaml.load(fmMatch[1]);
    if (parsed && typeof parsed === 'object') {
      meta = parsed as Record<string, unknown>;
    }
  } catch {
    meta = {};
  }

  return {
    id: `repo-md-${filename}`,
    name: typeof meta.name === 'string' && meta.name.trim() ? meta.name.trim() : fallbackName,
    description:
      typeof meta.about === 'string' && meta.about.trim()
        ? meta.about.trim()
        : 'Repository Markdown template',
    source: 'repository',
    isYamlForm: false,
    defaultTitle: typeof meta.title === 'string' ? meta.title : '',
    body: fmMatch[2].trim(),
    labels: normalizeStringList(meta.labels),
    assignees: normalizeStringList(meta.assignees),
  };
}

interface YamlFormField {
  type?: string;
  attributes?: {
    label?: string;
    description?: string;
    placeholder?: string;
    value?: string;
    options?: Array<string | { label?: string }>;
  };
}

export function parseYamlIssueForm(filename: string, rawContent: string): IssueTemplate | null {
  let parsed: unknown;
  try {
    parsed = yaml.load(rawContent);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const form = parsed as Record<string, unknown>;
  if (!Array.isArray(form.body)) return null;

  const fallbackName = filename.replace(/\.ya?ml$/i, '').replace(/[-_]+/g, ' ');
  const sections: string[] = [];

  for (const rawItem of form.body as YamlFormField[]) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const type = rawItem.type;
    const attrs = rawItem.attributes ?? {};

    if (type === 'markdown' && typeof attrs.value === 'string') {
      sections.push(attrs.value.trim());
      continue;
    }

    const heading = attrs.label?.trim();
    if (!heading) continue;

    if (type === 'checkboxes' && Array.isArray(attrs.options)) {
      const lines = attrs.options
        .map((opt) => (typeof opt === 'string' ? opt : opt?.label || ''))
        .filter(Boolean)
        .map((label) => `- [ ] ${label}`);
      sections.push(`### ${heading}\n${lines.join('\n')}`);
      continue;
    }

    if (type === 'dropdown' && Array.isArray(attrs.options)) {
      const optionsText = attrs.options
        .map((opt) => (typeof opt === 'string' ? opt : opt?.label || ''))
        .filter(Boolean)
        .join(' | ');
      sections.push(`### ${heading}\n<!-- Options: ${optionsText} -->\n`);
      continue;
    }

    const hint = attrs.value || attrs.placeholder || '';
    sections.push(`### ${heading}\n${hint}`);
  }

  return {
    id: `repo-yml-${filename}`,
    name: typeof form.name === 'string' && form.name.trim() ? form.name.trim() : fallbackName,
    description:
      typeof form.description === 'string' && form.description.trim()
        ? form.description.trim()
        : 'GitHub Issue Form (converted to Markdown scaffold)',
    source: 'repository',
    isYamlForm: true,
    defaultTitle: typeof form.title === 'string' ? form.title : '',
    body: sections.filter(Boolean).join('\n\n'),
    labels: normalizeStringList(form.labels),
    assignees: normalizeStringList(form.assignees),
  };
}

export async function discoverRepoTemplates(
  client: GitHubClient,
  owner: string,
  repo: string,
  signal?: AbortSignal,
): Promise<IssueTemplate[]> {
  try {
    const dirRes = await client.getContent(owner, repo, '.github/ISSUE_TEMPLATE', undefined, signal);
    if (!Array.isArray(dirRes.data)) return [];

    const candidates = dirRes.data
      .filter((item) => {
        if (item.type !== 'file') return false;
        const lower = item.name.toLowerCase();
        if (lower === 'config.yml' || lower === 'config.yaml') return false;
        return lower.endsWith('.md') || lower.endsWith('.yml') || lower.endsWith('.yaml');
      })
      .slice(0, 12);

    const results = await Promise.all(
      candidates.map(async (item): Promise<IssueTemplate | null> => {
        try {
          const fileRes = await client.getContent(owner, repo, item.path, undefined, signal);
          if (Array.isArray(fileRes.data) || !fileRes.data.content) return null;
          const decoded = decodeBase64Utf8(fileRes.data.content);
          if (item.name.toLowerCase().endsWith('.md')) {
            return parseMarkdownTemplate(item.name, decoded);
          }
          return parseYamlIssueForm(item.name, decoded);
        } catch {
          return null;
        }
      }),
    );

    return results.filter((t): t is IssueTemplate => t !== null);
  } catch (err) {
    if (err instanceof GitHubApiError && (err.status === 404 || err.status === 403)) {
      return [];
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return [];
  }
}
