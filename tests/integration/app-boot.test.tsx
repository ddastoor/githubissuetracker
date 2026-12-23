import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { STORAGE_KEYS } from '../../src/config/constants';
import { APP_VERSION } from '../../src/config/version';
import { clearAllCache } from '../../src/services/storage/cacheService';

describe('authentication, repositories, and appearance integration', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/';
    await clearAllCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('authenticates, loads personal & org repos, favourites/sets default, changes Settings, and clears cache on logout', async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: string | URL) => {
        const url = String(input);
        if (url.endsWith('/user')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                id: 7,
                login: 'octodev',
                name: 'Octo Dev',
                avatar_url: '',
                html_url: 'https://github.com/octodev',
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.includes('/user/repos')) {
          return Promise.resolve(
            new Response(
              JSON.stringify([
                {
                  id: 10,
                  name: 'tracker',
                  full_name: 'octodev/tracker',
                  private: false,
                  description: 'Personal issue tracker',
                  html_url: 'https://github.com/octodev/tracker',
                  default_branch: 'main',
                  open_issues_count: 4,
                  updated_at: '2026-12-22T10:00:00Z',
                  pushed_at: '2026-12-22T10:00:00Z',
                  archived: false,
                  has_issues: true,
                  owner: { id: 7, login: 'octodev', avatar_url: '', html_url: '', type: 'User' },
                },
                {
                  id: 20,
                  name: 'platform-api',
                  full_name: 'acme-org/platform-api',
                  private: true,
                  description: 'Organization backend',
                  html_url: 'https://github.com/acme-org/platform-api',
                  default_branch: 'main',
                  open_issues_count: 12,
                  updated_at: '2026-12-21T10:00:00Z',
                  pushed_at: '2026-12-21T10:00:00Z',
                  archived: false,
                  has_issues: true,
                  owner: { id: 99, login: 'acme-org', avatar_url: '', html_url: '', type: 'Organization' },
                },
              ]),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        return Promise.resolve(new Response('[]', { status: 200 }));
      }),
    );

    render(<App />);

    expect(screen.getByRole('heading', { name: /sign in with github/i })).toBeInTheDocument();
    expect(screen.getByTestId('app-version')).toHaveTextContent(`v${APP_VERSION}`);

    await user.type(screen.getByLabelText(/personal access token/i), 'github_pat_test_123456789');
    await user.click(screen.getByTestId('login-submit-button'));

    await waitFor(() => {
      expect(screen.getByTestId('repo-card-octodev/tracker')).toBeInTheDocument();
      expect(screen.getByTestId('repo-card-acme-org/platform-api')).toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBe('github_pat_test_123456789');

    // Filter to org repos and verify personal repo is hidden
    await user.click(screen.getByTestId('repo-filter-organizations'));
    expect(screen.queryByTestId('repo-card-octodev/tracker')).not.toBeInTheDocument();
    expect(screen.getByTestId('repo-card-acme-org/platform-api')).toBeInTheDocument();

    // Mark favourite & default repo
    await user.click(screen.getByTestId('fav-repo-acme-org/platform-api'));
    await user.click(screen.getByTestId('default-repo-acme-org/platform-api'));
    expect(screen.getByTestId('default-badge-acme-org/platform-api')).toBeInTheDocument();

    // Navigate to Settings via nav link
    const settingsLinks = screen.getAllByRole('link', { name: /^settings$/i });
    await user.click(settingsLinks[0]);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^settings$/i })).toBeInTheDocument();
    });

    expect(screen.getByTestId('settings-app-version')).toHaveTextContent(APP_VERSION);

    await user.click(screen.getByTestId('theme-dark'));
    expect(document.documentElement.dataset.theme).toBe('dark');

    await user.click(screen.getByTestId('font-size-xlarge'));
    expect(document.documentElement.dataset.fontSize).toBe('xlarge');

    await user.click(screen.getByTestId('density-compact'));
    expect(document.documentElement.dataset.density).toBe('compact');

    await user.click(screen.getByTestId('persistence-persistent'));
    expect(window.localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBe('github_pat_test_123456789');
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBeNull();

    await user.click(screen.getByTestId('settings-logout-button'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /sign in with github/i })).toBeInTheDocument();
    });
    expect(window.localStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBeNull();
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBeNull();
  });
});
