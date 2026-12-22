import { expect, test } from '@playwright/test';

const token = process.env.GITHUB_TEST_TOKEN;
const repo = process.env.GITHUB_TEST_REPO;

test.describe('Live GitHub integration suite (opt-in)', () => {
  test.skip(
    !token || !repo,
    'Set GITHUB_TEST_TOKEN and GITHUB_TEST_REPO to run live GitHub integration tests.',
  );

  test('validates live GitHub API connectivity against dedicated test repository', async ({
    request,
  }) => {
    const response = await request.get(`https://api.github.com/repos/${repo}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    expect(response.status()).toBe(200);
    const data = (await response.json()) as { full_name: string };
    expect(data.full_name.toLowerCase()).toBe(repo?.toLowerCase());
  });
});
