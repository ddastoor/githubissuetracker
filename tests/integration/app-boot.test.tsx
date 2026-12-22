import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { STORAGE_KEYS } from '../../src/config/constants';
import { APP_VERSION } from '../../src/config/version';

describe('authentication and appearance integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.location.hash = '#/';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('signs in with a mocked PAT, updates theme/font/density in Settings, and signs out cleanly', async () => {
    const user = userEvent.setup();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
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
      ),
    );

    render(<App />);

    expect(screen.getByRole('heading', { name: /sign in with github/i })).toBeInTheDocument();
    expect(screen.getByTestId('app-version')).toHaveTextContent(`v${APP_VERSION}`);

    await user.type(screen.getByLabelText(/personal access token/i), 'github_pat_test_123456789');
    await user.click(screen.getByTestId('login-submit-button'));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /repositories/i })).toBeInTheDocument();
    });
    expect(window.sessionStorage.getItem(STORAGE_KEYS.AUTH_TOKEN)).toBe('github_pat_test_123456789');

    await user.click(screen.getByRole('link', { name: /open settings/i }));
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
