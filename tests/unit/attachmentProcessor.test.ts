import { describe, expect, it } from 'vitest';
import {
  extractInlineAttachmentIds,
  normalizePastedFile,
  processAttachmentFiles,
  removeAttachmentReferenceFromMarkdown,
  resolveInlineAttachmentsInMarkdown,
} from '../../src/services/attachmentProcessor';
import type { DraftAttachmentRecord } from '../../src/services/storage/draftService';

const PNG_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);

function makeRecord(overrides: Partial<DraftAttachmentRecord> = {}): DraftAttachmentRecord {
  return {
    id: 'att-1',
    name: 'pasted-image-20261223.png',
    mimeType: 'image/png',
    size: 100,
    originalSize: 100,
    wasCompressed: false,
    isImage: true,
    sha256: 'hash-1',
    blob: new Blob([PNG_BYTES], { type: 'image/png' }),
    status: 'uploaded',
    uploadedUrl: 'https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/a.png?raw=true',
    uploadedMarkdown:
      '![pasted-image-20261223.png](https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/a.png?raw=true)',
    ...overrides,
  };
}

describe('attachmentProcessor', () => {
  it('renames generic clipboard filenames to timestamped unique names while keeping explicit names', () => {
    const fixedDate = new Date(2026, 11, 23, 7, 45, 9);
    const generic = new File([PNG_BYTES], 'image.png', { type: 'image/png' });
    const normalized = normalizePastedFile(generic, 0, fixedDate);
    expect(normalized.name).toBe('pasted-image-20261223-074509.png');

    const second = normalizePastedFile(
      new File([PNG_BYTES], 'blob', { type: 'image/jpeg' }),
      1,
      fixedDate,
    );
    expect(second.name).toBe('pasted-image-20261223-074509-2.jpg');

    const named = new File([PNG_BYTES], 'login-bug.png', { type: 'image/png' });
    expect(normalizePastedFile(named, 0, fixedDate).name).toBe('login-bug.png');
  });

  it('validates, hashes, deduplicates, and reports errors cleanly for pasted & selected files', async () => {
    const img1 = new File([PNG_BYTES], 'image.png', { type: 'image/png' });
    const imgDup = new File([PNG_BYTES], 'image.png', { type: 'image/png' });
    const bad = new File(['nope'], 'malware.exe', { type: 'application/octet-stream' });

    const res = await processAttachmentFiles([img1, imgDup, bad], [], {
      compressImages: false,
      fromClipboard: true,
    });

    expect(res.added).toHaveLength(1);
    expect(res.added[0].name).toMatch(/^pasted-image-.*\.png$/);
    expect(res.duplicateCount).toBe(1);
    expect(res.duplicates).toHaveLength(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatch(/unsupported file type/i);
  });

  it('replaces inline attachment:<id> references at exact positions and appends non-inline attachments', () => {
    const inlineAtt = makeRecord({ id: 'inline-1' });
    const trayOnlyAtt = makeRecord({
      id: 'tray-2',
      name: 'extra.png',
      uploadedUrl: 'https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/b.png?raw=true',
      uploadedMarkdown:
        '![extra.png](https://github.com/dev/app/blob/issue-attachments/attachments/2026/12/b.png?raw=true)',
    });

    const input = [
      'Step 1: Open login',
      '',
      '![pasted](attachment:inline-1)',
      '',
      'Step 2: Click submit',
      '',
      '![missing](attachment:dangling-id)',
    ].join('\n');

    expect(Array.from(extractInlineAttachmentIds(input))).toEqual(['inline-1', 'dangling-id']);

    const resolved = resolveInlineAttachmentsInMarkdown(input, [inlineAtt, trayOnlyAtt]);
    expect(resolved.unresolvedCount).toBe(1);
    expect(resolved.markdown).not.toContain('attachment:');
    expect(resolved.markdown).toContain(
      `Step 1: Open login\n\n${inlineAtt.uploadedMarkdown}\n\nStep 2: Click submit`,
    );
    expect(resolved.markdown).toContain(`### Attachments\n\n${trayOnlyAtt.uploadedMarkdown}`);
  });

  it('removes inline attachment references cleanly when deleted from the tray', () => {
    const md = 'Before\n\n![shot.png](attachment:id-99)\n\nAfter';
    expect(removeAttachmentReferenceFromMarkdown(md, 'id-99')).toBe('Before\n\nAfter');
  });
});
