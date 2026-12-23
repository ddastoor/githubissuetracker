import { ATTACHMENT_LIMITS } from '../config/constants';

export interface ValidatedAttachment {
  name: string;
  mimeType: string;
  isImage: boolean;
}

export interface OptimizedAttachment {
  blob: Blob;
  name: string;
  mimeType: string;
  originalSize: number;
  finalSize: number;
  wasCompressed: boolean;
  isImage: boolean;
}

export class AttachmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AttachmentValidationError';
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() || 'attachment';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!cleaned) return 'attachment';
  return cleaned.length > 80 ? cleaned.slice(cleaned.length - 80) : cleaned;
}

export function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0) return '';
  return filename.slice(dot).toLowerCase();
}

export function validateAttachmentFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
): ValidatedAttachment {
  if (!file || file.size <= 0) {
    throw new AttachmentValidationError(`"${file?.name || 'File'}" is empty and cannot be attached.`);
  }
  if (file.size > ATTACHMENT_LIMITS.MAX_FILE_BYTES) {
    throw new AttachmentValidationError(
      `"${file.name}" (${formatBytes(file.size)}) exceeds the ${formatBytes(ATTACHMENT_LIMITS.MAX_FILE_BYTES)} per-file limit.`,
    );
  }

  const ext = getFileExtension(file.name);
  const type = (file.type || '').toLowerCase();
  const isImageByType = ATTACHMENT_LIMITS.ALLOWED_IMAGE_TYPES.includes(type);
  const isImageByExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext);
  const isAllowedNonImage =
    ATTACHMENT_LIMITS.ALLOWED_NON_IMAGE_TYPES.includes(type) ||
    ['.pdf', '.txt', '.log', '.md', '.json', '.csv'].includes(ext);

  if (!isImageByType && !isImageByExt && !isAllowedNonImage) {
    throw new AttachmentValidationError(
      `Unsupported file type for "${file.name}". Allowed: PNG, JPEG, WebP, GIF, PDF, TXT, LOG, MD, JSON, CSV.`,
    );
  }

  const isImage = isImageByType || isImageByExt;
  const fallbackMime = isImage
    ? ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : ext === '.gif'
          ? 'image/gif'
          : 'image/jpeg'
    : ext === '.pdf'
      ? 'application/pdf'
      : ext === '.json'
        ? 'application/json'
        : 'text/plain';

  return {
    name: sanitizeFilename(file.name),
    mimeType: type || fallbackMime,
    isImage,
  };
}

export async function readBlobAsArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read binary attachment data'));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read attachment'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function computeSha256Hex(blob: Blob): Promise<string> {
  const buffer = await readBlobAsArrayBuffer(blob);
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic non-crypto fallback when WebCrypto subtle is unavailable
  const bytes = new Uint8Array(buffer);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await readBlobAsArrayBuffer(blob);
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function compressImageOnCanvas(
  blob: Blob,
  mimeType: string,
  maxDimension: number,
  quality: number,
): Promise<{ blob: Blob; mimeType: string } | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = objectUrl;
    });

    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return null;

    const needsResize = w > maxDimension || h > maxDimension;
    const needsCompress = blob.size > ATTACHMENT_LIMITS.COMPRESS_THRESHOLD_BYTES;
    if (!needsResize && !needsCompress) return null;

    const scale = needsResize ? Math.min(maxDimension / w, maxDimension / h) : 1;
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = mimeType === 'image/png' ? 'image/webp' : 'image/jpeg';
    const compressed = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), outMime, quality);
    });
    if (!compressed || compressed.size >= blob.size) return null;

    return { blob: compressed, mimeType: compressed.type || outMime };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareAttachmentFile(
  file: File,
  options: { compressImages: boolean },
): Promise<OptimizedAttachment> {
  const validated = validateAttachmentFile(file);
  const canCompress =
    options.compressImages && validated.isImage && validated.mimeType !== 'image/gif';

  if (canCompress) {
    const optimized = await compressImageOnCanvas(
      file,
      validated.mimeType,
      ATTACHMENT_LIMITS.MAX_IMAGE_DIMENSION,
      ATTACHMENT_LIMITS.IMAGE_QUALITY,
    );
    if (optimized) {
      const nextExt = optimized.mimeType === 'image/webp' ? '.webp' : '.jpg';
      const baseWithoutExt = validated.name.replace(/\.[^.]+$/, '');
      return {
        blob: optimized.blob,
        name: `${baseWithoutExt}${nextExt}`,
        mimeType: optimized.mimeType,
        originalSize: file.size,
        finalSize: optimized.blob.size,
        wasCompressed: true,
        isImage: true,
      };
    }
  }

  return {
    blob: file,
    name: validated.name,
    mimeType: validated.mimeType,
    originalSize: file.size,
    finalSize: file.size,
    wasCompressed: false,
    isImage: validated.isImage,
  };
}
