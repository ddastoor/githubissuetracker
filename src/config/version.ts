export interface AppVersionInfo {
  version: string;
  tag: string;
  buildDate: string;
  commit: string;
}

export const APP_VERSION: string = __APP_VERSION__;
export const BUILD_DATE: string = __BUILD_DATE__;
export const GIT_COMMIT: string = __GIT_COMMIT__;

export function getVersionInfo(): AppVersionInfo {
  return {
    version: APP_VERSION,
    tag: `v${APP_VERSION}`,
    buildDate: BUILD_DATE,
    commit: GIT_COMMIT,
  };
}

export function isValidSemver(value: string): boolean {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value);
}

export function exposeVersionOnWindow(): void {
  if (typeof window !== 'undefined') {
    window.__APP_VERSION__ = APP_VERSION;
  }
}
