import { GITHUB_API_BASE, GITHUB_API_VERSION } from '../config/constants';
import type {
  CreateIssuePayload,
  GitHubComment,
  GitHubContentItem,
  GitHubIssue,
  GitHubIssueType,
  GitHubLabel,
  GitHubMilestone,
  GitHubRepository,
  GitHubUser,
  ListIssuesParams,
  ListUserIssuesParams,
  PaginationInfo,
  RateLimitInfo,
  UpdateIssuePayload,
  UserIssuesFilter,
} from './types';

export type GitHubErrorCode =
  | 'unauthorized'
  | 'rate_limited'
  | 'sso_required'
  | 'forbidden'
  | 'not_found'
  | 'validation'
  | 'conflict'
  | 'server'
  | 'network'
  | 'unknown';

export class GitHubApiError extends Error {
  readonly code: GitHubErrorCode;
  readonly status: number;
  readonly retryAfterSeconds?: number;
  readonly rateLimitResetAt?: number;

  constructor(
    code: GitHubErrorCode,
    message: string,
    status: number,
    meta?: { retryAfterSeconds?: number; rateLimitResetAt?: number },
  ) {
    super(message);
    this.name = 'GitHubApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = meta?.retryAfterSeconds;
    this.rateLimitResetAt = meta?.rateLimitResetAt;
  }
}

export interface GitHubResponse<T> {
  data: T;
  etag: string | null;
  pagination: PaginationInfo | null;
  rateLimit: RateLimitInfo | null;
  notModified: boolean;
}

export function parseLinkHeader(
  linkHeader: string | null,
  currentPage: number,
  perPage: number,
): PaginationInfo {
  const links: Record<string, number> = {};
  if (linkHeader) {
    const parts = linkHeader.split(',');
    for (const part of parts) {
      const match = /<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="([^"]+)"/.exec(part.trim());
      if (match) {
        links[match[2]] = Number(match[1]);
      }
    }
  }
  return {
    page: currentPage,
    perPage,
    hasNext: typeof links.next === 'number',
    hasPrev: typeof links.prev === 'number' || currentPage > 1,
    nextPage: links.next ?? null,
    prevPage: links.prev ?? (currentPage > 1 ? currentPage - 1 : null),
    lastPage: links.last ?? null,
  };
}

export function parseRateLimitHeaders(headers: Headers): RateLimitInfo | null {
  const limitRaw = headers.get('X-RateLimit-Limit');
  const remainingRaw = headers.get('X-RateLimit-Remaining');
  const resetRaw = headers.get('X-RateLimit-Reset');
  if (limitRaw === null || remainingRaw === null || resetRaw === null) return null;
  const limit = Number(limitRaw);
  const remaining = Number(remainingRaw);
  const resetSec = Number(resetRaw);
  if (!Number.isFinite(limit) || !Number.isFinite(remaining) || !Number.isFinite(resetSec)) {
    return null;
  }
  return {
    limit,
    remaining,
    used: Number(headers.get('X-RateLimit-Used') || 0),
    resetAt: resetSec * 1000,
    resource: headers.get('X-RateLimit-Resource') || 'core',
  };
}

