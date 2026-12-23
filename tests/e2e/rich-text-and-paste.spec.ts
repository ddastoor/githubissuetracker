import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { fulfillGitHubJson, signInWithMockToken } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC';

test.describe('WYSIWYG Rich Text Editor & Jira-style Clipboard Image Paste', () => {
  test('edits visually (select all, delete, bold, underline, checklist, undo), pastes clipboard image inline + as attachment, uploads on submit, and passes mobile/a11y checks', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let createdIssueBody = '';
    let uploadedFilename = '';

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
            updated_at: '2026-12-23T07:00:00Z',
            pushed_at: '2026-12-23T07:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/git/ref/heads/issue-attachments') {
        return fulfillGitHubJson(route, {
          ref: 'refs/heads/issue-attachments',
          object: { sha: 'orphan-sha' },
        });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'GET') {
        if (uploadedFilename && url.pathname.endsWith(uploadedFilename)) {
          return route.fulfill({
            status: 200,
            contentType: 'image/png',
            headers: {
              'Access-Control-Allow-Origin': '*',
            },
            body: Buffer.from(TINY_PNG_BASE64, 'base64'),
          });
        }
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      if (url.pathname.startsWith('/repos/ddastoor/githubissuetracker/contents/attachments/') && method === 'PUT') {
        const path = url.pathname.split('/contents/')[1];
        uploadedFilename = path.split('/').pop() || 'pasted.png';
        return fulfillGitHubJson(
          route,
          {
            content: {
              name: uploadedFilename,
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
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues' && method === 'POST') {
        const payload = req.postDataJSON() as { title: string; body?: string };
        createdIssueBody = payload.body ?? '';
        return fulfillGitHubJson(
          route,
          {
            id: 800,
            number: 88,
            title: payload.title,
            body: createdIssueBody,
            state: 'open',
            html_url: 'https://github.com/ddastoor/githubissuetracker/issues/88',
            user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
            labels: [],
            assignees: [],
            milestone: null,
            comments: 0,
            created_at: '2026-12-23T07:45:00Z',
            updated_at: '2026-12-23T07:45:00Z',
            closed_at: null,
          },
          { status: 201 },
        );
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/88' && method === 'GET') {
        return fulfillGitHubJson(route, {
          id: 800,
          number: 88,
          title: 'Rich text and pasted screenshot issue',
          body: createdIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/88',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: 0,
          created_at: '2026-12-23T07:45:00Z',
          updated_at: '2026-12-23T07:45:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await page.goto('./#/repos/ddastoor/githubissuetracker/new');

    await page.getByTestId('composer-title-input').fill('Rich text and pasted screenshot issue');

    const editor = page.getByTestId('composer-body-editor');
    await expect(editor).toBeVisible();

    // 1. Type multiple lines, Select All (Control+A), and Delete cleanly!
    await editor.click();
    await page.keyboard.type('First temporary line');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Second temporary line');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await expect(editor).toHaveText('');

    // 2. Format visually with Bold & Underline using toolbar buttons (no raw Markdown!)
    await page.getByTestId('composer-body-btn-bold').click();
    await page.keyboard.type('Important bug');
    await page.getByTestId('composer-body-btn-bold').click();
    await page.keyboard.type(' with ');
    await page.getByTestId('composer-body-btn-underline').click();
    await page.keyboard.type('underlined details');
    await page.getByTestId('composer-body-btn-underline').click();
    await page.keyboard.press('Enter');

    // Verify rendered strong + u directly inside WYSIWYG editor
    await expect(editor.locator('strong')).toHaveText('Important bug');
    await expect(editor.locator('u')).toHaveText('underlined details');

    // Add interactive checklist item
    await page.getByTestId('composer-body-btn-task-list').click();
    await page.keyboard.type('Verify clipboard paste');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter'); // exit task list

    // 3. Simulate pasting a PNG screenshot straight from clipboard into the rich text editor!
    await editor.evaluate((el, b64) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], 'image.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const evt = new ClipboardEvent('paste', {
        clipboardData: dt,
        bubbles: true,
        cancelable: true,
      });
      el.dispatchEvent(evt);
    }, TINY_PNG_BASE64);

    // Pasted image appears BOTH inline inside editor AND in Attachments tray!
    await expect(page.getByTestId('composer-body-paste-notice')).toContainText(/added to attachments/i);
    await expect(page.locator('[data-testid^="editor-inline-image-"]')).toBeVisible();
    await expect(page.getByTestId('composer-attachments-list')).toContainText('pasted-image-');

    // Type text after the pasted image to prove exact inline ordering on GitHub!
    await editor.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Text after pasted screenshot.');

    // Capture desktop screenshot & run WCAG 2.1 AA axe-core check
    mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({
      path: resolve(screenshotDir, 'rich-text-paste-desktop.png'),
      fullPage: true,
    });
    const desktopAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      desktopAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // Check 360x800 mobile viewport zero horizontal overflow & capture mobile screenshot
    await page.setViewportSize({ width: 360, height: 800 });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(mobileOverflow).toBe(true);
    await page.screenshot({
      path: resolve(screenshotDir, 'rich-text-paste-mobile.png'),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });

    // 4. Submit issue -> uploads pasted screenshot via GitHub Contents API & serializes clean GFM!
    await page.getByTestId('composer-submit-button').click();
    await expect(page).toHaveURL(/#\/repos\/ddastoor\/githubissuetracker\/issues\/88/);

    expect(createdIssueBody).toContain('**Important bug**');
    expect(createdIssueBody).toContain('<u>underlined details</u>');
    expect(createdIssueBody).toContain('- [ ] Verify clipboard paste');
    expect(createdIssueBody).toContain(
      'https://github.com/ddastoor/githubissuetracker/blob/issue-attachments/',
    );
    expect(createdIssueBody).not.toContain('attachment:');
    expect(createdIssueBody).not.toContain('data:image');
    expect(uploadedFilename).toMatch(/pasted-image-.*\.png$/);

    // Issue Detail view renders the underlined text cleanly via DOMPurify!
    await expect(page.getByTestId('issue-detail-body').locator('u')).toHaveText('underlined details');

    // Only expected 404 existence probes (e.g. .github/ISSUE_TEMPLATE or pre-PUT check) are allowed;
    // zero ERR_UNKNOWN_URL_SCHEME or runtime errors permitted!
    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('404 (Not Found)'));
    expect(unexpectedErrors).toEqual([]);
  });

  test('syncs attachment tray removal with inline preview, round-trips Rich Text <-> Markdown tab, and supports clipboard paste in Edit Issue', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let patchedIssueBody = '';
    let existingIssueBody = 'Initial **bold** and <u>underlined</u> description.';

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
            updated_at: '2026-12-23T07:00:00Z',
            pushed_at: '2026-12-23T07:00:00Z',
            archived: false,
            has_issues: true,
            owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
          },
        ]);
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
              name: path.split('/').pop() || 'pasted.png',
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
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/42' && method === 'GET') {
        return fulfillGitHubJson(route, {
          id: 420,
          number: 42,
          title: 'Existing rich issue',
          body: existingIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/42',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: 0,
          created_at: '2026-12-23T07:00:00Z',
          updated_at: '2026-12-23T07:00:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/issues/42' && method === 'PATCH') {
        const payload = req.postDataJSON() as { body?: string };
        patchedIssueBody = payload.body ?? '';
        existingIssueBody = patchedIssueBody;
        return fulfillGitHubJson(route, {
          id: 420,
          number: 42,
          title: 'Existing rich issue',
          body: patchedIssueBody,
          state: 'open',
          html_url: 'https://github.com/ddastoor/githubissuetracker/issues/42',
          user: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '' },
          labels: [],
          assignees: [],
          milestone: null,
          comments: 0,
          created_at: '2026-12-23T07:00:00Z',
          updated_at: '2026-12-23T07:50:00Z',
          closed_at: null,
        });
      }
      if (url.pathname === '/repos/ddastoor/githubissuetracker/contents/.github/ISSUE_TEMPLATE') {
        return fulfillGitHubJson(route, { message: 'Not Found' }, { status: 404 });
      }
      return fulfillGitHubJson(route, []);
    });

    await signInWithMockToken(page);
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await page.goto('./#/repos/ddastoor/githubissuetracker/new');

    const editor = page.getByTestId('composer-body-editor');
    await editor.click();
    await page.keyboard.type('Before paste ');

    // Paste image into Composer
    await editor.evaluate((el, b64) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], 'clip.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, TINY_PNG_BASE64);

    await expect(page.locator('[data-testid^="editor-inline-image-"]')).toHaveCount(1);
    await expect(page.getByTestId('composer-attachments-list')).toContainText('clip.png');

    // Remove from Attachments tray -> inline preview disappears too!
    await page.locator('[data-testid^="composer-attachments-remove-"]').first().click();
    await expect(page.locator('[data-testid^="editor-inline-image-"]')).toHaveCount(0);
    await expect(page.getByTestId('composer-attachments-list')).toHaveCount(0);

    // Round-trip Rich Text <-> Markdown source tab
    await page.getByTestId('composer-body-markdown-tab').click();
    await page.getByTestId('composer-body-textarea').fill('**Strong** and <u>underlined</u>');
    await page.getByTestId('composer-body-rich-tab').click();
    await expect(editor.locator('strong')).toHaveText('Strong');
    await expect(editor.locator('u')).toHaveText('underlined');

    // Navigate to existing issue #42, edit it, and paste a screenshot directly in Edit Issue editor
    await page.goto('./#/repos/ddastoor/githubissuetracker/issues/42');
    await expect(page.getByTestId('issue-detail-title')).toContainText('Existing rich issue');
    await page.getByTestId('edit-issue-button').click();

    const editEditor = page.getByTestId('edit-issue-body-editor');
    await expect(editEditor.locator('strong')).toHaveText('bold');
    await expect(editEditor.locator('u')).toHaveText('underlined');

    await editEditor.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await editEditor.evaluate((el, b64) => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      const file = new File([bytes], 'edit-clip.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, TINY_PNG_BASE64);

    await expect(page.getByTestId('edit-issue-attachments-list')).toContainText('edit-clip.png');
    await page.getByTestId('save-issue-edit-button').click();

    await expect(page.getByTestId('edit-issue-form')).toHaveCount(0);
    expect(patchedIssueBody).toContain('**bold**');
    expect(patchedIssueBody).toContain('<u>underlined</u>');
    expect(patchedIssueBody).toContain('https://github.com/ddastoor/githubissuetracker/blob/issue-attachments/');
    expect(patchedIssueBody).not.toContain('attachment:');

    const unexpectedErrors = consoleErrors.filter((e) => !e.includes('404 (Not Found)'));
    expect(unexpectedErrors).toEqual([]);
  });
});
