#!/usr/bin/env node
/**
 * Builds the Capacitor 7 Android APK (release or debug) using the exact same React SPA.
 *
 * Usage:
 *   node scripts/build-android.mjs --mode release
 *   node scripts/build-android.mjs --mode debug
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const androidDir = resolve(rootDir, 'android');
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf-8'));

function parseMode(argv) {
  const idx = argv.indexOf('--mode');
  const val = idx >= 0 ? argv[idx + 1] : 'release';
  if (val !== 'release' && val !== 'debug') {
    throw new Error(`Invalid --mode "${val}". Use "release" or "debug".`);
  }
  return val;
}

function loadSigningEnvIfPresent(env) {
  if (env.ANDROID_KEYSTORE_FILE) return env;
  const localEnvPath = resolve(homedir(), '.android-keys', 'githubissuetracker-signing.env');
  if (!existsSync(localEnvPath)) return env;

  const lines = readFileSync(localEnvPath, 'utf-8').split(/\r?\n/);
  const next = { ...env };
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!next[key]) next[key] = val;
  }
  return next;
}

function resolveToolchainEnv() {
  let env = loadSigningEnvIfPresent({ ...process.env });

  if (!env.JAVA_HOME) {
    const candidateJdk = resolve(homedir(), '.local', 'jdk-21');
    if (existsSync(candidateJdk)) env.JAVA_HOME = candidateJdk;
  }
  if (!env.ANDROID_HOME) {
    const candidateSdk = resolve(homedir(), 'Android', 'Sdk');
    if (existsSync(candidateSdk)) env.ANDROID_HOME = candidateSdk;
  }
  if (env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
    env.ANDROID_SDK_ROOT = env.ANDROID_HOME;
  }

  const pathParts = [];
  if (env.JAVA_HOME) pathParts.push(resolve(env.JAVA_HOME, 'bin'));
  pathParts.push(resolve(homedir(), '.local', 'bin'));
  if (env.PATH) pathParts.push(env.PATH);
  env.PATH = pathParts.join(':');

  return env;
}

function findApksigner(androidHome) {
  if (!androidHome) return null;
  for (const ver of ['35.0.0', '36.0.0', '34.0.0']) {
    const candidate = resolve(androidHome, 'build-tools', ver, 'apksigner');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function main() {
  const mode = parseMode(process.argv.slice(2));
  const env = resolveToolchainEnv();

  if (mode === 'release' && (!env.ANDROID_KEYSTORE_FILE || !existsSync(env.ANDROID_KEYSTORE_FILE))) {
    throw new Error(
      'Release APK build requires ANDROID_KEYSTORE_FILE (or ~/.android-keys/githubissuetracker-signing.env).',
    );
  }

  console.log(`Building SPA for Android (v${pkg.version}, mode=${mode})...`);
  execFileSync('npm', ['run', 'build'], {
    cwd: rootDir,
    env: { ...env, VITE_BASE_PATH: './' },
    stdio: 'inherit',
  });

  console.log('Syncing web assets into Capacitor Android project...');
  execFileSync('npx', ['cap', 'sync', 'android'], {
    cwd: rootDir,
    env,
    stdio: 'inherit',
  });

  const gradleTask = mode === 'release' ? 'assembleRelease' : 'assembleDebug';
  console.log(`Running Gradle ${gradleTask}...`);
  execFileSync('./gradlew', [gradleTask, '--no-daemon'], {
    cwd: androidDir,
    env,
    stdio: 'inherit',
  });

  const sourceApk =
    mode === 'release'
      ? resolve(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
      : resolve(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');

  if (!existsSync(sourceApk)) {
    throw new Error(`Expected APK output was not generated at ${sourceApk}`);
  }

  const versionedName =
    mode === 'release'
      ? `github-issue-tracker-v${pkg.version}.apk`
      : `github-issue-tracker-v${pkg.version}-debug.apk`;
  const destApk = resolve(
    androidDir,
    'app',
    'build',
    'outputs',
    'apk',
    mode,
    versionedName,
  );
  copyFileSync(sourceApk, destApk);

  if (mode === 'release') {
    const apksigner = findApksigner(env.ANDROID_HOME);
    if (apksigner) {
      console.log('Verifying APK signature with apksigner...');
      execFileSync(apksigner, ['verify', '--verbose', destApk], {
        cwd: rootDir,
        env,
        stdio: 'inherit',
      });
    }
  }

  console.log(`\nAndroid APK ready: ${destApk}`);
}

try {
  main();
} catch (err) {
  console.error(`\nAndroid build failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
