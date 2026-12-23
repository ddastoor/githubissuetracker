import { afterEach, describe, expect, it, vi } from 'vitest';
import { GitHubClient } from '../../src/api/githubClient';
import {
  buildAttachmentMarkdown,
  buildAttachmentPath,
  resolveAttachmentTarget,
  uploadAttachmentToGitHub,
} from '../../src/services/attachmentUploader';

describe('attachmentUploader', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolves orphan-branch and central-repo targets cleanly', () => {
    expect(
      resolveAttachmentTarget('dev/my-app', {
        mode: 'orphan-branch',
        branchName: 'issue-attachments',
        centralRepo: '',
        compressImages: true,
      }),
    ).toEqual({ owner: 'dev', repo: 'my-app', branch: 'issue-attachments' });

    expect(
      resolveAttachmentTarget('dev/my-app', {
        mode: 'central-repo',
        branchName: 'assets',
        centralRepo: 'dev/shared-assets',
        compressImages: true,
      }),
    ).toEqual({ owner: 'dev', repo: 'shared-assets', branch: 'assets' });

    expect(() =>
      resolveAttachmentTarget('dev/my-app', {
        mode: 'central-repo',
        branchName: 'assets',
        centralRepo: '',
        compressImages: true,
      }),
    ).toThrow(/central attachments repository/i);
  });

  it('builds deterministic paths and Markdown embeds for images and non-images', () => {
    const path = buildAttachmentPath('screen 1.png', 'abcdef1234567890', new Date('2026-12-23T00:00:00Z'));
    expect(path).toBe('attachments/2026/12/abcdef123456-screen-1.png');

    const img = buildAttachmentMarkdown({
      owner: 'dev',
      repo: 'app',
      branch: 'issue-attachments',
      path,
      name: 'screen 1.png',
      isImage: true,
    });
    expect(img.markdown).toBe(
      '![screen 1.png](https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/abcdef123456-screen-1.png?raw=true)',
    );

    const log = buildAttachmentMarkdown({
      owner: 'dev',
      repo: 'app',
      branch: 'issue-attachments',
      path: 'attachments/2026/12/abcdef123456-error.log',
      name: 'error.log',
      isImage: false,
    });
    expect(log.markdown).toBe(
      '[error.log](https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/abcdef123456-error.log)',
    );
  });

  it('creates an orphan branch when absent, uploads via Contents API, and verifies returned sha', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        calls.push(`${method} ${url}`);

        if (url.endsWith('/git/ref/heads/issue-attachments')) {
          return Promise.resolve(new Response('', { status: 404 }));
        }
        if (url.endsWith('/git/blobs')) {
          return Promise.resolve(new Response(JSON.stringify({ sha: 'blob1' }), { status: 201 }));
        }
        if (url.endsWith('/git/trees')) {
          return Promise.resolve(new Response(JSON.stringify({ sha: 'tree1' }), { status: 201 }));
        }
        if (url.endsWith('/git/commits')) {
          const parsed = JSON.parse(String(init?.body)) as { parents: string[] };
          expect(parsed.parents).toEqual([]);
          return Promise.resolve(new Response(JSON.stringify({ sha: 'commit1' }), { status: 201 }));
        }
        if (url.endsWith('/git/refs')) {
          return Promise.resolve(
            new Response(JSON.stringify({ ref: 'refs/heads/issue-attachments', object: { sha: 'commit1' } }), {
              status: 201,
            }),
          );
        }
        if (method === 'GET' && url.includes('/contents/attachments/')) {
          return Promise.resolve(new Response('', { status: 404 }));
        }
        if (method === 'PUT' && url.includes('/contents/attachments/')) {
          const path = new URL(url).pathname.split('/contents/')[1];
          return Promise.resolve(
            new Response(
              JSON.stringify({
                content: { name: 'shot.png', path, sha: 'file-sha-1', size: 4, type: 'file' },
                commit: { sha: 'commit2' },
              }),
              { status: 201 },
            ),
          );
        }
        return Promise.resolve(new Response('', { status: 404 }));
      }),
    );

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const res = await uploadAttachmentToGitHub(client, {
      issueRepoFullName: 'dev/app',
      config: { mode: 'orphan-branch', branchName: 'issue-attachments', centralRepo: '', compressImages: true },
      blob: new Blob(['PNG!'], { type: 'image/png' }),
      name: 'shot.png',
      sha256: '1234567890abcdef',
      isImage: true,
    });

    expect(res.sha).toBe('file-sha-1');
    expect(res.deduplicated).toBe(false);
    expect(res.markdown).toContain('?raw=true)');
    expect(calls.some((c) => c.includes('/git/commits'))).toBe(true);
  });

  it('deduplicates identical content-addressed attachments and wraps 403 permission failures clearly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/git/ref/heads/issue-attachments')) {
          return Promise.resolve(new Response(JSON.stringify({ ref: 'refs/heads/issue-attachments', object: { sha: 'c1' } }), { status: 200 }));
        }
        if (method === 'GET' && url.includes('/contents/attachments/')) {
          const path = new URL(url).pathname.split('/contents/')[1];
          return Promise.resolve(
            new Response(JSON.stringify({ name: 'shot.png', path, sha: 'existing-sha', size: 4, type: 'file' }), {
              status: 200,
            }),
          );
        }
        return Promise.resolve(new Response('', { status: 500 }));
      }),
    );

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const dedup = await uploadAttachmentToGitHub(client, {
      issueRepoFullName: 'dev/app',
      config: { mode: 'orphan-branch', branchName: 'issue-attachments', centralRepo: '', compressImages: true },
      blob: new Blob(['PNG!'], { type: 'image/png' }),
      name: 'shot.png',
      sha256: '1234567890abcdef',
      isImage: true,
    });
    expect(dedup.deduplicated).toBe(true);
    expect(dedup.sha).toBe('existing-sha');

    // 403 permission failure produces actionable guidance
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Resource not accessible by personal access token' }), { status: 403 })),
    );
    await expect(
      uploadAttachmentToGitHub(client, {
        issueRepoFullName: 'dev/app',
        config: { mode: 'orphan-branch', branchName: 'issue-attachments', centralRepo: '', compressImages: true },
        blob: new Blob(['PNG!'], { type: 'image/png' }),
        name: 'shot.png',
        sha256: '1234567890abcdef',
        isImage: true,
      }),
    ).rejects.toThrow(/Contents: Read and write/i);
  });

  it('handles brand-new empty repositories (409) by initializing README via Contents API', async () => {
    let initializedReadme = false;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.endsWith('/git/ref/heads/issue-attachments')) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 }));
        }
        if (url.endsWith('/git/blobs')) {
          return Promise.resolve(new Response(JSON.stringify({ message: 'Git Repository is empty.' }), { status: 409 }));
        }
        if (method === 'PUT' && url.endsWith('/contents/README.md')) {
          initializedReadme = true;
          return Promise.resolve(new Response(JSON.stringify({ content: { path: 'README.md', sha: 'r1' } }), { status: 201 }));
        }
        if (method === 'GET' && url.includes('/contents/attachments/')) {
          return Promise.resolve(new Response('', { status: 404 }));
        }
        if (method === 'PUT' && url.includes('/contents/attachments/')) {
          const path = new URL(url).pathname.split('/contents/')[1];
          return Promise.resolve(new Response(JSON.stringify({ content: { path, sha: 'uploaded-sha' } }), { status: 201 }));
        }
        return Promise.resolve(new Response('', { status: 404 }));
      }),
    );

    const client = new GitHubClient({ token: 'github_pat_unit_test' });
    const result = await uploadAttachmentToGitHub(client, {
      issueRepoFullName: 'dev/empty-repo',
      config: { mode: 'orphan-branch', branchName: 'issue-attachments', centralRepo: '', compressImages: true },
      blob: new Blob(['log line'], { type: 'text/plain' }),
      name: 'debug.log',
      sha256: 'fedcba9876543210',
      isImage: false,
    });
    expect(initializedReadme).toBe(true);
    expect(result.sha).toBe('uploaded-sha');
  });
});
