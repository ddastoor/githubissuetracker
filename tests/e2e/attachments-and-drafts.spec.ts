import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

// Minimal valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Attachments upload, failure retry, and IndexedDB local drafts', () => {
  test('autosaves draft + PNG attachment across reload, preserves draft on upload error, retries, and submits issue with verified image URL', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let branchExists = false;
    let failNextUploadWith403 = true;
    let uploadedPath = '';
    let createdIssueBody = '';

    await page.route('https://api.github.com/**', async (route) => {
      const req = route.request();
      const method = req.method();
      const url = new URL(req.url());

      if (url.pathname === '/user') {
        return fulfillGitHubJson(route, {
          id: 1,
          login: 'ddastoor',
          name: 'Dev',
          avatar_url: '',
          html_url: 'https://github.com/ddastoor',
        });
      }
      if (url.pathname === '/user/repos') {
        return fulfillGitHubJson(route, [
          {
            id: 101,
            name: 'githubissuetracker',
            full_name: 'ddastoor/githubissuetracker',
            private: false,
            description: 'Personal GitHub Issues SPA',
            html_url: 'https://github.com/ddastoor/githubissuetracker',
            default_branch: 'main',
            open_issues_count: 1,
            updated_at: '2026-12-23T04:00:00Z',
            pushed_at: '2026-12-23T04:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/ref/heads/issue-attachments') {
        if (!branchExists) {
          return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
        }
        return fulfillGitHubJson(route, {
          ref: 'refs/heads/issue-attachments',
          object: { sha: 'orphan-commit-sha' },
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/blobs' && method === 'POST') {
        return fulfillGitHubJson(route, { sha: 'blob-sha' }, { status: 201 });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/trees' && method === 'POST') {
        return fulfillGitHubJson(route, { sha: 'tree-sha' }, { status: 201 });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/commits' && method === 'POST') {
        return fulfillGitHubJson(route, { sha: 'orphan-commit-sha' }, { status: 201 });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/refs' && method === 'POST') {
        branchExists = true;
        return fulfillGitHubJson(
          route,
          { ref: 'refs/heads/issue-attachments', object: { sha: 'orphan-commit-sha' } },
          { status: 201 },
        );
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'GET') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'PUT') {
        if (failNextUploadWith403) {
          failNextUploadWith403 = false;
          return fulfillGitHubJson(
            route,
            { message: 'Resource not accessible by personal access token' },
            { status: 403 },
          );
        }
        uploadedPath = url.pathname.split('/contents/')[1];
        return fulfillGitHubJson(
          route,
          {
            content: {
              name: 'android-shot.png',
              path: uploadedPath,
              sha: 'verified-file-sha',
              size: TINY_PNG.length,
              type: 'file',
            },
            commit: { sha: 'upload-commit-sha' },
          },
          { status: 201 },
        );
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues' && method === 'POST') {
        const body = req.postDataJSON() as { title: string; body?: string };
        createdIssueBody = body.body ?? '';
        return fulfillGitHubJson(
          route,
          {
            id: 555,
            number: 120,
            title: body.title,
            body: createdIssueBody,
            state: 'open',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/120',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [],
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-23T05:15:00Z',
            updated_at: '2026-12-23T05:15:00Z',
            closed_at: null,
          },
          { status: 201 },
        );
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/120' && method === 'GET') {
        return fulfillGitHubJson(route, {
          id: 555,
          number: 120,
          title: 'Screenshot alignment bug on Pixel',
          body: createdIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/120',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: 0,
          created_at: '2026-12-23T05:15:00Z',
          updated_at: '2026-12-23T05:15:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await page.getByRole('link', { name: /new issue in ddastoor\/githubissuetracker/i }).click();

    await page.getByTestId('composer-title-input').fill('Screenshot alignment bug on Pixel');
    await page.getByTestId('composer-body-editor').click();
    await page.getByTestId('composer-body-editor').fill('See attached screenshot from Android Chrome.');

    // Attach valid PNG + invalid .exe (should warn cleanly and keep valid PNG)
    await page.getByTestId('composer-attachments-file-input').setInputFiles([
      { name: 'android-shot.png', mimeType: 'image/png', buffer: TINY_PNG },
      { name: 'blocked.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('nope') },
    ]);

    await expect(page.getByTestId('composer-attachments-notice')).toContainText(/unsupported file type/i);
    await expect(page.getByTestId('composer-attachments-item-android-shot.png')).toBeVisible();

    // Wait for local draft autosave badge
    await expect(page.getByTestId('draft-status-badge')).toContainText(/local draft/i);

    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: resolve(screenshotDir, 'attachment-selection.png'), fullPage: true });

    // Reload browser and confirm draft + attachment restored from IndexedDB
    await page.reload();
    await expect(page.getByTestId('draft-restored-banner')).toBeVisible();
    await expect(page.getByTestId('composer-title-input')).toHaveValue('Screenshot alignment bug on Pixel');
    await expect(page.getByTestId('composer-attachments-item-android-shot.png')).toBeVisible();

    // Verify Drafts page lists this local draft clearly
    await page.getByRole('link', { name: /^drafts$/i }).first().click();
    await expect(page.getByTestId('drafts-list')).toContainText('Screenshot alignment bug on Pixel');
    await expect(page.getByTestId('drafts-list')).toContainText('1 attachment');
    await page.screenshot({ path: resolve(screenshotDir, 'drafts-page.png'), fullPage: true });

    // Resume draft
    await page.getByRole('link', { name: /resume/i }).first().click();
    await expect(page.getByTestId('composer-title-input')).toHaveValue('Screenshot alignment bug on Pixel');

    // First submit triggers mocked 403 upload error -> must preserve draft & show actionable error
    await page.getByTestId('composer-submit-button').click();
    await expect(page.getByTestId('composer-error')).toContainText(/Contents: Read and write/i);
    await expect(page.getByTestId('composer-attachments-retry-android-shot.png')).toBeVisible();

    // Retry upload -> succeeds -> submit issue -> lands on #120 with verified GitHub blob URL
    await page.getByTestId('composer-attachments-retry-android-shot.png').click();
    await expect(page.getByTestId('composer-attachments-item-android-shot.png')).toContainText('Uploaded');

    await page.getByTestId('composer-submit-button').click();
    await expect(page).toHaveURL(/#\/repos\/ddastoor\/githubissuetracker\/issues\/120/);
    expect(createdIssueBody).toContain('https://github.com/ddastoor/githubissuetracker/blob/issue-attachments/');
    expect(createdIssueBody).toContain('?raw=true)');

    // Verify local draft was deleted after successful GitHub creation
    await page.getByRole('link', { name: /^drafts$/i }).first().click();
    await expect(page.getByTestId('drafts-empty')).toBeVisible();

    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('403') && !e.includes('404'));
    expect(unexpectedErrors).toEqual([]);
  });
});
