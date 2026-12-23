import { createContext, useContext, useEffect, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { AlertCircle, ImageOff, Loader2, X } from 'lucide-react';
import { useGitHub } from '../../context/GitHubContext';
import { ATTACHMENT_URI_PREFIX } from '../../services/attachmentProcessor';
import type { DraftAttachmentRecord } from '../../services/storage/draftService';
import { parseGitHubRepoAssetUrl } from '../../utils/markdown';

export interface EditorAttachmentsContextValue {
  attachments: DraftAttachmentRecord[];
  onRemoveAttachment?: (id: string) => void;
  disabled?: boolean;
}

export const EditorAttachmentsContext = createContext<EditorAttachmentsContextValue>({
  attachments: [],
});

export function EditorImageNodeView({ node, deleteNode, selected }: NodeViewProps) {
  const { attachments, onRemoveAttachment, disabled } = useContext(EditorAttachmentsContext);
  const { client } = useGitHub();

  const src = typeof node.attrs.src === 'string' ? node.attrs.src : '';
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : 'Image';
  const isAttachmentUri = src.startsWith(ATTACHMENT_URI_PREFIX);
  const attachmentId = isAttachmentUri ? src.slice(ATTACHMENT_URI_PREFIX.length) : null;
  const attachment = attachmentId ? attachments.find((a) => a.id === attachmentId) ?? null : null;

  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    !isAttachmentUri && !parseGitHubRepoAssetUrl(src) ? src : null,
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [loadFailed, setLoadFailed] = useState<boolean>(false);

  // Resolve local attachment:<id> blob or authenticated private-repo GitHub asset URL
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoadFailed(false);

    if (isAttachmentUri) {
      if (attachment?.blob instanceof Blob && typeof URL !== 'undefined') {
        objectUrl = URL.createObjectURL(attachment.blob);
        setResolvedUrl(objectUrl);
        setLoading(false);
      } else if (attachment?.uploadedUrl) {
        setResolvedUrl(attachment.uploadedUrl);
        setLoading(false);
      } else {
        setResolvedUrl(null);
        setLoading(false);
      }
      return () => {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }

    const parsed = parseGitHubRepoAssetUrl(src);
    if (!parsed || !client) {
      setResolvedUrl(src || null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    client
      .getRawContentBlob(parsed.owner, parsed.repo, parsed.path, parsed.ref, controller.signal)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedUrl(objectUrl);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        // Fall back to direct URL for public repositories
        setResolvedUrl(src);
        setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [isAttachmentUri, attachment?.blob, attachment?.uploadedUrl, src, client]);

  function handleRemove() {
    deleteNode();
    if (attachmentId && onRemoveAttachment) {
      onRemoveAttachment(attachmentId);
    }
  }

  return (
    <NodeViewWrapper
      as="figure"
      contentEditable={false}
      data-testid={attachmentId ? `editor-inline-image-${attachmentId}` : 'editor-inline-image'}
      className={`my-2.5 inline-block max-w-full rounded-xl border bg-[var(--bg-surface)] p-2 ${
        selected
          ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/25'
          : 'border-[var(--border-default)]'
      }`}
    >
      <div className="relative">
        {loading ? (
          <div className="flex h-32 w-48 items-center justify-center gap-2 rounded-lg bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading image…</span>
          </div>
        ) : resolvedUrl && !resolvedUrl.startsWith(ATTACHMENT_URI_PREFIX) && !loadFailed ? (
          <img
            src={resolvedUrl}
            alt={alt}
            onError={() => setLoadFailed(true)}
            className="max-h-80 max-w-full rounded-lg object-contain"
          />
        ) : (
          <div className="flex items-center gap-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-3 text-xs text-[var(--text-secondary)]">
            <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isAttachmentUri
                ? `Local image "${alt}" unavailable on this device (re-attach if needed)`
                : `Could not preview image "${alt}"`}
            </span>
          </div>
        )}
      </div>

      <figcaption className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[0.72rem] text-[var(--text-muted)]">
        <span className="truncate max-w-[14rem]">{attachment?.name || alt}</span>
        <div className="flex items-center gap-1.5">
          {attachment?.status === 'pending' && (
            <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[0.68rem] font-medium text-[var(--accent-soft-text)]">
              Uploads on submit
            </span>
          )}
          {attachment?.status === 'uploading' && (
            <span className="inline-flex items-center gap-1 text-[var(--accent-soft-text)]">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              Uploading…
            </span>
          )}
          {attachment?.status === 'error' && (
            <span className="inline-flex items-center gap-1 text-[var(--danger)]">
              <AlertCircle className="h-3 w-3" aria-hidden="true" />
              Upload failed
            </span>
          )}
          {!disabled && (
            <button
              type="button"
              onClick={handleRemove}
              aria-label={`Remove image ${alt}`}
              title="Remove image"
              className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </figcaption>
    </NodeViewWrapper>
  );
}
