import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  getConfiguredGoogleClientId,
  STORAGE_KEYS,
  type AuthPersistence,
} from '../config/constants';
import { AuthError } from '../services/authService';
import {
  clearGoogleProfileHint,
  fetchGoogleUserProfile,
  GoogleAuthError,
  readGoogleProfileHint,
  requestGoogleAccessToken,
  revokeGoogleToken,
  saveGoogleClientIdOverride,
  saveGoogleProfileHint,
  type GoogleTokenSession,
  type GoogleUserProfile,
} from '../services/googleAuthService';
import { isNativeAndroid } from '../services/nativeBridge';
import {
  deleteVaultFile,
  GoogleDriveError,
  mergeVaultWithLocal,
  readVaultEnvelope,
  writeVaultEnvelope,
  type LocalSyncState,
} from '../services/googleDriveVaultService';
import {
  listDrafts,
  readDeletedDraftTombstones,
  replaceDraftsFromSync,
  subscribeDraftChanges,
} from '../services/storage/draftService';
import {
  decryptVaultPayload,
  encryptVaultPayload,
  validateVaultPassphrase,
  VaultPassphraseError,
  wrapPlainVaultEnvelope,
  type CloudVaultPayload,
  type EncryptedCloudVaultEnvelope,
} from '../services/vaultCrypto';
import { useAuth } from './AuthContext';
import { useSettings } from './SettingsContext';

export type GoogleSyncStatus =
  | 'disconnected'
  | 'connecting'
  | 'locked_needs_passphrase'
  | 'needs_github_pat'
  | 'syncing'
  | 'synced'
  | 'reconnect_needed'
  | 'error';

interface GoogleSyncContextValue {
  status: GoogleSyncStatus;
  profile: GoogleUserProfile | null;
  isEncrypted: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  configuredClientId: string;
  setClientIdOverride: (clientId: string) => void;
  signInWithGoogle: (opts?: {
    clientIdOverride?: string;
    prompt?: '' | 'consent' | 'select_account';
  }) => Promise<void>;
  unlockVault: (passphrase: string) => Promise<void>;
  cancelVaultUnlock: () => void;
  completeFirstTimePatSetup: (pat: string, persistence: AuthPersistence) => Promise<void>;
  syncNow: () => Promise<void>;
  reconnectGoogle: () => Promise<void>;
  enableVaultEncryption: (passphrase: string) => Promise<void>;
  changeVaultPassphrase: (newPassphrase: string) => Promise<void>;
  disableVaultEncryption: () => Promise<void>;
  disconnectGoogle: () => Promise<void>;
  deleteCloudBackup: () => Promise<void>;
  clearSyncError: () => void;
}

const GoogleSyncContext = createContext<GoogleSyncContextValue | null>(null);

const AUTO_SYNC_DEBOUNCE_MS = 1500;

function readInitialPersistenceForSync(): AuthPersistence {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.AUTH_PERSISTENCE);
    if (raw === 'session' || raw === 'persistent') return raw;
  } catch {
    // Ignore storage issues
  }
  // Restoring from Google Account defaults to persistent device storage unless user explicitly chose session
  return 'persistent';
}

