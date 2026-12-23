import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { fulfillGitHubJson } from './helpers/mockGitHub';

const screenshotDir = resolve(process.cwd(), 'test-results', 'screenshots');

const GOOGLE_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
};

interface MockDriveState {
  fileId: string | null;
  content: string | null;
  nextDrive401: boolean;
  deletedCount: number;
  uploadCount: number;
}

async function fulfillGoogleJson(
  route: Route,
  body: unknown,
  status = 200,
): Promise<void> {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({ status: 204, headers: GOOGLE_CORS_HEADERS });
    return;
  }
  await route.fulfill({
    status,
    contentType: status === 204 ? undefined : 'application/json',
    headers: GOOGLE_CORS_HEADERS,
    body: status === 204 ? '' : JSON.stringify(body),
  });
}

function extractMultipartJsonPayload(rawBody: string): string {
  // Multipart related body has two JSON parts: metadata first, vault JSON second
  const parts = rawBody.split(/\r?\n\r?\n/);
  if (parts.length < 3) return rawBody;
  const secondPartWithBoundary = parts.slice(2).join('\r\n\r\n');
  const boundaryIdx = secondPartWithBoundary.lastIndexOf('\r\n--');
  return boundaryIdx >= 0
    ? secondPartWithBoundary.slice(0, boundaryIdx).trim()
    : secondPartWithBoundary.trim();
}

async function installMockGis(
  page: Page,
  opts: { failSilentRenewal?: boolean; email?: string } = {},
): Promise<void> {
  await page.addInitScript(
    ({ failSilentRenewal }) => {
      const w = window as unknown as {
        __mockGoogleFailSilent?: boolean;
        google?: unknown;
      };
      w.__mockGoogleFailSilent = Boolean(failSilentRenewal);
      w.google = {
        accounts: {
          oauth2: {
            initTokenClient: (config: {
              callback: (resp: Record<string, unknown>) => void;
            }) => ({
              requestAccessToken: (req?: { prompt?: string }) => {
                if (req?.prompt === '' && w.__mockGoogleFailSilent) {
                  config.callback({ error: 'interaction_required' });
                  return;
                }
                config.callback({
                  access_token: 'ya29.mock_e2e_google_token',
                  expires_in: 3600,
                  scope:
                    'openid email profile https://www.googleapis.com/auth/drive.appdata',
                });
              },
            }),
            revoke: (_token: string, done?: () => void) => {
              done?.();
            },
          },
        },
      };
    },
    { failSilentRenewal: opts.failSilentRenewal ?? false },
  );
}

async function setupGoogleAndGitHubRoutes(
  page: Page,
  driveState: MockDriveState,
  email = 'developer@gmail.com',
): Promise<void> {
  await page.route('https://api.github.com/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/user') {
      return fulfillGitHubJson(route, {
        id: 1,
        login: 'ddastoor',
        name: 'Developer',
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
          updated_at: '2026-12-23T05:00:00Z',
          pushed_at: '2026-12-23T05:00:00Z',
          archived: false,
          has_issues: true,
          owner: { id: 1, login: 'ddastoor', avatar_url: '', html_url: '', type: 'User' },
        },
      ]);
    }
    return fulfillGitHubJson(route, []);
  });

  await page.route('https://www.googleapis.com/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') {
      return fulfillGoogleJson(route, null, 204);
    }

    if (url.pathname === '/oauth2/v3/userinfo') {
      return fulfillGoogleJson(route, {
        sub: 'google-sub-1001',
        email,
        name: 'Dev Account',
        picture: '',
      });
    }

    if (driveState.nextDrive401) {
      driveState.nextDrive401 = false;
      return fulfillGoogleJson(
        route,
        { error: { message: 'Invalid Credentials' } },
        401,
      );
    }

    // List files in appDataFolder
    if (url.pathname === '/drive/v3/files' && req.method() === 'GET') {
      const files = driveState.fileId
        ? [
            {
              id: driveState.fileId,
              name: 'githubissuetracker-vault-v1.json',
              modifiedTime: new Date().toISOString(),
              size: String(driveState.content?.length ?? 0),
            },
          ]
        : [];
      return fulfillGoogleJson(route, { files });
    }

    // Read vault content (?alt=media)
    if (
      url.pathname.startsWith('/drive/v3/files/') &&
      req.method() === 'GET' &&
      url.searchParams.get('alt') === 'media'
    ) {
      if (!driveState.content) {
        return fulfillGoogleJson(route, { error: { message: 'Not Found' } }, 404);
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: GOOGLE_CORS_HEADERS,
        body: driveState.content,
      });
      return;
    }

    // Delete vault file
    if (url.pathname.startsWith('/drive/v3/files/') && req.method() === 'DELETE') {
      driveState.fileId = null;
      driveState.content = null;
      driveState.deletedCount += 1;
      return fulfillGoogleJson(route, null, 204);
    }

    // Create vault file (POST multipart)
    if (url.pathname === '/upload/drive/v3/files' && req.method() === 'POST') {
      const body = req.postData() || '';
      driveState.fileId = 'drive-vault-file-1';
      driveState.content = extractMultipartJsonPayload(body);
      driveState.uploadCount += 1;
      return fulfillGoogleJson(route, {
        id: driveState.fileId,
        name: 'githubissuetracker-vault-v1.json',
        modifiedTime: new Date().toISOString(),
        size: String(driveState.content.length),
      });
    }

    // Update vault file (PATCH media)
    if (url.pathname.startsWith('/upload/drive/v3/files/') && req.method() === 'PATCH') {
      driveState.content = req.postData() || '';
      driveState.uploadCount += 1;
      return fulfillGoogleJson(route, {
        id: driveState.fileId || 'drive-vault-file-1',
        name: 'githubissuetracker-vault-v1.json',
        modifiedTime: new Date().toISOString(),
        size: String(driveState.content.length),
      });
    }

    return fulfillGoogleJson(route, {});
  });
}

