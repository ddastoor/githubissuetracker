import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

async function seedPendingShareInIndexedDb(
  page: Page,
  payload: {
    id: string;
    title?: string;
    text?: string;
    files: Array<{ name: string; base64: string; type: string }>;
  },
) {
  await page.evaluate(async (share) => {
    const db = await new Promise<IDBDatabase>((resolveDb, rejectDb) => {
      const req = indexedDB.open('github-issue-tracker-db', 2);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('cache')) d.createObjectStore('cache', { keyPath: 'key' });
        if (!d.objectStoreNames.contains('drafts')) {
          const drafts = d.createObjectStore('drafts', { keyPath: 'id' });
          drafts.createIndex('by_repo', 'repoFullName', { unique: false });
          drafts.createIndex('by_updated', 'updatedAt', { unique: false });
        }
        if (!d.objectStoreNames.contains('pendingShares')) {
          const shares = d.createObjectStore('pendingShares', { keyPath: 'id' });
          shares.createIndex('by_received', 'receivedAt', { unique: false });
        }
      };
      req.onsuccess = () => resolveDb(req.result);
      req.onerror = () => rejectDb(req.error);
    });

    const files = share.files.map((f) => {
      const bin = atob(f.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: f.type });
      return { name: f.name, type: f.type, size: blob.size, blob };
    });

    await new Promise<void>((resolveTx, rejectTx) => {
      const tx = db.transaction('pendingShares', 'readwrite');
      tx.objectStore('pendingShares').put({
        id: share.id,
        receivedAt: Date.now(),
        source: 'android-native',
        title: share.title,
        text: share.text,
        files,
      });
      tx.oncomplete = () => resolveTx();
      tx.onerror = () => rejectTx(tx.error);
    });
    db.close();
  }, payload);
}

