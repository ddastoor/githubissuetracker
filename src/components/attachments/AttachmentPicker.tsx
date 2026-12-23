import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  Paperclip,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { ATTACHMENT_LIMITS } from '../../config/constants';
import {
  AttachmentValidationError,
  computeSha256Hex,
  formatBytes,
  prepareAttachmentFile,
} from '../../services/imageOptimizer';
import type { DraftAttachmentRecord } from '../../services/storage/draftService';

const ACCEPT_ATTR = ATTACHMENT_LIMITS.ALLOWED_EXTENSIONS.join(',') + ',image/*';

export function AttachmentPicker({
  attachments,
  onChange,
  compressImages,
  onToggleCompress,
  disabled = false,
  onRetryItem,
  targetSummary,
  testIdPrefix = 'attachments',
}: {
  attachments: DraftAttachmentRecord[];
  onChange: (next: DraftAttachmentRecord[]) => void;
  compressImages: boolean;
  onToggleCompress?: (next: boolean) => void;
  disabled?: boolean;
  onRetryItem?: (id: string) => void;
  targetSummary?: string;
  testIdPrefix?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [pickerNotice, setPickerNotice] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  // Maintain Object URLs for image previews and clean them up reliably
  const previewUrls = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of attachments) {
      if (item.isImage && item.blob instanceof Blob && typeof URL !== 'undefined') {
        map.set(item.id, URL.createObjectURL(item.blob));
      }
    }
    return map;
  }, [attachments]);

  useEffect(() => {
    return () => {
      for (const url of previewUrls.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [previewUrls]);

  async function handleFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setPickerNotice(null);
    setProcessing(true);

    const existingHashes = new Set(attachments.map((a) => a.sha256));
    const added: DraftAttachmentRecord[] = [];
    const errors: string[] = [];
    let skippedDupes = 0;

    for (const file of Array.from(fileList)) {
      try {
        const prepared = await prepareAttachmentFile(file, { compressImages });
        const sha256 = await computeSha256Hex(prepared.blob);

        if (existingHashes.has(sha256)) {
          skippedDupes += 1;
          continue;
        }
        existingHashes.add(sha256);

        added.push({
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
        });
      } catch (err) {
        if (err instanceof AttachmentValidationError) {
          errors.push(err.message);
        } else {
          errors.push(`Could not process "${file.name}".`);
        }
      }
    }

    if (added.length > 0) {
      onChange([...attachments, ...added]);
    }

    const notices: string[] = [...errors];
    if (skippedDupes > 0) {
      notices.push(
        `Skipped ${skippedDupes} duplicate file${skippedDupes === 1 ? '' : 's'} already attached.`,
      );
    }
    if (notices.length > 0) {
      setPickerNotice(notices.join(' '));
    }
    setProcessing(false);
  }

  function onInputChange(e: ChangeEvent<HTMLInputElement>) {
    void handleFilesSelected(e.target.files).finally(() => {
      e.target.value = '';
    });
  }

  function removeItem(id: string) {
    onChange(attachments.filter((item) => item.id !== id));
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTR}
            onChange={onInputChange}
            disabled={disabled || processing}
            data-testid={`${testIdPrefix}-file-input`}
            className="sr-only"
            aria-label="Attach images or files"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onInputChange}
            disabled={disabled || processing}
            data-testid={`${testIdPrefix}-camera-input`}
            className="sr-only"
            aria-label="Capture photo with camera"
          />

          <button
            type="button"
            disabled={disabled || processing}
            data-testid={`${testIdPrefix}-add-files-button`}
            onClick={() => fileInputRef.current?.click()}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <ImagePlus className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>{processing ? 'Processing…' : 'Attach images / files'}</span>
          </button>

          <button
            type="button"
            disabled={disabled || processing}
            data-testid={`${testIdPrefix}-camera-button`}
            onClick={() => cameraInputRef.current?.click()}
            className="min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-60"
          >
            <Camera className="h-4 w-4 text-[var(--accent-primary)]" aria-hidden="true" />
            <span>Take photo</span>
          </button>
        </div>

        {onToggleCompress && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={compressImages}
              onChange={(e) => onToggleCompress(e.target.checked)}
              disabled={disabled}
            />
            <span>Optimize large photos</span>
          </label>
        )}
      </div>

      {targetSummary && (
        <p className="flex items-center gap-1 text-[0.72rem] text-[var(--text-muted)]">
          <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{targetSummary}</span>
        </p>
      )}

      {pickerNotice && (
        <div
          role="alert"
          data-testid={`${testIdPrefix}-notice`}
          className="flex items-start gap-2 rounded-xl border border-[var(--warning-border)] bg-[var(--warning-soft)] p-2.5 text-xs text-[var(--warning)]"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{pickerNotice}</span>
        </div>
      )}

      {attachments.length > 0 && (
        <ul
          data-testid={`${testIdPrefix}-list`}
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          {attachments.map((item) => {
            const previewUrl = previewUrls.get(item.id);
            return (
              <li
                key={item.id}
                data-testid={`${testIdPrefix}-item-${item.name}`}
                className="flex items-center gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2"
              >
                {item.isImage && previewUrl ? (
                  <img
                    src={previewUrl}
                    alt={item.name}
                    className="h-14 w-14 shrink-0 rounded-lg border border-[var(--border-subtle)] object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <FileText className="h-6 w-6" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                    {item.name}
                  </div>
                  <div className="text-[0.7rem] text-[var(--text-muted)]">
                    {item.wasCompressed
                      ? `${formatBytes(item.originalSize)} → ${formatBytes(item.size)}`
                      : formatBytes(item.size)}
                  </div>

                  {item.status === 'pending' && (
                    <div className="text-[0.7rem] text-[var(--text-secondary)]">
                      Ready to upload on submit
                    </div>
                  )}
                  {item.status === 'uploading' && (
                    <div className="inline-flex items-center gap-1 text-[0.7rem] text-[var(--accent-primary)]">
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      Uploading to GitHub…
                    </div>
                  )}
                  {item.status === 'uploaded' && (
                    <div className="inline-flex items-center gap-1 text-[0.7rem] text-[var(--success)]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Uploaded
                    </div>
                  )}
                  {item.status === 'error' && (
                    <div className="space-y-1">
                      <div className="text-[0.7rem] text-[var(--danger)] break-words">
                        {item.error || 'Upload failed'}
                      </div>
                      {onRetryItem && (
                        <button
                          type="button"
                          onClick={() => onRetryItem(item.id)}
                          data-testid={`${testIdPrefix}-retry-${item.name}`}
                          className="inline-flex items-center gap-1 text-[0.7rem] font-medium text-[var(--accent-soft-text)] hover:underline"
                        >
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                          Retry upload
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={disabled || item.status === 'uploading'}
                  onClick={() => removeItem(item.id)}
                  aria-label={`Remove ${item.name}`}
                  data-testid={`${testIdPrefix}-remove-${item.name}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
