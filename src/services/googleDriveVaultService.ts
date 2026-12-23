import { GOOGLE_DRIVE_VAULT_FILENAME, type UserSettings } from '../config/constants';
import { normalizeSettings } from './settingsService';
import type { IssueDraft } from './storage/draftService';
import {
  isValidVaultEnvelope,
  VAULT_SCHEMA_VERSION,
  type CloudVaultEnvelope,
  type CloudVaultPayload,
  type SyncedTextDraft,
} from './vaultCrypto';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const TOMBSTONE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface DriveVaultFileMeta {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export class GoogleDriveError extends Error {
  readonly code: 'unauthorized' | 'forbidden' | 'not_found' | 'quota' | 'network' | 'invalid_data';
  readonly status: number;

  constructor(code: GoogleDriveError['code'], message: string, status: number) {
    super(message);
    this.name = 'GoogleDriveError';
    this.code = code;
    this.status = status;
  }
}

async function mapDriveError(response: Response): Promise<GoogleDriveError> {
  let detail = '';
  try {
    const json = (await response.json()) as { error?: { message?: string } };
    detail = json?.error?.message || '';
  } catch {
    // Ignore non-JSON body
  }

  if (response.status === 401) {
    return new GoogleDriveError(
      'unauthorized',
      'Google session expired. Tap "Reconnect Google Sync" to resume syncing.',
      401,
    );
  }
  if (response.status === 403) {
    if (/quota|storage/i.test(detail)) {
      return new GoogleDriveError(
        'quota',
        'Google Drive storage quota or API limit reached.',
        403,
      );
    }
    if (/has not been used|disabled/i.test(detail)) {
      return new GoogleDriveError(
        'forbidden',
        'Google Drive API is not enabled on this Google Cloud project. Enable "Google Drive API" in Google Cloud Console.',
        403,
      );
    }
    if (/insufficient.*scope/i.test(detail)) {
      return new GoogleDriveError(
        'forbidden',
        'Google Drive App Data scope was not granted. Click "Continue with Google" again and tick the checkbox for "See, create, and delete its own configuration data in your Google Drive" (and confirm drive.appdata is added in Google Auth Platform → Data Access).',
        403,
      );
    }
    return new GoogleDriveError(
      'forbidden',
      detail
        ? `Google Drive denied access: ${detail}`
        : 'Google Drive denied access to App Data. Reconnect and approve the drive.appdata permission.',
      403,
    );
  }
  if (response.status === 404) {
    return new GoogleDriveError('not_found', 'Cloud vault file was not found.', 404);
  }
  return new GoogleDriveError(
    'network',
    detail || `Google Drive returned status ${response.status}.`,
    response.status,
  );
}

export async function findVaultFile(
  accessToken: string,
  signal?: AbortSignal,
): Promise<DriveVaultFileMeta | null> {
  const query = `name='${GOOGLE_DRIVE_VAULT_FILENAME}' and trashed=false`;
  const params = new URLSearchParams({
    spaces: 'appDataFolder',
    q: query,
    fields: 'files(id,name,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '5',
  });

  let response: Response;
  try {
    response = await fetch(`${DRIVE_FILES_API}?${params.toString()}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GoogleDriveError(
      'network',
      'Could not reach Google Drive. Check your internet connection.',
      0,
    );
  }

  if (!response.ok) {
    throw await mapDriveError(response);
  }

  const data = (await response.json()) as { files?: DriveVaultFileMeta[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function readVaultEnvelope(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ file: DriveVaultFileMeta; envelope: CloudVaultEnvelope } | null> {
  const file = await findVaultFile(accessToken, signal);
  if (!file) return null;

  let response: Response;
  try {
    response = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(file.id)}?alt=media`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GoogleDriveError(
      'network',
      'Could not download cloud vault from Google Drive.',
      0,
    );
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    throw await mapDriveError(response);
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new GoogleDriveError(
      'invalid_data',
      'Cloud vault file in Google Drive is not valid JSON.',
      200,
    );
  }

  if (!isValidVaultEnvelope(parsed)) {
    throw new GoogleDriveError(
      'invalid_data',
      'Cloud vault file format is unrecognized or unsupported.',
      200,
    );
  }

  return { file, envelope: parsed };
}

export async function writeVaultEnvelope(
  accessToken: string,
  envelope: CloudVaultEnvelope,
  existingFileId?: string | null,
  signal?: AbortSignal,
): Promise<DriveVaultFileMeta> {
  const jsonBody = JSON.stringify(envelope);

  // Update existing vault file in place when fileId is known
  if (existingFileId) {
    let response: Response;
    try {
      response = await fetch(
        `${DRIVE_UPLOAD_API}/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,name,modifiedTime,size`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          body: jsonBody,
          signal,
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new GoogleDriveError('network', 'Could not upload cloud vault to Google Drive.', 0);
    }

    if (response.ok) {
      return (await response.json()) as DriveVaultFileMeta;
    }
    if (response.status !== 404) {
      throw await mapDriveError(response);
    }
    // If file was deleted externally (404), fall through to create a fresh file
  }

  // Create new hidden file inside appDataFolder using multipart upload
  const boundary = `ghit_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = JSON.stringify({
    name: GOOGLE_DRIVE_VAULT_FILENAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  });
  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    jsonBody,
    `--${boundary}--`,
  ].join('\r\n');

  let response: Response;
  try {
    response = await fetch(
      `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
        signal,
      },
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GoogleDriveError('network', 'Could not create cloud vault in Google Drive.', 0);
  }

  if (!response.ok) {
    throw await mapDriveError(response);
  }

  return (await response.json()) as DriveVaultFileMeta;
}

export async function deleteVaultFile(
  accessToken: string,
  fileId?: string | null,
  signal?: AbortSignal,
): Promise<boolean> {
  const targetId = fileId || (await findVaultFile(accessToken, signal))?.id;
  if (!targetId) return false;

  let response: Response;
  try {
    response = await fetch(`${DRIVE_FILES_API}/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new GoogleDriveError('network', 'Could not delete cloud vault from Google Drive.', 0);
  }

  if (response.status === 404) return false;
  if (!response.ok) {
    throw await mapDriveError(response);
  }
  return true;
}

export function stripAttachmentsFromDraft(draft: IssueDraft): SyncedTextDraft {
  return {
    id: draft.id,
    repoFullName: draft.repoFullName,
    title: draft.title,
    body: draft.body,
    templateId: draft.templateId,
    labels: [...draft.labels],
    assignees: [...draft.assignees],
    milestone: draft.milestone,
    issueType: draft.issueType,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
  };
}

export function pruneTombstones(
  deletedIds: Record<string, number>,
  now = Date.now(),
): Record<string, number> {
  const cutoff = now - TOMBSTONE_RETENTION_MS;
  const out: Record<string, number> = {};
  for (const [id, ts] of Object.entries(deletedIds)) {
    if (typeof ts === 'number' && Number.isFinite(ts) && ts >= cutoff) {
      out[id] = ts;
    }
  }
  return out;
}

export interface LocalSyncState {
  githubToken: string | null;
  githubTokenUpdatedAt: number;
  settings: UserSettings;
  settingsUpdatedAt: number;
  drafts: IssueDraft[];
  deletedDraftIds: Record<string, number>;
}

export interface MergedSyncResult {
  githubToken: string | null;
  githubTokenUpdatedAt: number;
  settings: UserSettings;
  settingsUpdatedAt: number;
  mergedDrafts: IssueDraft[];
  deletedDraftIds: Record<string, number>;
  payload: CloudVaultPayload;
  needsRemotePush: boolean;
}

/**
 * Deterministic multi-device merge between local browser state and Google Drive vault:
 * - GitHub PAT: newest updatedAt wins (if one side has a token and the other is empty at ts=0, non-null wins).
 * - Settings: newest updatedAt wins (normalized safely).
 * - Text Drafts: per-ID union using updatedAt and deletion tombstones, preserving local binary attachments!
 */
export function mergeVaultWithLocal(
  local: LocalSyncState,
  remote: CloudVaultPayload | null,
  now = Date.now(),
): MergedSyncResult {
  if (!remote) {
    const pruned = pruneTombstones(local.deletedDraftIds, now);
    const payload: CloudVaultPayload = {
      schemaVersion: VAULT_SCHEMA_VERSION,
      updatedAt: now,
      github: {
        token: local.githubToken,
        updatedAt: local.githubTokenUpdatedAt || (local.githubToken ? now : 0),
      },
      settings: {
        data: normalizeSettings(local.settings),
        updatedAt: local.settingsUpdatedAt || now,
      },
      drafts: {
        items: local.drafts.map(stripAttachmentsFromDraft),
        deletedIds: pruned,
      },
    };
    return {
      githubToken: payload.github.token,
      githubTokenUpdatedAt: payload.github.updatedAt,
      settings: payload.settings.data,
      settingsUpdatedAt: payload.settings.updatedAt,
      mergedDrafts: local.drafts,
      deletedDraftIds: pruned,
      payload,
      needsRemotePush: true,
    };
  }

  // 1. Merge GitHub PAT
  const remoteToken = remote.github?.token ?? null;
  const remoteTokenTs = remote.github?.updatedAt ?? 0;
  let githubToken = local.githubToken;
  let githubTokenUpdatedAt = local.githubTokenUpdatedAt;
  let needsRemotePush = false;

  if (remoteToken && !local.githubToken) {
    githubToken = remoteToken;
    githubTokenUpdatedAt = remoteTokenTs || now;
  } else if (local.githubToken && !remoteToken) {
    githubToken = local.githubToken;
    githubTokenUpdatedAt = local.githubTokenUpdatedAt || now;
    needsRemotePush = true;
  } else if (remoteTokenTs > local.githubTokenUpdatedAt) {
    githubToken = remoteToken;
    githubTokenUpdatedAt = remoteTokenTs;
  } else if (local.githubTokenUpdatedAt > remoteTokenTs) {
    needsRemotePush = true;
  }

  // 2. Merge Settings
  const remoteSettings = normalizeSettings(remote.settings?.data);
  const remoteSettingsTs = remote.settings?.updatedAt ?? 0;
  let settings = normalizeSettings(local.settings);
  let settingsUpdatedAt = local.settingsUpdatedAt;

  if (remoteSettingsTs > local.settingsUpdatedAt) {
    settings = remoteSettings;
    settingsUpdatedAt = remoteSettingsTs;
  } else if (local.settingsUpdatedAt > remoteSettingsTs) {
    needsRemotePush = true;
  }

  // 3. Merge Tombstones & Text Drafts (preserving local binary attachments)
  const combinedDeleted: Record<string, number> = {
    ...(remote.drafts?.deletedIds || {}),
  };
  for (const [id, ts] of Object.entries(local.deletedDraftIds)) {
    if (!combinedDeleted[id] || ts > combinedDeleted[id]) {
      combinedDeleted[id] = ts;
      if (ts > (remote.drafts?.deletedIds?.[id] ?? 0)) {
        needsRemotePush = true;
      }
    }
  }
  const prunedDeleted = pruneTombstones(combinedDeleted, now);

  const localById = new Map(local.drafts.map((d) => [d.id, d]));
  const remoteById = new Map((remote.drafts?.items || []).map((d) => [d.id, d]));
  const allIds = new Set([...localById.keys(), ...remoteById.keys()]);

  const mergedDrafts: IssueDraft[] = [];

  for (const id of allIds) {
    const localDraft = localById.get(id);
    const remoteDraft = remoteById.get(id);
    const deletedTs = prunedDeleted[id] ?? 0;

    const localTs = localDraft?.updatedAt ?? 0;
    const remoteTs = remoteDraft?.updatedAt ?? 0;
    const newestTs = Math.max(localTs, remoteTs);

    // Respect deletion tombstone if newer than any edit
    if (deletedTs >= newestTs) {
      continue;
    }

    if (localDraft && (!remoteDraft || localTs >= remoteTs)) {
      mergedDrafts.push(localDraft);
      if (!remoteDraft || localTs > remoteTs) {
        needsRemotePush = true;
      }
    } else if (remoteDraft) {
      mergedDrafts.push({
        ...remoteDraft,
        // Preserve any local IndexedDB binary attachments linked to this draft ID
        attachments: localDraft ? localDraft.attachments : [],
      });
    }
  }

  mergedDrafts.sort((a, b) => b.updatedAt - a.updatedAt);

  const payload: CloudVaultPayload = {
    schemaVersion: VAULT_SCHEMA_VERSION,
    updatedAt: Math.max(now, remote.updatedAt || 0),
    github: {
      token: githubToken,
      updatedAt: githubTokenUpdatedAt,
    },
    settings: {
      data: settings,
      updatedAt: settingsUpdatedAt,
    },
    drafts: {
      items: mergedDrafts.map(stripAttachmentsFromDraft),
      deletedIds: prunedDeleted,
    },
  };

  return {
    githubToken,
    githubTokenUpdatedAt,
    settings,
    settingsUpdatedAt,
    mergedDrafts,
    deletedDraftIds: prunedDeleted,
    payload,
    needsRemotePush,
  };
}
