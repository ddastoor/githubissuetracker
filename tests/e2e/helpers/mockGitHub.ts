import type { Page, Route } from '@playwright/test';

export const GITHUB_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, X-GitHub-Api-Version, If-None-Match',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
  'Access-Control-Expose-Headers':
    'ETag, Link, Location, Retry-After, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Used, X-RateLimit-Resource, X-RateLimit-Reset, X-OAuth-Scopes, X-GitHub-SSO',
};

export async function fulfillGitHubJson(
  route: Route,
  body: unknown,
  opts: { status?: number; headers?: Record<string, string> } = {},
): Promise<void> {
  if (route.request().method() === 'OPTIONS') {
    await route.fulfill({
      status: 204,
      headers: GITHUB_CORS_HEADERS,
    });
    return;
  }
  await route.fulfill({
    status: opts.status ?? 200,
    contentType: 'application/json',
    headers: {
      ...GITHUB_CORS_HEADERS,
      'X-RateLimit-Limit': '5000',
      'X-RateLimit-Remaining': '4990',
      'X-RateLimit-Used': '10',
      'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 3600),
      'X-RateLimit-Resource': 'core',
      ...(opts.headers || {}),
    },
    body: body === null ? '' : JSON.stringify(body),
  });
}

export async function signInWithMockToken(page: Page, token = 'github_pat_e2e_token_12345'): Promise<void> {
  await page.goto('./');
  await page.getByLabel(/personal access token/i).fill(token);
  await page.getByTestId('login-submit-button').click();
}