export function GoogleSyncProvider({ children }: { children: ReactNode }) {
  const {
    status: authStatus,
    session,
    authUpdatedAt,
    authRevision,
    preferredPersistence,
    login,
    loginFromSync,
  } = useAuth();
  const {
    settings,
    settingsUpdatedAt,
    settingsRevision,
    replaceSettingsFromSync,
  } = useSettings();

  const [configuredClientId, setConfiguredClientId] = useState<string>(() =>
    getConfiguredGoogleClientId(),
  );
  const [profile, setProfile] = useState<GoogleUserProfile | null>(() => readGoogleProfileHint());
  const [status, setStatus] = useState<GoogleSyncStatus>(() =>
    readGoogleProfileHint() ? 'reconnect_needed' : 'disconnected',
  );
  const [isEncrypted, setIsEncrypted] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Sensitive secrets stay strictly in memory (never written to localStorage/sessionStorage)
  const googleTokenRef = useRef<GoogleTokenSession | null>(null);
  const vaultFileIdRef = useRef<string | null>(null);
  const vaultPassphraseRef = useRef<string | null>(null);
  const pendingEncryptedEnvelopeRef = useRef<EncryptedCloudVaultEnvelope | null>(null);
  const forceConsentNextRef = useRef<boolean>(false);
  const syncInFlightRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<number | null>(null);
  const prevAuthStatusRef = useRef(authStatus);

  // Always keep latest reactive values accessible inside async callbacks without stale closures
  const latestRef = useRef({
    session,
    authUpdatedAt,
    preferredPersistence,
    settings,
    settingsUpdatedAt,
    profile,
    status,
    configuredClientId,
  });
  latestRef.current = {
    session,
    authUpdatedAt,
    preferredPersistence,
    settings,
    settingsUpdatedAt,
    profile,
    status,
    configuredClientId,
  };

  // Clear in-memory Google token & local hint when user signs out of GitHub (leaving Drive backup intact!)
  useEffect(() => {
    const prev = prevAuthStatusRef.current;
    prevAuthStatusRef.current = authStatus;

    if (prev === 'authenticated' && authStatus === 'unauthenticated') {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const tokenToRevoke = googleTokenRef.current?.accessToken;
      googleTokenRef.current = null;
      vaultFileIdRef.current = null;
      vaultPassphraseRef.current = null;
      pendingEncryptedEnvelopeRef.current = null;
      clearGoogleProfileHint();
      setProfile(null);
      setIsEncrypted(false);
      setLastSyncedAt(null);
      setSyncError(null);
      setStatus('disconnected');
      if (tokenToRevoke) {
        void revokeGoogleToken(tokenToRevoke);
      }
    } else if (
      prev === 'initializing' &&
      authStatus === 'unauthenticated' &&
      latestRef.current.status === 'reconnect_needed'
    ) {
      // Fresh unauthenticated boot shouldn't show a stale reconnect pill on the Login page
      clearGoogleProfileHint();
      setProfile(null);
      setStatus('disconnected');
    }
  }, [authStatus]);

  const setClientIdOverride = useCallback((clientId: string) => {
    saveGoogleClientIdOverride(clientId);
    setConfiguredClientId(getConfiguredGoogleClientId());
  }, []);

  const clearSyncError = useCallback(() => setSyncError(null), []);

  const gatherLocalSyncState = useCallback(
    async (tokenOverride?: { token: string; updatedAt: number }): Promise<LocalSyncState> => {
      const { drafts } = await listDrafts();
      const deletedDraftIds = readDeletedDraftTombstones();
      const cur = latestRef.current;
      return {
        githubToken: tokenOverride ? tokenOverride.token : (cur.session?.token ?? null),
        githubTokenUpdatedAt: tokenOverride ? tokenOverride.updatedAt : cur.authUpdatedAt,
        settings: cur.settings,
        settingsUpdatedAt: cur.settingsUpdatedAt,
        drafts,
        deletedDraftIds,
      };
    },
    [],
  );

  const pushPayloadToDrive = useCallback(
    async (
      accessToken: string,
      payload: CloudVaultPayload,
      passphraseOverride?: string | null,
    ): Promise<void> => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const effectivePassphrase =
        passphraseOverride !== undefined ? passphraseOverride : vaultPassphraseRef.current;
      const envelope = effectivePassphrase
        ? await encryptVaultPayload(payload, effectivePassphrase)
        : wrapPlainVaultEnvelope(payload);
      const meta = await writeVaultEnvelope(accessToken, envelope, vaultFileIdRef.current);
      vaultFileIdRef.current = meta.id;
      setIsEncrypted(Boolean(effectivePassphrase));
      setLastSyncedAt(Date.now());
      setSyncError(null);
      setStatus('synced');
    },
    [],
  );

  const ensureValidGoogleToken = useCallback(
    async (allowInteractive: boolean): Promise<string | null> => {
      const existing = googleTokenRef.current;
      if (existing && Date.now() < existing.expiresAt - 60_000) {
        return existing.accessToken;
      }

      const clientId = latestRef.current.configuredClientId.trim();
      if (!clientId && !isNativeAndroid()) {
        setStatus('reconnect_needed');
        setSyncError('Google OAuth Client ID is not configured.');
        return null;
      }

      const loginHint = latestRef.current.profile?.email;
      try {
        const renewed = await requestGoogleAccessToken({
          clientId,
          prompt: '',
          loginHint,
        });
        googleTokenRef.current = renewed;
        return renewed.accessToken;
      } catch (err) {
        if (
          allowInteractive &&
          err instanceof GoogleAuthError &&
          (err.code === 'interaction_required' || err.code === 'popup_closed')
        ) {
          const interactive = await requestGoogleAccessToken({
            clientId,
            prompt: 'select_account',
            loginHint,
          });
          googleTokenRef.current = interactive;
          return interactive.accessToken;
        }
        googleTokenRef.current = null;
        setStatus('reconnect_needed');
        return null;
      }
    },
    [],
  );

  const applyMergedAndMaybePush = useCallback(
    async (
      accessToken: string,
      remotePayload: CloudVaultPayload | null,
      forcePush = false,
    ): Promise<void> => {
      const localState = await gatherLocalSyncState();
      const merged = mergeVaultWithLocal(localState, remotePayload);

      // Apply merged settings & text drafts locally (preserving local binary attachments)
      replaceSettingsFromSync(merged.settings, merged.settingsUpdatedAt);
      await replaceDraftsFromSync(merged.mergedDrafts, merged.deletedDraftIds);

      // Handle GitHub PAT hydration
      const curSession = latestRef.current.session;
      if (merged.githubToken) {
        if (!curSession || curSession.token !== merged.githubToken) {
          try {
            const targetPersistence = readInitialPersistenceForSync();
            await loginFromSync(
              merged.githubToken,
              targetPersistence,
              merged.githubTokenUpdatedAt,
            );
          } catch (err) {
            if (err instanceof AuthError && err.code === 'expired_or_revoked') {
              setSyncError(
                'Your GitHub token saved in Google Drive has expired or been revoked. Paste a fresh GitHub PAT below to update your cloud backup.',
              );
              setStatus('needs_github_pat');
              return;
            }
            throw err;
          }
        }
      } else {
        // First-time Google user without a GitHub PAT yet
        setSyncError(null);
        setStatus('needs_github_pat');
        return;
      }

      if (forcePush || merged.needsRemotePush || !remotePayload) {
        await pushPayloadToDrive(accessToken, merged.payload);
      } else {
        setLastSyncedAt(Date.now());
        setSyncError(null);
        setStatus('synced');
      }
    },
    [gatherLocalSyncState, loginFromSync, pushPayloadToDrive, replaceSettingsFromSync],
  );

  const syncWithAccessToken = useCallback(
    async (accessToken: string, forcePush = false): Promise<void> => {
      const remote = await readVaultEnvelope(accessToken);
      if (!remote) {
        vaultFileIdRef.current = null;
        setIsEncrypted(false);
        await applyMergedAndMaybePush(accessToken, null, forcePush);
        return;
      }

      vaultFileIdRef.current = remote.file.id;
      if (remote.envelope.encrypted) {
        setIsEncrypted(true);
        const cachedPassphrase = vaultPassphraseRef.current;
        if (cachedPassphrase) {
          try {
            const decrypted = await decryptVaultPayload(remote.envelope, cachedPassphrase);
            pendingEncryptedEnvelopeRef.current = null;
            await applyMergedAndMaybePush(accessToken, decrypted, forcePush);
            return;
          } catch {
            // Passphrase may have been changed on another device — ask user to unlock
            vaultPassphraseRef.current = null;
          }
        }
        pendingEncryptedEnvelopeRef.current = remote.envelope;
        setSyncError(null);
        setStatus('locked_needs_passphrase');
        return;
      }

      setIsEncrypted(false);
      vaultPassphraseRef.current = null;
      pendingEncryptedEnvelopeRef.current = null;
      await applyMergedAndMaybePush(accessToken, remote.envelope.payload, forcePush);
    },
    [applyMergedAndMaybePush],
  );

  const signInWithGoogle = useCallback(
    async (opts?: { clientIdOverride?: string; prompt?: '' | 'consent' | 'select_account' }) => {
      if (opts?.clientIdOverride !== undefined) {
        saveGoogleClientIdOverride(opts.clientIdOverride);
        setConfiguredClientId(getConfiguredGoogleClientId());
      }

      const clientId = (opts?.clientIdOverride ?? getConfiguredGoogleClientId()).trim();
      if (!clientId && !isNativeAndroid()) {
        setSyncError(
          'Google OAuth Client ID is not configured yet. Follow the setup guide or paste your Client ID below.',
        );
        return;
      }

      setSyncError(null);
      setStatus('connecting');

      try {
        let shouldForceConsent = forceConsentNextRef.current;
        try {
          if (window.sessionStorage.getItem('git_google_force_consent') === '1') {
            shouldForceConsent = true;
          }
        } catch {
          // Ignore storage restrictions
        }

        const tokenSession = await requestGoogleAccessToken({
          clientId,
          prompt: opts?.prompt ?? (shouldForceConsent ? 'consent' : 'select_account'),
          loginHint: latestRef.current.profile?.email,
        });
        forceConsentNextRef.current = false;
        try {
          window.sessionStorage.removeItem('git_google_force_consent');
        } catch {
          // Ignore
        }
        googleTokenRef.current = tokenSession;

        const userProfile = await fetchGoogleUserProfile(tokenSession.accessToken);
        setProfile(userProfile);
        saveGoogleProfileHint(userProfile);

        setStatus('syncing');
        await syncWithAccessToken(tokenSession.accessToken);
      } catch (err) {
        if (
          (err instanceof GoogleAuthError && err.code === 'missing_drive_scope') ||
          (err instanceof GoogleDriveError && err.code === 'forbidden' && /scope/i.test(err.message))
        ) {
          forceConsentNextRef.current = true;
          try {
            window.sessionStorage.setItem('git_google_force_consent', '1');
          } catch {
            // Ignore
          }
        }
        if (err instanceof GoogleAuthError && err.code === 'popup_closed') {
          setSyncError(err.message);
          setStatus(latestRef.current.profile ? 'reconnect_needed' : 'disconnected');
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to connect to Google Cloud Sync.';
        setSyncError(message);
        setStatus(latestRef.current.profile ? 'error' : 'disconnected');
      }
    },
    [syncWithAccessToken],
  );

  const unlockVault = useCallback(
    async (passphrase: string) => {
      const pending = pendingEncryptedEnvelopeRef.current;
      if (!pending) {
        setSyncError('No locked vault found. Please reconnect to Google.');
        setStatus('disconnected');
        return;
      }

      setSyncError(null);
      try {
        const decrypted = await decryptVaultPayload(pending, passphrase);
        const accessToken = await ensureValidGoogleToken(true);
        if (!accessToken) {
          setSyncError('Google session expired before unlock completed. Please sign in again.');
          setStatus('reconnect_needed');
          return;
        }
        vaultPassphraseRef.current = passphrase;
        pendingEncryptedEnvelopeRef.current = null;
        setStatus('syncing');
        await applyMergedAndMaybePush(accessToken, decrypted);
      } catch (err) {
        if (err instanceof VaultPassphraseError) {
          setSyncError(err.message);
          setStatus('locked_needs_passphrase');
          return;
        }
        setSyncError(err instanceof Error ? err.message : 'Failed to unlock Google vault.');
        setStatus('locked_needs_passphrase');
      }
    },
    [applyMergedAndMaybePush, ensureValidGoogleToken],
  );

  const cancelVaultUnlock = useCallback(() => {
    const token = googleTokenRef.current?.accessToken;
    googleTokenRef.current = null;
    pendingEncryptedEnvelopeRef.current = null;
    vaultPassphraseRef.current = null;
    vaultFileIdRef.current = null;
    clearGoogleProfileHint();
    setProfile(null);
    setIsEncrypted(false);
    setSyncError(null);
    setStatus('disconnected');
    if (token) void revokeGoogleToken(token);
  }, []);

  const completeFirstTimePatSetup = useCallback(
    async (pat: string, persistence: AuthPersistence) => {
      setSyncError(null);
      await login(pat, persistence);

      const accessToken = await ensureValidGoogleToken(true);
      if (!accessToken) {
        setStatus('reconnect_needed');
        return;
      }

      setStatus('syncing');
      try {
        const now = Date.now();
        const localState = await gatherLocalSyncState({ token: pat.trim(), updatedAt: now });
        const merged = mergeVaultWithLocal(localState, null, now);
        await pushPayloadToDrive(accessToken, merged.payload);
      } catch (err) {
        if (err instanceof GoogleDriveError && err.code === 'unauthorized') {
          googleTokenRef.current = null;
          setStatus('reconnect_needed');
          return;
        }
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Signed into GitHub, but failed to save your initial backup to Google Drive.',
        );
        setStatus('error');
      }
    },
    [ensureValidGoogleToken, gatherLocalSyncState, login, pushPayloadToDrive],
  );

  const runSyncCycle = useCallback(
    async (allowInteractive: boolean, forcePush = false) => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (syncInFlightRef.current) return;
      if (!latestRef.current.session) return;

      syncInFlightRef.current = true;
      setSyncError(null);
      setStatus('syncing');

      try {
        const accessToken = await ensureValidGoogleToken(allowInteractive);
        if (!accessToken) return;

        try {
          await syncWithAccessToken(accessToken, forcePush);
        } catch (err) {
          if (err instanceof GoogleDriveError && err.code === 'unauthorized') {
            // Token expired mid-flight -> attempt silent renewal once without logging out of GitHub
            googleTokenRef.current = null;
            const renewed = await ensureValidGoogleToken(allowInteractive);
            if (!renewed) {
              setStatus('reconnect_needed');
              return;
            }
            await syncWithAccessToken(renewed, forcePush);
            return;
          }
          throw err;
        }
      } catch (err) {
        if (err instanceof GoogleDriveError && err.code === 'unauthorized') {
          googleTokenRef.current = null;
          setStatus('reconnect_needed');
          return;
        }
        setSyncError(err instanceof Error ? err.message : 'Google Drive sync failed.');
        setStatus('error');
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [ensureValidGoogleToken, syncWithAccessToken],
  );

  const syncNow = useCallback(async () => {
    await runSyncCycle(true, true);
  }, [runSyncCycle]);

  const reconnectGoogle = useCallback(async () => {
    await signInWithGoogle({ prompt: 'select_account' });
  }, [signInWithGoogle]);

  const enableVaultEncryption = useCallback(
    async (passphrase: string) => {
      validateVaultPassphrase(passphrase);
      setSyncError(null);
      const accessToken = await ensureValidGoogleToken(true);
      if (!accessToken) {
        throw new Error('Reconnect Google Sync before enabling vault encryption.');
      }

      setStatus('syncing');
      try {
        const localState = await gatherLocalSyncState();
        const merged = mergeVaultWithLocal(localState, null);
        await pushPayloadToDrive(accessToken, merged.payload, passphrase);
        vaultPassphraseRef.current = passphrase;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to enable vault encryption.';
        setSyncError(msg);
        setStatus('error');
        throw err;
      }
    },
    [ensureValidGoogleToken, gatherLocalSyncState, pushPayloadToDrive],
  );

  const changeVaultPassphrase = useCallback(
    async (newPassphrase: string) => {
      await enableVaultEncryption(newPassphrase);
    },
    [enableVaultEncryption],
  );

  const disableVaultEncryption = useCallback(async () => {
    setSyncError(null);
    const accessToken = await ensureValidGoogleToken(true);
    if (!accessToken) {
      throw new Error('Reconnect Google Sync before disabling vault encryption.');
    }

    setStatus('syncing');
    try {
      const localState = await gatherLocalSyncState();
      const merged = mergeVaultWithLocal(localState, null);
      await pushPayloadToDrive(accessToken, merged.payload, null);
      vaultPassphraseRef.current = null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to disable vault encryption.';
      setSyncError(msg);
      setStatus('error');
      throw err;
    }
  }, [ensureValidGoogleToken, gatherLocalSyncState, pushPayloadToDrive]);

  const disconnectGoogle = useCallback(async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    const token = googleTokenRef.current?.accessToken;
    googleTokenRef.current = null;
    vaultFileIdRef.current = null;
    vaultPassphraseRef.current = null;
    pendingEncryptedEnvelopeRef.current = null;
    clearGoogleProfileHint();
    setProfile(null);
    setIsEncrypted(false);
    setLastSyncedAt(null);
    setSyncError(null);
    setStatus('disconnected');
    if (token) {
      await revokeGoogleToken(token);
    }
  }, []);

  const deleteCloudBackup = useCallback(async () => {
    setSyncError(null);
    const accessToken = await ensureValidGoogleToken(true);
    if (!accessToken) {
      throw new Error('Please reconnect your Google account first to delete your cloud backup.');
    }

    setStatus('syncing');
    try {
      await deleteVaultFile(accessToken, vaultFileIdRef.current);
      await disconnectGoogle();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not delete Google Drive cloud backup.';
      setSyncError(msg);
      setStatus('error');
      throw err;
    }
  }, [disconnectGoogle, ensureValidGoogleToken]);

  const scheduleDebouncedSync = useCallback(() => {
    if (latestRef.current.status !== 'synced' || !latestRef.current.session) return;
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void runSyncCycle(false, true);
    }, AUTO_SYNC_DEBOUNCE_MS);
  }, [runSyncCycle]);

  // Trigger debounced background sync when user edits settings or updates GitHub PAT locally
  useEffect(() => {
    if (settingsRevision === 0 && authRevision === 0) return;
    scheduleDebouncedSync();
  }, [settingsRevision, authRevision, scheduleDebouncedSync]);

  // Trigger debounced background sync when user saves or deletes a draft locally
  useEffect(() => {
    return subscribeDraftChanges(() => {
      scheduleDebouncedSync();
    });
  }, [scheduleDebouncedSync]);

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const value = useMemo<GoogleSyncContextValue>(
    () => ({
      status,
      profile,
      isEncrypted,
      lastSyncedAt,
      syncError,
      configuredClientId,
      setClientIdOverride,
      signInWithGoogle,
      unlockVault,
      cancelVaultUnlock,
      completeFirstTimePatSetup,
      syncNow,
      reconnectGoogle,
      enableVaultEncryption,
      changeVaultPassphrase,
      disableVaultEncryption,
      disconnectGoogle,
      deleteCloudBackup,
      clearSyncError,
    }),
    [
      status,
      profile,
      isEncrypted,
      lastSyncedAt,
      syncError,
      configuredClientId,
      setClientIdOverride,
      signInWithGoogle,
      unlockVault,
      cancelVaultUnlock,
      completeFirstTimePatSetup,
      syncNow,
      reconnectGoogle,
      enableVaultEncryption,
      changeVaultPassphrase,
      disableVaultEncryption,
      disconnectGoogle,
      deleteCloudBackup,
      clearSyncError,
    ],
  );

  return <GoogleSyncContext.Provider value={value}>{children}</GoogleSyncContext.Provider>;
}

export function useGoogleSync(): GoogleSyncContextValue {
  const ctx = useContext(GoogleSyncContext);
  if (!ctx) throw new Error('useGoogleSync must be used inside GoogleSyncProvider');
  return ctx;
}