test.describe('Android & PWA Screenshot Share Receive Workflow', () => {
  test('queues share while signed out, auto-opens Share popup after login, passes WCAG & mobile checks, and hands off to New Issue Composer', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.route('https://api.github.com/**', async (route) => {
      const url = new URL(route.request().url());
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
            description: 'Tracker',
            html_url: 'https://github.com/ddastoor/githubissuetracker',
            default_branch: 'main',
            open_issues_count: 2,
            updated_at: '2026-12-23T08:00:00Z',
            pushed_at: '2026-12-23T08:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
          {
            id: 202,
            name: 'web-platform',
            full_name: 'acme-org/web-platform',
            private: true,
            description: 'Org Web App',
            html_url: 'https://github.com/acme-org/web-platform',
            default_branch: 'main',
            open_issues_count: 5,
            updated_at: '2026-12-23T07:00:00Z',
            pushed_at: '2026-12-23T07:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 2, login: 'acme-org', avatar_url: '', html_url: '', type: 'Organization' },
          },
        ]);
      }
      if (url.pathname.includes('/contents/.github/ISSUE_TEMPLATE')) {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    // 1. Arrive unauthenticated with 2 screenshots shared from Android Share Sheet
    await page.goto('./');
    await seedPendingShareInIndexedDb(page, {
      id: 'native-share-unauth-1',
      title: 'Android status bar screenshot',
      files: [
        { name: 'screenshot-1.png', base64: TINY_PNG_BASE64, type: 'image/png' },
        { name: 'screenshot-2.png', base64: TINY_PNG_BASE64, type: 'image/png' },
      ],
    });
    await page.reload();

    // Unauthenticated login screen announces queued shared files
    await expect(page.getByTestId('login-pending-share-banner')).toContainText('2 shared files queued');

    // 2. Sign in -> Share Receive modal pops up automatically!
    await page.getByLabel(/personal access token/i).fill('github_pat_e2e_share_token');
    await page.getByTestId('login-submit-button').click();

    const modal = page.getByTestId('share-receive-modal');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('share-preview-files').locator('li')).toHaveCount(2);

    // Desktop screenshot + WCAG 2.1 AA audit on Share Receive modal
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({
      path: resolve(screenshotDir, 'share-receive-desktop.png'),
      fullPage: true,
    });
    const desktopAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      desktopAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // Mobile 360x800 zero horizontal overflow & screenshot
    await page.setViewportSize({ width: 360, height: 800 });
    const noOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(noOverflow).toBe(true);
    await page.screenshot({
      path: resolve(screenshotDir, 'share-receive-mobile.png'),
      fullPage: false,
    });
    await page.setViewportSize({ width: 1280, height: 720 });

    // Remove second screenshot -> 1 remains
    await page.getByTestId('share-remove-file-1').click();
    await expect(page.getByTestId('share-preview-files').locator('li')).toHaveCount(1);

    // Switch repo to org repo & open in New Issue Composer
    await page.getByTestId('share-repo-select').selectOption('acme-org/web-platform');
    await page.getByTestId('share-open-composer-btn').click();

    await expect(page).toHaveURL(/#\/repos\/acme-org\/web-platform\/new\?draft=/);
    await expect(page.getByTestId('composer-title-input')).toHaveValue('Android status bar screenshot');
    await expect(page.locator('[data-testid^="editor-inline-image-"]')).toHaveCount(1);
    await expect(page.getByTestId('composer-attachments-list')).toContainText('screenshot-1.png');

    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('404 (Not Found)'));
    expect(unexpectedErrors).toEqual([]);
  });

  test('supports Add Comment (1-tap Post Comment Now), Append Body (1-tap Append & Save Now), and Open in Editor handoff', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let postedCommentBody = '';
    let currentIssueBody = 'Original issue body text.';
    let patchedIssueBody = '';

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
            description: 'Tracker',
            html_url: 'https://github.com/ddastoor/githubissuetracker',
            default_branch: 'main',
            open_issues_count: 1,
            updated_at: '2026-12-23T08:00:00Z',
            pushed_at: '2026-12-23T08:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues' && method === 'GET') {
        return fulfillGitHubJson(route, [
          {
            id: 1200,
            number: 12,
            title: 'Fix mobile header alignment',
            body: currentIssueBody,
            state: 'open',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/12',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [],
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-23T06:00:00Z',
            updated_at: '2026-12-23T07:00:00Z',
            closed_at: null,
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/12' && method === 'GET') {
        return fulfillGitHubJson(route, {
          id: 1200,
          number: 12,
          title: 'Fix mobile header alignment',
          body: currentIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/12',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: postedCommentBody ? 1 : 0,
          created_at: '2026-12-23T06:00:00Z',
          updated_at: '2026-12-23T07:30:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/12' && method === 'PATCH') {
        const data = req.postDataJSON() as { body?: string };
        patchedIssueBody = data.body ?? '';
        currentIssueBody = patchedIssueBody;
        return fulfillGitHubJson(route, {
          id: 1200,
          number: 12,
          title: 'Fix mobile header alignment',
          body: patchedIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/12',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: postedCommentBody ? 1 : 0,
          created_at: '2026-12-23T06:00:00Z',
          updated_at: '2026-12-23T08:10:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/12/comments' && method === 'POST') {
        const data = req.postDataJSON() as { body: string };
        postedCommentBody = data.body;
        return fulfillGitHubJson(
          route,
          {
            id: 901,
            body: postedCommentBody,
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/12#issuecomment-901',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            created_at: '2026-12-23T08:05:00Z',
            updated_at: '2026-12-23T08:05:00Z',
          },
          { status: 201 },
        );
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/ref/heads/issue-attachments') {
        return fulfillGitHubJson(route, {
          ref: 'refs/heads/issue-attachments',
          object: { sha: 'orphan-sha' },
        });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'GET') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'PUT') {
        const path = url.pathname.split('/contents/')[1];
        return fulfillGitHubJson(
          route,
          {
            content: {
              name: path.split('/').pop() || 'shot.png',
              path,
              sha: 'verified-sha',
              size: 120,
              type: 'file',
            },
            commit: { sha: 'commit-sha' },
          },
          { status: 201 },
        );
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();

    // Flow A: Add Comment -> 1-tap Post Comment Now
    await seedPendingShareInIndexedDb(page, {
      id: 'pwa-share-comment-1',
      files: [{ name: 'comment-shot.png', base64: TINY_PNG_BASE64, type: 'image/png' }],
    });
    await page.goto('./#/share-incoming?shareId=pwa-share-comment-1');

    await expect(page.getByTestId('share-receive-modal')).toBeVisible();
    await page.getByTestId('share-mode-comment').click();
    await expect(page.getByTestId('share-issue-option-12')).toBeVisible();
    await page.getByTestId('share-comment-note-input').fill('Captured on Pixel phone');
    await page.getByTestId('share-post-now-btn').click();

    await expect(page).toHaveURL(/#\/repos\/ddastoor\/githubissuetracker\/issues\/12/);
    await expect(page.getByTestId('share-receive-modal')).toHaveCount(0);
    expect(postedCommentBody).toContain('Captured on Pixel phone');
    expect(postedCommentBody).toContain(
      'https://github.com/ddastoor/githubissuetracker/blob/issue-attachments/',
    );

    // Flow B: Append to Issue Description -> 1-tap Append & Save Now
    await seedPendingShareInIndexedDb(page, {
      id: 'pwa-share-append-1',
      files: [{ name: 'body-shot.png', base64: TINY_PNG_BASE64, type: 'image/png' }],
    });
    await page.goto('./#/share-incoming?shareId=pwa-share-append-1');

    await expect(page.getByTestId('share-receive-modal')).toBeVisible();
    await page.getByTestId('share-mode-append-body').click();
    await expect(page.getByTestId('share-issue-option-12')).toBeVisible();
    await page.getByTestId('share-append-now-btn').click();

    await expect(page.getByTestId('share-receive-modal')).toHaveCount(0);
    expect(patchedIssueBody).toContain('Original issue body text.');
    expect(patchedIssueBody).toContain(
      'https://github.com/ddastoor/githubissuetracker/blob/issue-attachments/',
    );

    // Flow C: Append to Issue Description -> Open in Editor (hands off inline preview into Edit Issue!)
    await seedPendingShareInIndexedDb(page, {
      id: 'pwa-share-editor-1',
      files: [{ name: 'editor-shot.png', base64: TINY_PNG_BASE64, type: 'image/png' }],
    });
    await page.goto('./#/share-incoming?shareId=pwa-share-editor-1');

    await expect(page.getByTestId('share-receive-modal')).toBeVisible();
    await page.getByTestId('share-mode-append-body').click();
    await expect(page.getByTestId('share-issue-option-12')).toBeVisible();
    await page.getByTestId('share-open-editor-btn').click();

    await expect(page.getByTestId('edit-issue-form')).toBeVisible();
    await expect(page.getByTestId('edit-issue-attachments-list')).toContainText('editor-shot.png');
    await expect(page.locator('[data-testid^="editor-inline-image-"]')).toHaveCount(1);

    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('404 (Not Found)'));
    expect(unexpectedErrors).toEqual([]);
  });
});