function formatResetTime(resetAtMs?: number): string {
  if (!resetAtMs) return 'shortly';
  const diffMin = Math.max(1, Math.ceil((resetAtMs - Date.now()) / 60_000));
  if (diffMin <= 60) return `in about ${diffMin} minute${diffMin === 1 ? '' : 's'}`;
  return `at ${new Date(resetAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export interface GitHubClientOptions {
  token: string;
  baseUrl?: string;
  onRateLimit?: (info: RateLimitInfo) => void;
  onUnauthorized?: (reason: string) => void;
}

export class GitHubClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly onRateLimit?: (info: RateLimitInfo) => void;
  private readonly onUnauthorized?: (reason: string) => void;

  constructor(options: GitHubClientOptions) {
    this.token = options.token;
    this.baseUrl = (options.baseUrl || GITHUB_API_BASE).replace(/\/$/, '');
    this.onRateLimit = options.onRateLimit;
    this.onUnauthorized = options.onUnauthorized;
  }

  private async request<T>(
    path: string,
    opts: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      body?: unknown;
      signal?: AbortSignal;
      etag?: string;
      accept?: string;
      page?: number;
      perPage?: number;
    } = {},
  ): Promise<GitHubResponse<T>> {
    const headers: Record<string, string> = {
      Accept: opts.accept || 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
    };
    if (opts.etag) {
      headers['If-None-Match'] = opts.etag;
    }
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: opts.method || 'GET',
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      throw new GitHubApiError(
        'network',
        'Could not reach GitHub. Check your internet connection and try again.',
        0,
      );
    }

    const rateLimit = parseRateLimitHeaders(response.headers);
    if (rateLimit && this.onRateLimit) {
      this.onRateLimit(rateLimit);
    }

    const etag = response.headers.get('ETag');
    const pagination =
      opts.page !== undefined && opts.perPage !== undefined
        ? parseLinkHeader(response.headers.get('Link'), opts.page, opts.perPage)
        : null;

    if (response.status === 304) {
      return {
        data: null as T,
        etag,
        pagination,
        rateLimit,
        notModified: true,
      };
    }

    if (!response.ok) {
      throw await this.buildError(response, rateLimit);
    }

    if (response.status === 204) {
      return {
        data: undefined as T,
        etag,
        pagination,
        rateLimit,
        notModified: false,
      };
    }

    const data = (await response.json()) as T;
    return {
      data,
      etag,
      pagination,
      rateLimit,
      notModified: false,
    };
  }

  private async buildError(
    response: Response,
    rateLimit: RateLimitInfo | null,
  ): Promise<GitHubApiError> {
    let apiMessage = '';
    let fieldErrors = '';
    try {
      const payload = (await response.json()) as {
        message?: string;
        errors?: Array<{ message?: string; field?: string; code?: string }>;
      };
      if (typeof payload.message === 'string') {
        apiMessage = payload.message;
      }
      if (Array.isArray(payload.errors) && payload.errors.length > 0) {
        fieldErrors = payload.errors
          .map((e) => e.message || [e.field, e.code].filter(Boolean).join(' '))
          .filter(Boolean)
          .join('; ');
      }
    } catch {
      // Non-JSON response body
    }

    const status = response.status;

    if (status === 401) {
      const msg =
        'Your GitHub token is invalid, expired, or has been revoked. Please sign in again.';
      this.onUnauthorized?.(msg);
      return new GitHubApiError('unauthorized', msg, 401);
    }

    if (status === 403 || status === 429) {
      const ssoHeader = response.headers.get('X-GitHub-SSO');
      if (ssoHeader) {
        return new GitHubApiError(
          'sso_required',
          'This organization requires SAML SSO authorization for your token.',
          status,
        );
      }
      const retryAfterRaw = response.headers.get('Retry-After');
      const retryAfterSeconds = retryAfterRaw ? Number(retryAfterRaw) : undefined;
      if (status === 429 || rateLimit?.remaining === 0 || /rate limit/i.test(apiMessage)) {
        return new GitHubApiError(
          'rate_limited',
          `GitHub API rate limit reached. Limit resets ${formatResetTime(rateLimit?.resetAt)}.`,
          status,
          { retryAfterSeconds, rateLimitResetAt: rateLimit?.resetAt },
        );
      }
      return new GitHubApiError(
        'forbidden',
        apiMessage
          ? `Permission denied by GitHub: ${apiMessage}`
          : 'You do not have permission to perform this action. Check your token scopes.',
        status,
      );
    }

    if (status === 404) {
      return new GitHubApiError(
        'not_found',
        'Repository, issue, or resource was not found — it may have been deleted or your token lacks access.',
        404,
      );
    }

    if (status === 409) {
      return new GitHubApiError(
        'conflict',
        apiMessage
          ? `GitHub reported a conflict: ${apiMessage}`
          : 'Conflict detected while updating GitHub. Refresh and try again.',
        409,
      );
    }

    if (status === 422) {
      const detail = fieldErrors || apiMessage || 'Please check the submitted fields.';
      return new GitHubApiError('validation', `GitHub rejected the request: ${detail}`, 422);
    }

    if (status >= 500) {
      return new GitHubApiError(
        'server',
        `GitHub is experiencing a temporary server error (${status}). Please try again shortly.`,
        status,
      );
    }

    return new GitHubApiError(
      'unknown',
      apiMessage || `Unexpected GitHub API response (${status}).`,
      status,
    );
  }

  async getCurrentUser(signal?: AbortSignal): Promise<GitHubResponse<GitHubUser>> {
    return this.request<GitHubUser>('/user', { signal });
  }

  async listRepositoriesPage(
    opts: {
      page?: number;
      perPage?: number;
      etag?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<GitHubResponse<GitHubRepository[]>> {
    const page = opts.page ?? 1;
    const perPage = opts.perPage ?? 100;
    const params = new URLSearchParams({
      affiliation: 'owner,collaborator,organization_member',
      sort: 'updated',
      direction: 'desc',
      per_page: String(perPage),
      page: String(page),
    });
    return this.request<GitHubRepository[]>(`/user/repos?${params.toString()}`, {
      etag: opts.etag,
      signal: opts.signal,
      page,
      perPage,
    });
  }

  async listAllRepositories(
    opts: {
      signal?: AbortSignal;
      maxPages?: number;
    } = {},
  ): Promise<{ repositories: GitHubRepository[]; rateLimit: RateLimitInfo | null }> {
    const maxPages = opts.maxPages ?? 15;
    const all: GitHubRepository[] = [];
    const seen = new Set<number>();
    let page = 1;
    let latestRateLimit: RateLimitInfo | null = null;

    while (page <= maxPages) {
      const res = await this.listRepositoriesPage({
        page,
        perPage: 100,
        signal: opts.signal,
      });
      latestRateLimit = res.rateLimit ?? latestRateLimit;
      for (const repo of res.data) {
        if (!seen.has(repo.id)) {
          seen.add(repo.id);
          all.push(repo);
        }
      }
      if (!res.pagination?.hasNext || res.data.length === 0) {
        break;
      }
      page = res.pagination.nextPage ?? page + 1;
    }

    return { repositories: all, rateLimit: latestRateLimit };
  }

  async getRepository(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubRepository>> {
    return this.request<GitHubRepository>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
      { signal },
    );
  }

  async listUserIssues(
    params: ListUserIssuesParams = {},
  ): Promise<GitHubResponse<GitHubIssue[]>> {
    const page = params.page ?? 1;
    const perPage = params.perPage ?? 30;
    const query = new URLSearchParams({
      filter: params.filter ?? 'all',
      state: params.state ?? 'open',
      sort: params.sort ?? 'updated',
      direction: params.direction ?? 'desc',
      per_page: String(perPage),
      page: String(page),
    });
    if (params.labels && params.labels.length > 0) {
      query.set('labels', params.labels.join(','));
    }

    const res = await this.request<GitHubIssue[]>(`/issues?${query.toString()}`, {
      etag: params.etag,
      signal: params.signal,
      page,
      perPage,
    });

    if (res.notModified) return res;

    return {
      ...res,
      data: res.data.filter((item) => !item.pull_request),
    };
  }

  async searchUserIssues(params: {
    query?: string;
    filter?: UserIssuesFilter;
    state?: 'open' | 'closed' | 'all';
    labels?: string[];
    sort?: 'created' | 'updated';
    direction?: 'asc' | 'desc';
    page?: number;
    perPage?: number;
    signal?: AbortSignal;
  }): Promise<GitHubResponse<{ items: GitHubIssue[]; totalCount: number }>> {
    const page = params.page ?? 1;
    const perPage = params.perPage ?? 30;
    const qualifiers = ['is:issue'];

    const scope = params.filter ?? 'all';
    if (scope === 'created') qualifiers.push('author:@me');
    else if (scope === 'assigned') qualifiers.push('assignee:@me');
    else if (scope === 'mentioned') qualifiers.push('mentions:@me');
    else qualifiers.push('involves:@me');

    if (params.state && params.state !== 'all') {
      qualifiers.push(`is:${params.state}`);
    }
    if (params.labels) {
      for (const label of params.labels) {
        const escaped = label.includes(' ') ? `"${label.replace(/"/g, '')}"` : label;
        qualifiers.push(`label:${escaped}`);
      }
    }
    const cleanQuery = (params.query ?? '').trim();
    if (cleanQuery) {
      qualifiers.push(cleanQuery);
    }

    const searchParams = new URLSearchParams({
      q: qualifiers.join(' '),
      sort: params.sort ?? 'updated',
      order: params.direction ?? 'desc',
      per_page: String(perPage),
      page: String(page),
    });

    const res = await this.request<{ total_count: number; items: GitHubIssue[] }>(
      `/search/issues?${searchParams.toString()}`,
      { signal: params.signal, page, perPage },
    );

    return {
      ...res,
      data: {
        totalCount: res.data.total_count,
        items: res.data.items.filter((item) => !item.pull_request),
      },
    };
  }

  async listIssues(
    owner: string,
    repo: string,
    params: ListIssuesParams = {},
  ): Promise<GitHubResponse<GitHubIssue[]>> {
    const page = params.page ?? 1;
    const perPage = params.perPage ?? 30;
    const query = new URLSearchParams({
      state: params.state ?? 'open',
      sort: params.sort ?? 'updated',
      direction: params.direction ?? 'desc',
      per_page: String(perPage),
      page: String(page),
    });
    if (params.labels && params.labels.length > 0) {
      query.set('labels', params.labels.join(','));
    }
    if (params.assignee) {
      query.set('assignee', params.assignee);
    }
    if (params.type) {
      query.set('type', params.type);
    }

    const res = await this.request<GitHubIssue[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues?${query.toString()}`,
      {
        etag: params.etag,
        signal: params.signal,
        page,
        perPage,
      },
    );

    if (res.notModified) return res;

    return {
      ...res,
      data: res.data.filter((item) => !item.pull_request),
    };
  }

  async searchIssues(
    owner: string,
    repo: string,
    params: {
      query: string;
      state?: 'open' | 'closed' | 'all';
      labels?: string[];
      assignee?: string;
      type?: string;
      sort?: 'created' | 'updated';
      direction?: 'asc' | 'desc';
      page?: number;
      perPage?: number;
      signal?: AbortSignal;
    },
  ): Promise<GitHubResponse<{ items: GitHubIssue[]; totalCount: number }>> {
    const page = params.page ?? 1;
    const perPage = params.perPage ?? 30;
    const qualifiers = [`repo:${owner}/${repo}`, 'is:issue'];
    if (params.state && params.state !== 'all') {
      qualifiers.push(`is:${params.state}`);
    }
    if (params.assignee) {
      qualifiers.push(`assignee:${params.assignee}`);
    }
    if (params.type) {
      const escapedType = params.type.includes(' ')
        ? `"${params.type.replace(/"/g, '')}"`
        : params.type;
      qualifiers.push(`type:${escapedType}`);
    }
    if (params.labels) {
      for (const label of params.labels) {
        const escaped = label.includes(' ') ? `"${label.replace(/"/g, '')}"` : label;
        qualifiers.push(`label:${escaped}`);
      }
    }
    const cleanQuery = params.query.trim();
    if (cleanQuery) {
      qualifiers.push(cleanQuery);
    }

    const searchParams = new URLSearchParams({
      q: qualifiers.join(' '),
      sort: params.sort ?? 'updated',
      order: params.direction ?? 'desc',
      per_page: String(perPage),
      page: String(page),
    });

    const res = await this.request<{ total_count: number; items: GitHubIssue[] }>(
      `/search/issues?${searchParams.toString()}`,
      { signal: params.signal, page, perPage },
    );

    return {
      ...res,
      data: {
        totalCount: res.data.total_count,
        items: res.data.items.filter((item) => !item.pull_request),
      },
    };
  }

  async getIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubIssue>> {
    return this.request<GitHubIssue>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`,
      { signal },
    );
  }

  async createIssue(
    owner: string,
    repo: string,
    payload: CreateIssuePayload,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubIssue>> {
    return this.request<GitHubIssue>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues`,
      { method: 'POST', body: payload, signal },
    );
  }

  async updateIssue(
    owner: string,
    repo: string,
    issueNumber: number,
    payload: UpdateIssuePayload,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubIssue>> {
    return this.request<GitHubIssue>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}`,
      { method: 'PATCH', body: payload, signal },
    );
  }

  async listComments(
    owner: string,
    repo: string,
    issueNumber: number,
    page = 1,
    perPage = 100,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubComment[]>> {
    const query = new URLSearchParams({
      page: String(page),
      per_page: String(perPage),
    });
    return this.request<GitHubComment[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}/comments?${query.toString()}`,
      { page, perPage, signal },
    );
  }

  async createComment(
    owner: string,
    repo: string,
    issueNumber: number,
    body: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubComment>> {
    return this.request<GitHubComment>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/${issueNumber}/comments`,
      { method: 'POST', body: { body }, signal },
    );
  }

  async updateComment(
    owner: string,
    repo: string,
    commentId: number,
    body: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubComment>> {
    return this.request<GitHubComment>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issues/comments/${commentId}`,
      { method: 'PATCH', body: { body }, signal },
    );
  }

  async listLabels(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubLabel[]>> {
    return this.request<GitHubLabel[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/labels?per_page=100`,
      { signal },
    );
  }

  async ensureLabelExists(
    owner: string,
    repo: string,
    label: { name: string; color: string; description?: string },
    signal?: AbortSignal,
  ): Promise<void> {
    try {
      await this.request<GitHubLabel>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/labels`,
        {
          method: 'POST',
          body: {
            name: label.name,
            color: label.color.replace(/^#/, ''),
            description: label.description,
          },
          signal,
        },
      );
    } catch (err) {
      // 422 "already_exists" means the label is already present — treat as idempotent success
      if (err instanceof GitHubApiError && err.status === 422) {
        return;
      }
      throw err;
    }
  }

  async listAssignees(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubUser[]>> {
    return this.request<GitHubUser[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/assignees?per_page=100`,
      { signal },
    );
  }

  async listMilestones(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubMilestone[]>> {
    return this.request<GitHubMilestone[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/milestones?state=open&per_page=100`,
      { signal },
    );
  }

  async listRepoIssueTypes(
    owner: string,
    repo: string,
    signal?: AbortSignal,
  ): Promise<GitHubIssueType[]> {
    try {
      const res = await this.request<GitHubIssueType[]>(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/issue-types`,
        { signal },
      );
      return Array.isArray(res.data) ? res.data.filter((t) => t.is_enabled !== false) : [];
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 403)) {
        return [];
      }
      throw err;
    }
  }

  async listOrgIssueTypes(org: string, signal?: AbortSignal): Promise<GitHubIssueType[]> {
    try {
      const res = await this.request<GitHubIssueType[]>(
        `/orgs/${encodeURIComponent(org)}/issue-types`,
        { signal },
      );
      return res.data.filter((t) => t.is_enabled !== false);
    } catch (err) {
      if (err instanceof GitHubApiError && (err.status === 404 || err.status === 403)) {
        return [];
      }
      throw err;
    }
  }

  async getContent(
    owner: string,
    repo: string,
    path: string,
    ref?: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<GitHubContentItem | GitHubContentItem[]>> {
    const encodedPath = path
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    return this.request<GitHubContentItem | GitHubContentItem[]>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${query}`,
      { signal },
    );
  }

  async getRawContentBlob(
    owner: string,
    repo: string,
    path: string,
    ref?: string,
    signal?: AbortSignal,
  ): Promise<Blob> {
    const encodedPath = path
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const response = await fetch(
      `${this.baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}${query}`,
      {
        headers: {
          Accept: 'application/vnd.github.raw+json',
          Authorization: `Bearer ${this.token}`,
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
        },
        signal,
      },
    );
    if (!response.ok) {
      throw await this.buildError(response, parseRateLimitHeaders(response.headers));
    }
    return response.blob();
  }

  async putFileContent(
    owner: string,
    repo: string,
    path: string,
    payload: { message: string; content: string; branch: string; sha?: string },
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ content: GitHubContentItem; commit: { sha: string } }>> {
    const encodedPath = path
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return this.request<{ content: GitHubContentItem; commit: { sha: string } }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodedPath}`,
      { method: 'PUT', body: payload, signal },
    );
  }

  async getRef(
    owner: string,
    repo: string,
    ref: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ ref: string; object: { sha: string } }>> {
    return this.request<{ ref: string; object: { sha: string } }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/ref/${ref}`,
      { signal },
    );
  }

  async createBlob(
    owner: string,
    repo: string,
    content: string,
    encoding: 'utf-8' | 'base64' = 'utf-8',
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ sha: string }>> {
    return this.request<{ sha: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/blobs`,
      { method: 'POST', body: { content, encoding }, signal },
    );
  }

  async createTree(
    owner: string,
    repo: string,
    tree: Array<{ path: string; mode: '100644'; type: 'blob'; sha: string }>,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ sha: string }>> {
    return this.request<{ sha: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees`,
      { method: 'POST', body: { tree }, signal },
    );
  }

  async createCommit(
    owner: string,
    repo: string,
    message: string,
    treeSha: string,
    parents: string[] = [],
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ sha: string }>> {
    return this.request<{ sha: string }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/commits`,
      { method: 'POST', body: { message, tree: treeSha, parents }, signal },
    );
  }

  async createRef(
    owner: string,
    repo: string,
    ref: string,
    sha: string,
    signal?: AbortSignal,
  ): Promise<GitHubResponse<{ ref: string; object: { sha: string } }>> {
    return this.request<{ ref: string; object: { sha: string } }>(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/refs`,
      { method: 'POST', body: { ref, sha }, signal },
    );
  }
}
