import { describe, expect, it } from 'vitest';
import {
  AttachmentValidationError,
  blobToBase64,
  computeSha256Hex,
  formatBytes,
  prepareAttachmentFile,
  sanitizeFilename,
  validateAttachmentFile,
} from '../../src/services/imageOptimizer';

describe('imageOptimizer and attachment validation', () => {
  it('validates supported images and non-image files and rejects invalid files', () => {
    expect(validateAttachmentFile({ name: 'shot.png', size: 1024, type: 'image/png' })).toEqual({
      name: 'shot.png',
      mimeType: 'image/png',
      isImage: true,
    });
    expect(validateAttachmentFile({ name: 'crash.log', size: 512, type: '' })).toEqual({
      name: 'crash.log',
      mimeType: 'text/plain',
      isImage: false,
    });
    expect(validateAttachmentFile({ name: 'spec.pdf', size: 2048, type: 'application/pdf' })).toEqual({
      name: 'spec.pdf',
      mimeType: 'application/pdf',
      isImage: false,
    });

    expect(() => validateAttachmentFile({ name: 'empty.png', size: 0, type: 'image/png' })).toThrow(
      AttachmentValidationError,
    );
    expect(() =>
      validateAttachmentFile({ name: 'huge.png', size: 11 * 1024 * 1024, type: 'image/png' }),
    ).toThrow(/exceeds/i);
    expect(() =>
      validateAttachmentFile({ name: 'virus.exe', size: 100, type: 'application/x-msdownload' }),
    ).toThrow(/unsupported file type/i);
  });

  it('sanitizes filenames and formats byte sizes cleanly', () => {
    expect(sanitizeFilename('C:\\fake\\my screen (1)!.png')).toBe('my-screen-1-.png');
    expect(sanitizeFilename('   ')).toBe('attachment');
    expect(formatBytes(500)).toBe('500 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.50 MB');
  });

  it('computes deterministic SHA-256 hashes and base64 encodings', async () => {
    const blobA = new Blob(['hello screenshot'], { type: 'text/plain' });
    const blobB = new Blob(['hello screenshot'], { type: 'text/plain' });
    const blobC = new Blob(['different'], { type: 'text/plain' });

    const hashA = await computeSha256Hex(blobA);
    const hashB = await computeSha256Hex(blobB);
    const hashC = await computeSha256Hex(blobC);

    expect(hashA).toBe(hashB);
    expect(hashA).not.toBe(hashC);
    expect(hashA.length).toBeGreaterThanOrEqual(16);

    const b64 = await blobToBase64(blobA);
    expect(atob(b64)).toBe('hello screenshot');
  });

  it('prepares small files without lossy re-encoding', async () => {
    const file = new File(['abc123'], 'notes.txt', { type: 'text/plain' });
    const prepared = await prepareAttachmentFile(file, { compressImages: true });
    expect(prepared.wasCompressed).toBe(false);
    expect(prepared.isImage).toBe(false);
    expect(prepared.finalSize).toBe(6);
  });
});
