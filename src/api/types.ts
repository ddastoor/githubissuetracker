export interface GitHubUser {
  id: number;
  login: string;
  name?: string | null;
  avatar_url: string;
  html_url: string;
  type?: 'User' | 'Organization' | 'Bot' | string;
}

export interface GitHubRepoPermissions {
  admin?: boolean;
  maintain?: boolean;
  push?: boolean;
  triage?: boolean;
  pull?: boolean;
}

export interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  description: string | null;
  html_url: string;
  default_branch: string;
  open_issues_count: number;
  updated_at: string;
  pushed_at: string | null;
  archived: boolean;
  disabled?: boolean;
  has_issues: boolean;
  owner: GitHubUser;
  permissions?: GitHubRepoPermissions;
}

export interface GitHubLabel {
  id: number;
  name: string;
  color: string;
  description: string | null;
}

export interface GitHubMilestone {
  id: number;
  number: number;
  title: string;
  description: string | null;
  state: 'open' | 'closed';
  open_issues: number;
  closed_issues: number;
  due_on: string | null;
  html_url: string;
}

export interface GitHubIssueType {
  id: number;
  name: string;
  description?: string | null;
  color?: string | null;
  is_enabled?: boolean;
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  html_url: string;
  user: GitHubUser | null;
  labels: GitHubLabel[];
  assignees: GitHubUser[];
  milestone: GitHubMilestone | null;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  repository_url?: string;
  repository?: {
    id: number;
    name: string;
    full_name: string;
    private?: boolean;
    html_url?: string;
    owner?: { login: string };
  };
  pull_request?: {
    url?: string;
    html_url?: string;
  };
  type?: GitHubIssueType | null;
}

export interface GitHubComment {
  id: number;
  body: string;
  html_url: string;
  user: GitHubUser | null;
  created_at: string;
  updated_at: string;
  author_association?: string;
}

export interface GitHubContentItem {
  name: string;
  path: string;
  sha: string;
  size: number;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  content?: string;
  encoding?: string;
  download_url?: string | null;
  html_url?: string;
}

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  used: number;
  resetAt: number; // epoch ms
  resource: string;
}

export interface PaginationInfo {
  page: number;
  perPage: number;
  hasNext: boolean;
  hasPrev: boolean;
  nextPage: number | null;
  prevPage: number | null;
  lastPage: number | null;
}

export type SyncState = 'idle' | 'loading' | 'refreshing' | 'synced' | 'cached' | 'error';

export interface SyncStatus {
  state: SyncState;
  lastSyncedAt: number | null;
  error: string | null;
}

export type UserIssuesFilter = 'all' | 'created' | 'assigned' | 'mentioned';

export interface ListUserIssuesParams {
  filter?: UserIssuesFilter;
  state?: 'open' | 'closed' | 'all';
  labels?: string[];
  sort?: 'created' | 'updated' | 'comments';
  direction?: 'asc' | 'desc';
  page?: number;
  perPage?: number;
  etag?: string;
  signal?: AbortSignal;
}

export interface ListIssuesParams {
  state?: 'open' | 'closed' | 'all';
  labels?: string[];
  assignee?: string;
  type?: string;
  sort?: 'created' | 'updated' | 'comments';
  direction?: 'asc' | 'desc';
  page?: number;
  perPage?: number;
  etag?: string;
  signal?: AbortSignal;
}

export interface CreateIssuePayload {
  title: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
  milestone?: number | null;
  type?: string | null;
}

export interface UpdateIssuePayload {
  title?: string;
  body?: string;
  state?: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | null;
  labels?: string[];
  assignees?: string[];
  milestone?: number | null;
  type?: string | null;
}
