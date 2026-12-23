import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { initNativeShareBridge } from '../services/nativeBridge';
import {
  deletePendingShare,
  enqueueIncomingShare,
  getLatestPendingShare,
  subscribePendingShareChanges,
  type PendingShareRecord,
} from '../services/shareQueueService';

interface ShareReceiveContextValue {
  pendingShare: PendingShareRecord | null;
  dismissPendingShare: () => Promise<void>;
  removeFileAtIndex: (index: number) => Promise<void>;
  refreshPendingShare: () => Promise<void>;
  modalOpen: boolean;
  setModalOpen: (open: boolean) => void;
}

const ShareReceiveContext = createContext<ShareReceiveContextValue | null>(null);

export function ShareReceiveProvider({ children }: { children: ReactNode }) {
  const [pendingShare, setPendingShare] = useState<PendingShareRecord | null>(null);
  const [modalOpen, setModalOpen] = useState<boolean>(false);

  const refreshPendingShare = useCallback(async () => {
    const latest = await getLatestPendingShare();
    setPendingShare(latest);
    setModalOpen(Boolean(latest));
  }, []);

  useEffect(() => {
    let active = true;
    let cleanupNative: (() => void) | null = null;

    void refreshPendingShare();

    const unsubscribe = subscribePendingShareChanges(() => {
      if (!active) return;
      void refreshPendingShare();
    });

    void initNativeShareBridge().then((dispose) => {
      if (!active) {
        dispose();
      } else {
        cleanupNative = dispose;
      }
    });

    return () => {
      active = false;
      unsubscribe();
      cleanupNative?.();
    };
  }, [refreshPendingShare]);

  const dismissPendingShare = useCallback(async () => {
    const current = pendingShare;
    setModalOpen(false);
    setPendingShare(null);
    if (current) {
      await deletePendingShare(current.id);
    }
  }, [pendingShare]);

  const removeFileAtIndex = useCallback(
    async (index: number) => {
      if (!pendingShare) return;
      const nextFiles = pendingShare.files.filter((_, i) => i !== index);
      if (
        nextFiles.length === 0 &&
        !pendingShare.title?.trim() &&
        !pendingShare.text?.trim() &&
        !pendingShare.url?.trim()
      ) {
        await deletePendingShare(pendingShare.id);
        setPendingShare(null);
        setModalOpen(false);
        return;
      }
      const updated = await enqueueIncomingShare({
        ...pendingShare,
        files: nextFiles,
      });
      setPendingShare(updated);
    },
    [pendingShare],
  );

  const value = useMemo<ShareReceiveContextValue>(
    () => ({
      pendingShare,
      dismissPendingShare,
      removeFileAtIndex,
      refreshPendingShare,
      modalOpen,
      setModalOpen,
    }),
    [
      pendingShare,
      dismissPendingShare,
      removeFileAtIndex,
      refreshPendingShare,
      modalOpen,
    ],
  );

  return (
    <ShareReceiveContext.Provider value={value}>{children}</ShareReceiveContext.Provider>
  );
}

export function useShareReceive(): ShareReceiveContextValue {
  const ctx = useContext(ShareReceiveContext);
  if (!ctx) {
    throw new Error('useShareReceive must be used within ShareReceiveProvider');
  }
  return ctx;
}
