import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/config/constants';
import {
  decryptVaultPayload,
  encryptVaultPayload,
  isValidVaultEnvelope,
  validateVaultPassphrase,
  VAULT_PBKDF2_ITERATIONS,
  VAULT_SCHEMA_VERSION,
  VaultPassphraseError,
  wrapPlainVaultEnvelope,
  type CloudVaultPayload,
} from '../../src/services/vaultCrypto';

function makeSamplePayload(): CloudVaultPayload {
  return {
    schemaVersion: VAULT_SCHEMA_VERSION,
    updatedAt: 1_750_000_000_000,
    github: {
      token: 'github_pat_SAMPLE_SECRET_VALUE_9876543210',
      updatedAt: 1_750_000_000_000,
    },
    settings: {
      data: {
        ...DEFAULT_SETTINGS,
        theme: 'dark',
        fontSize: 'large',
        favouriteRepos: ['ddastoor/githubissuetracker'],
      },
      updatedAt: 1_750_000_000_000,
    },
    drafts: {
      items: [
        {
          id: 'draft-1',
          repoFullName: 'ddastoor/githubissuetracker',
          title: 'Secret draft title',
          body: 'Detailed markdown body with **formatting**',
          templateId: 'bug',
          labels: ['bug'],
          assignees: ['ddastoor'],
          milestone: 2,
          issueType: 'Bug',
          createdAt: 1_749_999_000_000,
          updatedAt: 1_750_000_000_000,
        },
      ],
      deletedIds: { 'draft-old': 1_749_990_000_000 },
    },
  };
}

describe('vaultCrypto', () => {
  it('uses 600,000 PBKDF2-SHA-256 iterations by default', () => {
    expect(VAULT_PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('validates minimum passphrase length', () => {
    expect(() => validateVaultPassphrase('')).toThrow(VaultPassphraseError);
    expect(() => validateVaultPassphrase('12345')).toThrow(/at least 6 characters/i);
    expect(() => validateVaultPassphrase('123456')).not.toThrow();
  });

  it('encrypts and decrypts payloads via Web Crypto AES-256-GCM without leaking plaintext', async () => {
    const payload = makeSamplePayload();
    const passphrase = 'correct-horse-battery-staple';

    // Use 10,000 iterations in unit test for millisecond speed while exercising real Web Crypto PBKDF2 + AES-GCM
    const envelope = await encryptVaultPayload(payload, passphrase, 10_000);

    expect(envelope.encrypted).toBe(true);
    expect(envelope.schemaVersion).toBe(VAULT_SCHEMA_VERSION);
    expect(envelope.kdf).toBe('PBKDF2-SHA-256');
    expect(envelope.iterations).toBe(10_000);
    expect(isValidVaultEnvelope(envelope)).toBe(true);

    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain('github_pat_SAMPLE_SECRET');
    expect(serialized).not.toContain('Secret draft title');

    const decrypted = await decryptVaultPayload(envelope, passphrase);
    expect(decrypted).toEqual(payload);
  });

  it('generates distinct random salts and IVs for identical payloads', async () => {
    const payload = makeSamplePayload();
    const a = await encryptVaultPayload(payload, 'same-passphrase', 10_000);
    const b = await encryptVaultPayload(payload, 'same-passphrase', 10_000);

    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects wrong passphrase, empty passphrase, and tampered ciphertext', async () => {
    const payload = makeSamplePayload();
    const envelope = await encryptVaultPayload(payload, 'valid-passphrase', 10_000);

    await expect(decryptVaultPayload(envelope, '')).rejects.toThrow(VaultPassphraseError);
    await expect(decryptVaultPayload(envelope, 'wrong-passphrase')).rejects.toThrow(
      VaultPassphraseError,
    );

    const tampered = {
      ...envelope,
      ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA',
    };
    await expect(decryptVaultPayload(tampered, 'valid-passphrase')).rejects.toThrow(
      VaultPassphraseError,
    );

    const badBase64 = {
      ...envelope,
      salt: '%%%not-base64%%%',
    };
    await expect(decryptVaultPayload(badBase64, 'valid-passphrase')).rejects.toThrow(
      VaultPassphraseError,
    );
  });

  it('wraps unencrypted envelopes and validates envelope structures', () => {
    const payload = makeSamplePayload();
    const plain = wrapPlainVaultEnvelope(payload);

    expect(plain.encrypted).toBe(false);
    expect(plain.schemaVersion).toBe(VAULT_SCHEMA_VERSION);
    expect(plain.payload).toEqual(payload);
    expect(isValidVaultEnvelope(plain)).toBe(true);

    expect(isValidVaultEnvelope(null)).toBe(false);
    expect(isValidVaultEnvelope({})).toBe(false);
    expect(isValidVaultEnvelope({ schemaVersion: 99, encrypted: false, payload })).toBe(false);
    expect(isValidVaultEnvelope({ schemaVersion: 1, encrypted: true, salt: 'x' })).toBe(false);
    expect(isValidVaultEnvelope({ schemaVersion: 1, encrypted: false })).toBe(false);
  });
});
