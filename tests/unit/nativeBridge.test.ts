import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPendingShares,
  getLatestPendingShare,
} from '../../src/services/shareQueueService';
import { resetDbConnectionForTests } from '../../src/services/storage/indexedDb';

const {
  isNativePlatformMock,
  getPlatformMock,
  convertFileSrcMock,
  getPendingShareMock,
  clearPendingShareMock,
  addShareListenerMock,
  authorizeMock,
  setStyleMock,
  setBgColorMock,
  addBackListenerMock,
  exitAppMock,
} = vi.hoisted(() => ({
  isNativePlatformMock: vi.fn(() => false),
  getPlatformMock: vi.fn(() => 'web'),
  convertFileSrcMock: vi.fn((p: string) => `https://localhost/_capacitor_file_${p}`),
  getPendingShareMock: vi.fn(),
  clearPendingShareMock: vi.fn(),
  addShareListenerMock: vi.fn(),
  authorizeMock: vi.fn(),
  setStyleMock: vi.fn(),
  setBgColorMock: vi.fn(),
  addBackListenerMock: vi.fn(),
  exitAppMock: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: isNativePlatformMock,
    getPlatform: getPlatformMock,
    convertFileSrc: convertFileSrcMock,
  },
  registerPlugin: (name: string) => {
    if (name === 'ShareIntent') {
      return {
        getPendingShare: getPendingShareMock,
        clearPendingShare: clearPendingShareMock,
        addListener: addShareListenerMock,
      };
    }
    return {
      authorize: authorizeMock,
    };
  },
}));

vi.mock('@capacitor/status-bar', () => ({
  StatusBar: {
    setStyle: setStyleMock,
    setBackgroundColor: setBgColorMock,
  },
  Style: { Dark: 'DARK', Light: 'LIGHT' },
}));

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: addBackListenerMock,
    exitApp: exitAppMock,
  },
}));

import {
  authorizeNativeAndroidGoogle,
  exitAndroidApp,
  initNativeShareBridge,
  isCapacitorNative,
  isNativeAndroid,
  registerAndroidBackButton,
  syncAndroidStatusBar,
} from '../../src/services/nativeBridge';

describe('nativeBridge', () => {
  beforeEach(async () => {
    resetDbConnectionForTests();
    await clearPendingShares();
    vi.clearAllMocks();
    isNativePlatformMock.mockReturnValue(false);
    getPlatformMock.mockReturnValue('web');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects web vs native Android platforms safely and no-ops native helpers on web', async () => {
    expect(isCapacitorNative()).toBe(false);
    expect(isNativeAndroid()).toBe(false);

    const disposeShare = await initNativeShareBridge();
    disposeShare();
    await syncAndroidStatusBar('dark');
    const disposeBack = registerAndroidBackButton(vi.fn());
    disposeBack();
    exitAndroidApp();

    expect(getPendingShareMock).not.toHaveBeenCalled();
    expect(setStyleMock).not.toHaveBeenCalled();
    expect(addBackListenerMock).not.toHaveBeenCalled();
    expect(exitAppMock).not.toHaveBeenCalled();
  });

  it('materializes cold-start native Android share files into IndexedDB and cleans up native cache', async () => {
    isNativePlatformMock.mockReturnValue(true);
    getPlatformMock.mockReturnValue('android');
    expect(isCapacitorNative()).toBe(true);
    expect(isNativeAndroid()).toBe(true);

    const removeListener = vi.fn().mockResolvedValue(undefined);
    addShareListenerMock.mockResolvedValue({ remove: removeListener });
    clearPendingShareMock.mockResolvedValue(undefined);
    getPendingShareMock.mockResolvedValue({
      share: {
        id: 'native-share-42',
        receivedAt: 1700000000000,
        title: 'Pixel screenshot',
        text: 'Check header',
        files: [
          {
            path: '/data/cache/shared_incoming/native-share-42/1-screen.png',
            name: 'screen.png',
            mimeType: 'image/png',
            size: 4,
          },
        ],
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(new Uint8Array([137, 80, 78, 71]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
      ),
    );

    const dispose = await initNativeShareBridge();

    const stored = await getLatestPendingShare();
    expect(stored?.id).toBe('native-share-42');
    expect(stored?.source).toBe('android-native');
    expect(stored?.files).toHaveLength(1);
    expect(stored?.files[0].name).toBe('screen.png');
    expect(clearPendingShareMock).toHaveBeenCalledWith({ id: 'native-share-42' });

    dispose();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it('bridges StatusBar, Back button, exitApp, and NativeGoogleAuth on Android', async () => {
    isNativePlatformMock.mockReturnValue(true);
    getPlatformMock.mockReturnValue('android');

    authorizeMock.mockResolvedValue({ accessToken: 'ya29.native', expiresIn: 3500 });
    const authRes = await authorizeNativeAndroidGoogle();
    expect(authRes.accessToken).toBe('ya29.native');

    await syncAndroidStatusBar('dark');
    expect(setStyleMock).toHaveBeenCalledWith({ style: 'DARK' });
    expect(setBgColorMock).toHaveBeenCalledWith({ color: '#0b1120' });

    const capturedCallbacks: Array<() => void> = [];
    const removeBack = vi.fn().mockResolvedValue(undefined);
    addBackListenerMock.mockImplementation((_evt: string, cb: () => void) => {
      capturedCallbacks.push(cb);
      return Promise.resolve({ remove: removeBack });
    });

    const onBack = vi.fn();
    const disposeBack = registerAndroidBackButton(onBack);
    await Promise.resolve();
    capturedCallbacks[0]?.();
    expect(onBack).toHaveBeenCalledTimes(1);
    disposeBack();
    expect(removeBack).toHaveBeenCalledTimes(1);

    exitAndroidApp();
    expect(exitAppMock).toHaveBeenCalledTimes(1);
  });
});
