export function registerAppShellServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) return;

  window.addEventListener('load', () => {
    const swUrl = new URL('./sw.js', window.location.href).toString();
    navigator.serviceWorker.register(swUrl).catch(() => {
      // Service worker registration is optional; app works identically without it.
    });
  });
}
