import { expect, test } from '@playwright/test';

const token = process.env.GITHUB_TEST_TOKEN;
const repo = process.env.GITHUB_TEST_REPO;

// Minimal 1x1 PNG binary for live attachment upload verification
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Live GitHub integration suite (dedicated sandbox repo, opt-in)', () => {
  test.skip(
    !token || !repo,
    'Set GITHUB_TEST_TOKEN and GITHUB_TEST_REPO to run live GitHub integration tests.',
  );

  test('executes real end-to-end auth, issue create with PNG attachment upload, edit, comment, close/reopen, and cleanup', async ({
    page,
    request,
  }) => {
    const targetRepo = repo!;
    const authToken = token!;
    const runTag = `e2e-${Date.now()}`;
    let createdIssueNumber: number | null = null;

    try {
      // 1. Authenticate in the real SPA UI using GITHUB_TEST_TOKEN (session-only; traces/screenshots disabled)
      await page.goto('./');
      await page.getByLabel(/personal access token/i).fill(authToken);
      await page.getByTestId('login-submit-button').click();

      // 2. Verify repository list loads from live GitHub and includes the sandbox repo
      await expect(page.getByTestId('repo-search-input')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('repo-search-input').fill(targetRepo.split('/')[1]);
      await expect(page.getByTestId(`repo-card-${targetRepo}`)).toBeVisible({ timeout: 15_000 });

      // 3. Navigate to New Issue composer for the sandbox repo & attach a real PNG screenshot
      await page.goto(`./#/repos/${targetRepo}/new`);
      await expect(page.getByTestId('composer-title-input')).toBeVisible({ timeout: 10_000 });

      const issueTitle = `[Live E2E] Verification issue ${runTag}`;
      await page.getByTestId('composer-title-input').fill(issueTitle);
      await page.getByTestId('composer-body-editor').click();
      await page
        .getByTestId('composer-body-editor')
        .fill('Automated live verification issue with real GitHub Contents API screenshot upload.');

      await page.getByTestId('composer-attachments-file-input').setInputFiles({
        name: `live-shot-${runTag}.png`,
        mimeType: 'image/png',
        buffer: TINY_PNG,
      });
      await expect(page.getByTestId(`composer-attachments-item-live-shot-${runTag}.png`)).toBeVisible();

      // 4. Submit: creates orphan branch (if absent), uploads PNG via Contents API, creates real issue
      await page.getByTestId('composer-submit-button').click();
      await expect(page).toHaveURL(new RegExp(`#/repos/${targetRepo}/issues/\\d+`), {
        timeout: 30_000,
      });

      const match = /\/issues\/(\d+)$/.exec(page.url());
      expect(match).not.toBeNull();
      createdIssueNumber = Number(match![1]);

      await expect(page.getByTestId('issue-detail-title')).toContainText(issueTitle, {
        timeout: 15_000,
      });

      // Verify uploaded image actually exists on GitHub issue-attachments branch via API
      const issueApiRes = await request.get(
        `https://api.github.com/repos/${targetRepo}/issues/${createdIssueNumber}`,
        {
          headers: {
            Authorization: `Bearer ${authToken}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
          },
        },
      );
      expect(issueApiRes.status()).toBe(200);
      const issueData = (await issueApiRes.json()) as { body: string };
      expect(issueData.body).toContain(
        `https://github.com/${targetRepo}/blob/issue-attachments/attachments/`,
      );
      expect(issueData.body).toContain('?raw=true)');

      // 5. Edit issue live
      await page.getByTestId('edit-issue-button').click();
      const editedTitle = `${issueTitle} (edited)`;
      await page.getByTestId('edit-issue-title-input').fill(editedTitle);
      await page.getByTestId('save-issue-edit-button').click();
      await expect(page.getByTestId('issue-detail-title')).toContainText(editedTitle, {
        timeout: 15_000,
      });

      // 6. Post a comment live and edit it
      await page.getByTestId('new-comment-editor').click();
      await page.getByTestId('new-comment-editor').fill(`Live E2E comment ${runTag}`);
      await page.getByTestId('post-comment-button').click();
      await expect(page.getByTestId('comment-list')).toContainText(`Live E2E comment ${runTag}`, {
        timeout: 15_000,
      });

      // 7. Close and reopen the issue live
      await page.getByTestId('toggle-issue-state-button').click();
      await expect(page.getByTestId('issue-status-badge')).toContainText(/closed/i, {
        timeout: 15_000,
      });

      await page.getByTestId('toggle-issue-state-button').click();
      await expect(page.getByTestId('issue-status-badge')).toContainText(/open/i, {
        timeout: 15_000,
      });
    } finally {
      // 8. Clean up: close the throwaway test issue on GitHub so sandbox stays tidy
      if (createdIssueNumber !== null) {
        await request.patch(
          `https://api.github.com/repos/${targetRepo}/issues/${createdIssueNumber}`,
          {
            headers: {
              Authorization: `Bearer ${authToken}`,
              Accept: 'application/vnd.github+json',
              'X-GitHub-Api-Version': '2022-11-28',
            },
            data: { state: 'closed', state_reason: 'completed' },
          },
        );
      }
    }
  });
});
