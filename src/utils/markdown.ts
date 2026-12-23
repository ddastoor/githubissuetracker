import DOMPurify from 'dompurify';
import { marked } from 'marked';

let hooksInitialized = false;

function ensureDomPurifyHooks(): void {
  if (hooksInitialized || typeof window === 'undefined') return;
  hooksInitialized = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    }
    if (node.tagName === 'INPUT') {
      if (node.getAttribute('type') === 'checkbox') {
        node.setAttribute('disabled', 'disabled');
      } else {
        node.remove();
      }
    }
  });
}

const ALLOWED_TAGS = [
  'a',
  'blockquote',
  'br',
  'code',
  'del',
  'details',
  'em',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'img',
  'input',
  'ins',
  'li',
  'ol',
  'p',
  'pre',
  's',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
];

const ALLOWED_ATTR = [
  'alt',
  'checked',
  'disabled',
  'href',
  'rel',
  'src',
  'target',
  'title',
  'type',
];

export function renderSafeMarkdown(markdown: string | null | undefined): string {
  const text = (markdown ?? '').trim();
  if (!text) return '';
  ensureDomPurifyHooks();
  const rawHtml = marked.parse(text, {
    gfm: true,
    breaks: true,
    async: false,
  }) as string;

  return DOMPurify.sanitize(rawHtml, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
  });
}

export interface ParsedGitHubRepoAsset {
  owner: string;
  repo: string;
  ref: string;
  path: string;
}

/**
 * Recognizes GitHub repository blob/raw asset URLs so the SPA can load images
 * hosted inside private repositories using the user's authenticated GitHub API client.
 */
export function parseGitHubRepoAssetUrl(url: string): ParsedGitHubRepoAsset | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'github.com') {
      // https://github.com/{owner}/{repo}/blob/{ref}/{path...}?raw=true
      const match = /^\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/.exec(parsed.pathname);
      if (match) {
        return {
          owner: decodeURIComponent(match[1]),
          repo: decodeURIComponent(match[2]),
          ref: decodeURIComponent(match[3]),
          path: match[4]
            .split('/')
            .map((s) => decodeURIComponent(s))
            .join('/'),
        };
      }
    }
    if (parsed.hostname === 'raw.githubusercontent.com') {
      // https://raw.githubusercontent.com/{owner}/{repo}/{ref}/{path...}
      const match = /^\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(parsed.pathname);
      if (match) {
        return {
          owner: decodeURIComponent(match[1]),
          repo: decodeURIComponent(match[2]),
          ref: decodeURIComponent(match[3]),
          path: match[4]
            .split('/')
            .map((s) => decodeURIComponent(s))
            .join('/'),
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}