test.describe('Google OAuth & Drive AppData Cloud Sync', () => {
  test('first-time Google sign-in saves PAT to Drive, restores on a fresh browser, supports AES-256-GCM encryption, handles 1-hour expiry, and supports explicit cloud deletion', async ({
    page,
    context,
  }) => {
    mkdirSync(screenshotDir, { recursive: true });

    const driveState: MockDriveState = {
      fileId: null,
      content: null,
      nextDrive401: false,
      deletedCount: 0,
      uploadCount: 0,
    };

    await installMockGis(page);
    await setupGoogleAndGitHubRoutes(page, driveState);

    // 1. Login page with Google Sign-In card visible
    await page.goto('./');
    await expect(page.getByTestId('google-signin-button')).toBeVisible();

    // Capture screenshot of Login page with Google Sign-In
    await page.screenshot({
      path: resolve(screenshotDir, 'login-google.png'),
      fullPage: true,
    });

    // Check WCAG 2.1 AA on updated Login page
    const loginAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      loginAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // Configure custom Client ID & start first-time Google Sign-In
    await page.getByTestId('google-client-id-toggle').click();
    await page
      .getByTestId('google-client-id-input')
      .fill('12345-mock-client.apps.googleusercontent.com');
    await page.getByTestId('google-client-id-save').click();

    // First-time user has no vault -> prompted for 1-time GitHub PAT onboarding
    await expect(page.getByTestId('google-pat-onboarding-banner')).toBeVisible();
    await expect(page.getByTestId('google-pat-onboarding-banner')).toContainText(
      'developer@gmail.com',
    );

    const secretPat = 'github_pat_CLOUD_SYNC_TEST_987654';
    await page.getByLabel(/personal access token/i).fill(secretPat);
    await page.getByTestId('login-submit-button').click();

    // Signed into GitHub & initial vault uploaded to Drive appDataFolder
    await expect(page.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await expect(page.getByTestId('sidebar-google-status')).toContainText('developer@gmail.com');
    expect(driveState.fileId).toBe('drive-vault-file-1');
    expect(driveState.content).toContain(secretPat);

    // Switch to Dark theme & Large font in Settings and verify Sync Now pushes updated settings
    await page.goto('./#/settings');
    await expect(page.getByTestId('settings-google-sync-card')).toBeVisible();
    await page.getByTestId('theme-dark').click();
    await page.getByTestId('font-size-large').click();
    await page.getByTestId('google-sync-now-button').click();

    await expect(page.getByTestId('google-sync-badge')).toHaveText('Synced');
    expect(driveState.content).toContain('"theme":"dark"');
    expect(driveState.content).toContain('"fontSize":"large"');

    // Capture Settings Google Sync screenshot & verify axe-core WCAG 2.1 AA in Dark mode
    await page.screenshot({
      path: resolve(screenshotDir, 'settings-google-sync.png'),
      fullPage: true,
    });
    const settingsAxe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      settingsAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);

    // 2. Enable optional AES-256-GCM Client-Side Vault Encryption
    await page.getByTestId('enable-encryption-toggle').click();
    await page.getByTestId('vault-passphrase-input').fill('my-strong-vault-pass');
    await page.getByTestId('vault-passphrase-confirm').fill('my-strong-vault-pass');
    await page.getByTestId('enable-encryption-submit').click();

    await expect(page.getByTestId('google-sync-badge')).toHaveText('Encrypted (AES-256-GCM)');
    // Verify uploaded Google Drive JSON has encrypted: true and ZERO plaintext PAT!
    expect(driveState.content).toContain('"encrypted":true');
    expect(driveState.content).toContain('"kdf":"PBKDF2-SHA-256"');
    expect(driveState.content).not.toContain(secretPat);

    // Close Device 1 tab before simulating Device 2 (fresh browser)
    await page.close();

    // 3. Open a completely fresh browser page (cleared local storage) -> restore via Google + Passphrase!
    const freshPage = await context.newPage();
    await installMockGis(freshPage, { failSilentRenewal: true });
    await setupGoogleAndGitHubRoutes(freshPage, driveState);

    // Clear all local state on freshPage while keeping only Client ID configured
    await freshPage.goto('./');
    await freshPage.evaluate(() => {
      window.localStorage.clear();
      window.sessionStorage.clear();
      window.localStorage.setItem(
        'git_google_client_id_override_v1',
        '12345-mock-client.apps.googleusercontent.com',
      );
    });
    await freshPage.reload();

    await expect(freshPage.getByTestId('google-signin-button')).toBeVisible();
    await freshPage.getByTestId('google-signin-button').click();

    // Prompts for Vault Passphrase!
    await expect(freshPage.getByTestId('vault-unlock-form')).toBeVisible();
    await freshPage.screenshot({
      path: resolve(screenshotDir, 'vault-unlock.png'),
      fullPage: true,
    });

    // Wrong passphrase shows error cleanly
    await freshPage.getByTestId('vault-unlock-input').fill('wrong-passphrase');
    await freshPage.getByTestId('vault-unlock-submit').click();
    await expect(freshPage.getByTestId('auth-error')).toContainText(/incorrect vault passphrase/i);

    // Correct passphrase decrypts & auto-signs into GitHub AND restores Dark theme + Large font!
    await freshPage.getByTestId('vault-unlock-input').fill('my-strong-vault-pass');
    await freshPage.getByTestId('vault-unlock-submit').click();

    await expect(freshPage.getByTestId('repo-card-ddastoor/githubissuetracker')).toBeVisible();
    await expect
      .poll(() => freshPage.evaluate(() => document.documentElement.dataset.theme))
      .toBe('dark');
    await expect
      .poll(() => freshPage.evaluate(() => document.documentElement.dataset.fontSize))
      .toBe('large');

    // 4. Simulate 1-hour Google token expiry (401 + silent renewal blocked)
    // User MUST stay logged into GitHub and see non-intrusive Reconnect Google Sync button!
    await freshPage.goto('./#/settings');
    driveState.nextDrive401 = true;
    // Trigger background auto-sync via a preference edit (non-interactive!)
    await freshPage.getByTestId('density-compact').click();
    await expect(freshPage.getByTestId('sidebar-reconnect-google')).toBeVisible({ timeout: 5000 });
    await expect(freshPage.getByTestId('settings-reconnect-google-button')).toBeVisible();
    // Still authenticated in GitHub!
    await expect(freshPage.getByText('@ddastoor')).toBeVisible();

    // Reconnect recovers seamlessly
    await freshPage.getByTestId('settings-reconnect-google-button').click();
    await expect(freshPage.getByTestId('google-sync-badge')).toHaveText('Encrypted (AES-256-GCM)');

    // 5. Explicit Delete Google Cloud Backup permanently deletes Drive file while keeping local session
    await freshPage.getByTestId('delete-cloud-backup-button').click();
    await expect(freshPage.getByTestId('delete-cloud-confirm-dialog')).toBeVisible();
    await freshPage.getByTestId('delete-cloud-confirm-button').click();

    await expect(freshPage.getByTestId('settings-status-message')).toContainText(
      /permanently deleted your cloud backup/i,
    );
    expect(driveState.deletedCount).toBe(1);
    expect(driveState.fileId).toBeNull();
    // Still logged into GitHub locally!
    await expect(freshPage.getByText('@ddastoor')).toBeVisible();

    await freshPage.close();
  });
});
