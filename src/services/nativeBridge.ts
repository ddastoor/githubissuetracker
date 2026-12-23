import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  enqueueIncomingShare,
  type PendingShareFile,
  type PendingShareRecord,
} from './shareQueueService';

export interface NativeSharedFileDescriptor {
  path: string;
  name: string;
  mimeType: string;
  size: number;
}

export interface NativeSharePayload {
  id: string;
  receivedAt: number;
  title?: string;
  text?: string;
  url?: string;
  files: NativeSharedFileDescriptor[];
  warnings?: string[];
}

interface ShareIntentPluginInterface {
  getPendingShare(): Promise<{ share: NativeSharePayload | null }>;
  clearPendingShare(options?: { id?: string }): Promise<void>;
  addListener(
    eventName: 'shareReceived',
    listenerFunc: (payload: NativeSharePayload) => void,
  ): Promise<PluginListenerHandle>;
}

export interface NativeGoogleAuthResult {
  accessToken: string;
  grantedScopes?: string[];
  expiresIn?: number;
}

interface NativeGoogleAuthPluginInterface {
  authorize(): Promise<NativeGoogleAuthResult>;
}

const ShareIntentPlugin = registerPlugin<ShareIntentPluginInterface>('ShareIntent');
const NativeGoogleAuthPlugin = registerPlugin<NativeGoogleAuthPluginInterface>('NativeGoogleAuth');

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function authorizeNativeAndroidGoogle(): Promise<NativeGoogleAuthResult> {
  return NativeGoogleAuthPlugin.authorize();
}

async function materializeNativeShare(
  payload: NativeSharePayload,
): Promise<PendingShareRecord | null> {
  const files: PendingShareFile[] = [];
  const warnings: string[] = [...(payload.warnings ?? [])];

  for (const descriptor of payload.files ?? []) {
    try {
      const localUrl = Capacitor.convertFileSrc(descriptor.path);
      const response = await fetch(localUrl);
      if (!response.ok) {
        warnings.push(`Could not read shared file "${descriptor.name}".`);
        continue;
      }
      const blob = await response.blob();
      const type = descriptor.mimeType || blob.type || 'application/octet-stream';
      files.push({
        name: descriptor.name,
        type,
        size: blob.size || descriptor.size,
        blob: blob.type === type ? blob : new Blob([blob], { type }),
      });
    } catch {
      warnings.push(`Could not load shared file "${descriptor.name}".`);
    }
  }

  if (files.length === 0 && !payload.title && !payload.text && !payload.url && warnings.length === 0) {
    return null;
  }

  const saved = await enqueueIncomingShare({
    id: payload.id,
    receivedAt: payload.receivedAt || Date.now(),
    source: 'android-native',
    title: payload.title,
    text: payload.text,
    url: payload.url,
    files,
    warnings: warnings.length > 0 ? warnings : undefined,
  });

  try {
    await ShareIntentPlugin.clearPendingShare({ id: payload.id });
  } catch {
    // Non-fatal cache cleanup
  }

  return saved;
}

export async function initNativeShareBridge(): Promise<() => void> {
  if (!isNativeAndroid()) {
    return () => {};
  }

  const processedIds = new Set<string>();
  const handlePayload = async (payload: NativeSharePayload | null) => {
    if (!payload || !payload.id || processedIds.has(payload.id)) return;
    processedIds.add(payload.id);
    await materializeNativeShare(payload);
  };

  let handle: PluginListenerHandle | null = null;
  try {
    handle = await ShareIntentPlugin.addListener('shareReceived', (payload) => {
      void handlePayload(payload);
    });
  } catch {
    // Ignore if plugin unavailable
  }

  try {
    const res = await ShareIntentPlugin.getPendingShare();
    if (res?.share) {
      await handlePayload(res.share);
    }
  } catch {
    // Ignore
  }

  return () => {
    if (handle) {
      void handle.remove();
    }
  };
}

export async function syncAndroidStatusBar(effectiveTheme: 'light' | 'dark'): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await StatusBar.setStyle({
      style: effectiveTheme === 'dark' ? Style.Dark : Style.Light,
    });
    await StatusBar.setBackgroundColor({
      color: effectiveTheme === 'dark' ? '#0b1120' : '#f8fafc',
    });
  } catch {
    // Non-fatal on older WebViews
  }
}

export function registerAndroidBackButton(onBack: () => void): () => void {
  if (!isNativeAndroid()) {
    return () => {};
  }

  let handle: PluginListenerHandle | null = null;
  let disposed = false;

  void CapacitorApp.addListener('backButton', () => {
    onBack();
  }).then((h) => {
    if (disposed) {
      void h.remove();
    } else {
      handle = h;
    }
  });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
    }
  };
}

export function exitAndroidApp(): void {
  if (!isNativeAndroid()) return;
  void CapacitorApp.exitApp();
}
