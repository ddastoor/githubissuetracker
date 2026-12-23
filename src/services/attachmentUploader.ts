import { GitHubApiError, type GitHubClient } from '../api/githubClient';
import type { AttachmentConfig } from '../config/constants';
import { blobToBase64, sanitizeFilename } from './imageOptimizer';

export interface AttachmentUploadTarget {
  owner: string;
  repo: string;
  branch: string;
}

export interface AttachmentUploadResult {
  url: string;
  markdown: string;
  path: string;
  sha: string;
  targetRepo: string;
  branch: string;
  deduplicated: boolean;
}

export function resolveAttachmentTarget(
  issueRepoFullName: string,
  config: AttachmentConfig,
): AttachmentUploadTarget {
  const branch = (config.branchName || 'issue-attachments').trim() || 'issue-attachments';

  if (config.mode === 'central-repo') {
    const central = config.centralRepo.trim();
    const parts = central.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new Error(
        'Central attachments repository is not configured. Enter "owner/repo" in Settings or switch back to the orphan-branch mode.',
      );
    }
    return { owner: parts[0], repo: parts[1], branch };
  }

  const parts = issueRepoFullName.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Select a valid repository before uploading attachments.');
  }
  return { owner: parts[0], repo: parts[1], branch };
}

export function buildAttachmentPath(
  filename: string,
  sha256: string,
  now = new Date(),
): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const shortHash = sha256.slice(0, 12);
  const safe = sanitizeFilename(filename);
  return `attachments/${year}/${month}/${shortHash}-${safe}`;
}

export function buildAttachmentMarkdown(params: {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  name: string;
  isImage: boolean;
}): { url: string; markdown: string } {
  const encodedPath = params.path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const encodedBranch = encodeURIComponent(params.branch);
  const baseUrl = `https://github.com/${encodeURIComponent(params.owner)}/${encodeURIComponent(params.repo)}/blob/${encodedBranch}/${encodedPath}`;
  const safeLabel = params.name.replace(/[[\]()]/g, '');

  if (params.isImage) {
    const url = `${baseUrl}?raw=true`;
    return { url, markdown: `![${safeLabel}](${url})` };
  }
  return { url: baseUrl, markdown: `[${safeLabel}](${baseUrl})` };
}

/**
 * Ensures the dedicated orphan attachment branch exists on the target repository.
 * Creates an orphan root commit (parents: []) so main branch history stays clean.
 */
export async function ensureAttachmentBranch(
  client: GitHubClient,
  target: AttachmentUploadTarget,
  signal?: AbortSignal,
): Promise<void> {
  try {
    await client.getRef(target.owner, target.repo, `heads/${target.branch}`, signal);
    return;
  } catch (err) {
    if (!(err instanceof GitHubApiError) || (err.status !== 404 && err.status !== 409)) {
      throw wrapAttachmentError(err, target);
    }
  }

  try {
    const blobRes = await client.createBlob(
      target.owner,
      target.repo,
      '# Issue Attachments\n\nManaged automatically by GitHub Issue Tracker for issue & comment screenshots.\n',
      'utf-8',
      signal,
    );
    const treeRes = await client.createTree(
      target.owner,
      target.repo,
      [{ path: 'README.md', mode: '100644', type: 'blob', sha: blobRes.data.sha }],
      signal,
    );
    const commitRes = await client.createCommit(
      target.owner,
      target.repo,
      `chore: initialize ${target.branch} orphan branch`,
      treeRes.data.sha,
      [],
      signal,
    );
    await client.createRef(
      target.owner,
      target.repo,
      `refs/heads/${target.branch}`,
      commitRes.data.sha,
      signal,
    );
  } catch (err) {
    // Handle brand-new empty repos where Git Data API returns 409
    if (err instanceof GitHubApiError && err.status === 409) {
      const readmeBase64 = btoa('# Issue Attachments\n');
      await client.putFileContent(
        target.owner,
        target.repo,
        'README.md',
        {
          message: `chore: initialize ${target.branch} branch`,
          content: readmeBase64,
          branch: target.branch,
        },
        signal,
      );
      return;
    }
    // Race condition: branch was just created elsewhere
    if (err instanceof GitHubApiError && err.status === 422) {
      try {
        await client.getRef(target.owner, target.repo, `heads/${target.branch}`, signal);
        return;
      } catch {
        // Fall through to wrapped error
      }
    }
    throw wrapAttachmentError(err, target);
  }
}

function wrapAttachmentError(err: unknown, target: AttachmentUploadTarget): Error {
  if (err instanceof GitHubApiError && (err.status === 403 || err.status === 404)) {
    return new Error(
      `Cannot upload attachments to ${target.owner}/${target.repo} (${err.status}). Ensure your PAT has "Contents: Read and write" permission on that repository, or configure a central attachments repository in Settings.`,
    );
  }
  if (err instanceof Error) return err;
  return new Error('Attachment upload failed due to an unexpected error.');
}

export async function uploadAttachmentToGitHub(
  client: GitHubClient,
  params: {
    issueRepoFullName: string;
    config: AttachmentConfig;
    blob: Blob;
    name: string;
    sha256: string;
    isImage: boolean;
    signal?: AbortSignal;
    onStage?: (stage: 'preparing-branch' | 'uploading' | 'verifying') => void;
  },
): Promise<AttachmentUploadResult> {
  const target = resolveAttachmentTarget(params.issueRepoFullName, params.config);
  params.onStage?.('preparing-branch');
  await ensureAttachmentBranch(client, target, params.signal);

  const path = buildAttachmentPath(params.name, params.sha256);

  // Idempotent duplicate check: reuse existing content-addressed asset if already uploaded
  try {
    const existing = await client.getContent(
      target.owner,
      target.repo,
      path,
      target.branch,
      params.signal,
    );
    if (!Array.isArray(existing.data) && existing.data.sha && existing.data.path) {
      const { url, markdown } = buildAttachmentMarkdown({
        owner: target.owner,
        repo: target.repo,
        branch: target.branch,
        path: existing.data.path,
        name: params.name,
        isImage: params.isImage,
      });
      return {
        url,
        markdown,
        path: existing.data.path,
        sha: existing.data.sha,
        targetRepo: `${target.owner}/${target.repo}`,
        branch: target.branch,
        deduplicated: true,
      };
    }
  } catch (err) {
    if (!(err instanceof GitHubApiError && err.status === 404)) {
      throw wrapAttachmentError(err, target);
    }
  }

  params.onStage?.('uploading');
  const base64Content = await blobToBase64(params.blob);

  try {
    const putRes = await client.putFileContent(
      target.owner,
      target.repo,
      path,
      {
        message: `chore(attachments): upload ${sanitizeFilename(params.name)}`,
        content: base64Content,
        branch: target.branch,
      },
      params.signal,
    );

    params.onStage?.('verifying');
    const uploadedPath = putRes.data?.content?.path;
    const uploadedSha = putRes.data?.content?.sha;
    if (!uploadedPath || !uploadedSha) {
      throw new Error('GitHub upload response did not confirm the stored attachment file.');
    }

    const { url, markdown } = buildAttachmentMarkdown({
      owner: target.owner,
      repo: target.repo,
      branch: target.branch,
      path: uploadedPath,
      name: params.name,
      isImage: params.isImage,
    });

    return {
      url,
      markdown,
      path: uploadedPath,
      sha: uploadedSha,
      targetRepo: `${target.owner}/${target.repo}`,
      branch: target.branch,
      deduplicated: false,
    };
  } catch (err) {
    throw wrapAttachmentError(err, target);
  }
}
