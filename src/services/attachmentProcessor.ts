import {
  AttachmentValidationError,
  computeSha256Hex,
  prepareAttachmentFile,
} from './imageOptimizer';
import type { DraftAttachmentRecord } from './storage/draftService';

export const ATTACHMENT_URI_PREFIX = 'attachment:';

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function formatTimestampForFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/**
 * Generates a unique, human-readable filename for clipboard screenshots
 * that arrive unnamed or as generic "image.png" / "blob".
 */
export function normalizePastedFile(file: File, index = 0, now = new Date()): File {
  const rawName = (file.name || '').trim();
  const isGeneric =
    !rawName ||
    /^image(\.[a-z0-9]+)?$/i.test(rawName) ||
    /^blob(\.[a-z0-9]+)?$/i.test(rawName) ||
    /^clipboard/i.test(rawName);

  if (!isGeneric) return file;

  const ext = MIME_TO_EXT[file.type] || 'png';
  const suffix = index > 0 ? `-${index + 1}` : '';
  const generatedName = `pasted-image-${formatTimestampForFilename(now)}${suffix}.${ext}`;

  try {
    return new File([file], generatedName, {
      type: file.type || 'image/png',
      lastModified: file.lastModified || now.getTime(),
    });
  } catch {
    return file;
  }
}

export interface ProcessAttachmentsResult {
  added: DraftAttachmentRecord[];
  duplicates: DraftAttachmentRecord[];
  duplicateCount: number;
  errors: string[];
}

export async function processAttachmentFiles(
  files: File[],
  existingAttachments: DraftAttachmentRecord[],
  opts: { compressImages: boolean; fromClipboard?: boolean },
): Promise<ProcessAttachmentsResult> {
  const existingByHash = new Map(existingAttachments.map((a) => [a.sha256, a]));
  const added: DraftAttachmentRecord[] = [];
  const duplicates: DraftAttachmentRecord[] = [];
  const errors: string[] = [];

  for (let i = 0; i < files.length; i += 1) {
    const file = opts.fromClipboard ? normalizePastedFile(files[i], i) : files[i];
    try {
      const prepared = await prepareAttachmentFile(file, { compressImages: opts.compressImages });
      const sha256 = await computeSha256Hex(prepared.blob);

      const existingMatch = existingByHash.get(sha256);
      if (existingMatch) {
        duplicates.push(existingMatch);
        continue;
      }

      const record: DraftAttachmentRecord = {
        id: `${sha256.slice(0, 12)}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: prepared.name,
        mimeType: prepared.mimeType,
        size: prepared.finalSize,
        originalSize: prepared.originalSize,
        wasCompressed: prepared.wasCompressed,
        isImage: prepared.isImage,
        sha256,
        blob: prepared.blob,
        status: 'pending',
      };
      existingByHash.set(sha256, record);
      added.push(record);
    } catch (err) {
      if (err instanceof AttachmentValidationError) {
        errors.push(err.message);
      } else {
        errors.push(`Could not process "${file.name || 'pasted file'}".`);
      }
    }
  }

  return {
    added,
    duplicates,
    duplicateCount: duplicates.length,
    errors,
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INLINE_ATTACHMENT_RE = /!\[([^\]]*)\]\(attachment:([^)\s]+)(?:\s+"[^"]*")?\)/g;

export function extractInlineAttachmentIds(markdown: string): Set<string> {
  const ids = new Set<string>();
  for (const match of markdown.matchAll(INLINE_ATTACHMENT_RE)) {
    if (match[2]) ids.add(match[2]);
  }
  return ids;
}

export function removeAttachmentReferenceFromMarkdown(
  markdown: string,
  attachmentId: string,
): string {
  const pattern = new RegExp(
    `\\n?!\\[[^\\]]*\\]\\(attachment:${escapeRegExp(attachmentId)}(?:\\s+"[^"]*")?\\)\\n?`,
    'g',
  );
  return markdown
    .replace(pattern, '\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ResolvedMarkdownResult {
  markdown: string;
  unresolvedCount: number;
}

/**
 * Replaces every inline `![alt](attachment:<id>)` placeholder at its exact position
 * with the verified uploaded GitHub Markdown link, appends any non-inline uploaded
 * attachments cleanly under `### Attachments`, and removes any dangling unresolved
 * `attachment:` URIs so broken local links are never published to GitHub.
 */
export function resolveInlineAttachmentsInMarkdown(
  rawMarkdown: string,
  attachments: DraftAttachmentRecord[],
  opts: { appendHeading?: boolean } = {},
): ResolvedMarkdownResult {
  const byId = new Map(attachments.map((a) => [a.id, a]));
  const placedIds = new Set<string>();
  let unresolvedCount = 0;

  let resolved = rawMarkdown.replace(INLINE_ATTACHMENT_RE, (_full, _alt: string, id: string) => {
    const att = byId.get(id);
    if (att?.uploadedMarkdown) {
      placedIds.add(id);
      return att.uploadedMarkdown;
    }
    if (att?.uploadedUrl) {
      placedIds.add(id);
      return att.isImage ? `![${att.name}](${att.uploadedUrl})` : `[${att.name}](${att.uploadedUrl})`;
    }
    unresolvedCount += 1;
    return '';
  });

  resolved = resolved.replace(/\n{3,}/g, '\n\n').trim();

  const remainingSnippets = attachments
    .filter((a) => !placedIds.has(a.id) && Boolean(a.uploadedMarkdown))
    .map((a) => a.uploadedMarkdown as string)
    .filter((md) => !resolved.includes(md));

  if (remainingSnippets.length > 0) {
    const block = remainingSnippets.join('\n\n');
    if (opts.appendHeading !== false) {
      resolved = resolved ? `${resolved}\n\n### Attachments\n\n${block}` : block;
    } else {
      resolved = resolved ? `${resolved}\n\n${block}` : block;
    }
  }

  return { markdown: resolved, unresolvedCount };
}
