export interface ApkUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseUrl: string;
  apkDownloadUrl: string;
  apkName: string;
  publishedAt: string | null;
}

const SESSION_CACHE_KEY = 'gh_issue_tracker_apk_update_check';
const LATEST_RELEASE_API =
  'https://api.github.com/repos/ddastoor/githubissuetracker/releases/latest';

export function compareSemver(a: string, b: string): number {
  const cleanA = a.replace(/^v/i, '').split('-')[0].split('.').map(Number);
  const cleanB = b.replace(/^v/i, '').split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const va = Number.isFinite(cleanA[i]) ? cleanA[i] : 0;
    const vb = Number.isFinite(cleanB[i]) ? cleanB[i] : 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubLatestRelease {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export async function checkForApkUpdate(
  currentVersion: string,
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<ApkUpdateInfo | null> {
  if (!options?.force && typeof window !== 'undefined') {
    try {
      const cached = window.sessionStorage.getItem(SESSION_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as { checkedVersion: string; update: ApkUpdateInfo | null };
        if (parsed.checkedVersion === currentVersion) {
          return parsed.update;
        }
      }
    } catch {
      // Ignore storage failures
    }
  }

  let response: Response;
  try {
    response = await fetch(LATEST_RELEASE_API, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
      },
      signal: options?.signal,
    });
  } catch {
    return null;
  }

  if (!response.ok) return null;

  const data = (await response.json()) as GitHubLatestRelease;
  const tagName = (data.tag_name || '').trim();
  const latestVersion = tagName.replace(/^v/i, '');
  if (!latestVersion || compareSemver(latestVersion, currentVersion) <= 0) {
    saveSessionCache(currentVersion, null);
    return null;
  }

  const apkAsset = (data.assets || []).find(
    (asset) =>
      typeof asset.name === 'string' &&
      asset.name.toLowerCase().endsWith('.apk') &&
      typeof asset.browser_download_url === 'string',
  );

  const releaseUrl =
    data.html_url || `https://github.com/ddastoor/githubissuetracker/releases/tag/${tagName}`;

  const update: ApkUpdateInfo = {
    currentVersion,
    latestVersion,
    tagName,
    releaseUrl,
    apkDownloadUrl: apkAsset?.browser_download_url || releaseUrl,
    apkName: apkAsset?.name || `github-issue-tracker-${tagName}.apk`,
    publishedAt: data.published_at || null,
  };

  saveSessionCache(currentVersion, update);
  return update;
}

function saveSessionCache(checkedVersion: string, update: ApkUpdateInfo | null): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(
        SESSION_CACHE_KEY,
        JSON.stringify({ checkedVersion, update }),
      );
    }
  } catch {
    // Ignore
  }
}
