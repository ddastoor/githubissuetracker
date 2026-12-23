import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, exposeVersionOnWindow, getVersionInfo, isValidSemver } from '../../src/config/version';

describe('version synchronization', () => {
  it('matches package.json version exactly', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
    ) as { version: string };
    expect(APP_VERSION).toBe(pkg.version);
    expect(isValidSemver(APP_VERSION)).toBe(true);
    exposeVersionOnWindow();
    expect(window.__APP_VERSION__).toBe(pkg.version);
  });

  it('formats GitHub release tag with leading v', () => {
    const info = getVersionInfo();
    expect(info.version).toBe(APP_VERSION);
    expect(info.tag).toBe(`v${APP_VERSION}`);
    expect(info.commit).toBeTruthy();
    expect(info.buildDate).toBeTruthy();
  });

  it('validates semver strings accurately', () => {
    expect(isValidSemver('0.1.0')).toBe(true);
    expect(isValidSemver('1.2.3')).toBe(true);
    expect(isValidSemver('v0.1.0')).toBe(false);
    expect(isValidSemver('1.2')).toBe(false);
  });

  it('keeps Android build.gradle versionName and versionCode synced with package.json', () => {
    const pkg = JSON.parse(
      readFileSync(resolve(process.cwd(), 'package.json'), 'utf-8'),
    ) as { version: string };
    const gradle = readFileSync(
      resolve(process.cwd(), 'android', 'app', 'build.gradle'),
      'utf-8',
    );
    const [major, minor, patch] = pkg.version.split('.').map(Number);
    const expectedCode = major * 10000 + minor * 100 + patch;
    expect(gradle).toContain(`versionName "${pkg.version}"`);
    expect(gradle).toContain(`versionCode ${expectedCode}`);
  });
});
