import type { UserSettings } from '../config/constants';

export const VAULT_SCHEMA_VERSION = 1 as const;
export const VAULT_PBKDF2_ITERATIONS = 600_000;

export interface SyncedTextDraft {
  id: string;
  repoFullName: string;
  title: string;
  body: string;
  templateId: string;
  labels: string[];
  assignees: string[];
  milestone: number | null;
  issueType: string;
  createdAt: number;
  updatedAt: number;
}

export interface CloudVaultPayload {
  schemaVersion: typeof VAULT_SCHEMA_VERSION;
  updatedAt: number;
  github: {
    token: string | null;
    updatedAt: number;
  };
  settings: {
    data: UserSettings;
    updatedAt: number;
  };
  drafts: {
    items: SyncedTextDraft[];
    deletedIds: Record<string, number>;
  };
}

export interface UnencryptedCloudVaultEnvelope {
  schemaVersion: typeof VAULT_SCHEMA_VERSION;
  encrypted: false;
  updatedAt: number;
  payload: CloudVaultPayload;
}

export interface EncryptedCloudVaultEnvelope {
  schemaVersion: typeof VAULT_SCHEMA_VERSION;
  encrypted: true;
  updatedAt: number;
  kdf: 'PBKDF2-SHA-256';
  iterations: number;
  salt: string; // base64 16 bytes
  iv: string; // base64 12 bytes
  ciphertext: string; // base64 AES-256-GCM ciphertext + auth tag
}

export type CloudVaultEnvelope = UnencryptedCloudVaultEnvelope | EncryptedCloudVaultEnvelope;

export class VaultPassphraseError extends Error {
  constructor(message = 'Incorrect vault passphrase or corrupted encrypted data.') {
    super(message);
    this.name = 'VaultPassphraseError';
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function requireSubtleCrypto(): SubtleCrypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Web Crypto API is unavailable in this browser context. HTTPS or localhost is required for vault encryption.',
    );
  }
  return crypto.subtle;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const subtle = requireSubtleCrypto();
  const encoder = new TextEncoder();
  const keyMaterial = await subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export function validateVaultPassphrase(passphrase: string): void {
  if (!passphrase || passphrase.length < 6) {
    throw new VaultPassphraseError('Vault passphrase must be at least 6 characters long.');
  }
}

export async function encryptVaultPayload(
  payload: CloudVaultPayload,
  passphrase: string,
  iterations = VAULT_PBKDF2_ITERATIONS,
): Promise<EncryptedCloudVaultEnvelope> {
  validateVaultPassphrase(passphrase);
  const subtle = requireSubtleCrypto();

  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKey(passphrase, salt, iterations);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBuffer = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);

  return {
    schemaVersion: VAULT_SCHEMA_VERSION,
    encrypted: true,
    updatedAt: payload.updatedAt,
    kdf: 'PBKDF2-SHA-256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuffer)),
  };
}

export async function decryptVaultPayload(
  envelope: EncryptedCloudVaultEnvelope,
  passphrase: string,
): Promise<CloudVaultPayload> {
  if (!passphrase) {
    throw new VaultPassphraseError('Please enter your vault passphrase.');
  }
  const subtle = requireSubtleCrypto();
  const iterations =
    typeof envelope.iterations === 'number' && envelope.iterations >= 1000
      ? envelope.iterations
      : VAULT_PBKDF2_ITERATIONS;

  let salt: Uint8Array<ArrayBuffer>;
  let iv: Uint8Array<ArrayBuffer>;
  let ciphertext: Uint8Array<ArrayBuffer>;
  try {
    salt = base64ToBytes(envelope.salt);
    iv = base64ToBytes(envelope.iv);
    ciphertext = base64ToBytes(envelope.ciphertext);
  } catch {
    throw new VaultPassphraseError('Encrypted Google Drive vault appears corrupted.');
  }

  try {
    const key = await deriveAesKey(passphrase, salt, iterations);
    const decryptedBuffer = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const json = new TextDecoder().decode(decryptedBuffer);
    const parsed = JSON.parse(json) as CloudVaultPayload;
    if (!parsed || typeof parsed !== 'object' || parsed.schemaVersion !== VAULT_SCHEMA_VERSION) {
      throw new VaultPassphraseError('Decrypted vault payload is invalid.');
    }
    return parsed;
  } catch (err) {
    if (err instanceof VaultPassphraseError) throw err;
    throw new VaultPassphraseError('Incorrect vault passphrase. Please check and try again.');
  }
}

export function wrapPlainVaultEnvelope(payload: CloudVaultPayload): UnencryptedCloudVaultEnvelope {
  return {
    schemaVersion: VAULT_SCHEMA_VERSION,
    encrypted: false,
    updatedAt: payload.updatedAt,
    payload,
  };
}

export function isValidVaultEnvelope(raw: unknown): raw is CloudVaultEnvelope {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== VAULT_SCHEMA_VERSION || typeof obj.encrypted !== 'boolean') {
    return false;
  }
  if (obj.encrypted) {
    return (
      typeof obj.salt === 'string' &&
      typeof obj.iv === 'string' &&
      typeof obj.ciphertext === 'string'
    );
  }
  return Boolean(obj.payload && typeof obj.payload === 'object');
}
