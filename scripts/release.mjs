#!/usr/bin/env node
/**
 * Safe direct-to-main release automation script.
 *
 * Usage:
 *   npm run release -- --version 0.2.0 --title "v0.2.0 — App Shell & Auth" --notes-file /tmp/notes.md
 *   npm run release -- --bump minor --title "v0.2.0 — App Shell & Auth" --notes "Release notes..."
 *   npm run release -- --version 0.1.0 --skip-bump --title "v0.1.0 — Initial Scaffold" --notes "..."
 *
 * Guarantees:
 * - Only runs on the `main` branch.
 * - Fails if working tree has uncommitted changes (unless `--commit-message` is provided to commit them first).
 * - Fetches `origin/main` and aborts if local `main` is behind remote (never force-pushes).
 * - Rejects duplicate Git tags or GitHub Releases.
 * - Runs `npm run test:all` and `npm run verify:version` before pushing or releasing.
 * - Reverts version bump cleanly if tests/build fail.
 * - Never creates a GitHub Release before `git push origin main` succeeds.
 * - Confirms the created GitHub Release via `gh release view` before reporting success.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const pkgPath = resolve(rootDir, 'package.json');
const lockPath = resolve(rootDir, 'package-lock.json');
const androidGradlePath = resolve(rootDir, 'android', 'app', 'build.gradle');

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: rootDir,
    encoding: 'utf-8',
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    ...opts,
  });
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--version') parsed.version = argv[++i];
    else if (arg === '--bump') parsed.bump = argv[++i];
    else if (arg === '--title') parsed.title = argv[++i];
    else if (arg === '--notes') parsed.notes = argv[++i];
    else if (arg === '--notes-file') parsed.notesFile = argv[++i];
    else if (arg === '--commit-message') parsed.commitMessage = argv[++i];
    else if (arg === '--skip-bump') parsed.skipBump = true;
    else if (arg === '--skip-apk') parsed.skipApk = true;
    else if (arg === '--dry-run') parsed.dryRun = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}

function computeNextVersion(current, bump) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match) throw new Error(`Current version is not valid SemVer: ${current}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`Unsupported --bump value: ${bump} (use patch, minor, or major)`);
}

function computeVersionCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Invalid SemVer for Android versionCode: ${version}`);
  return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
}

function updatePackageVersion(newVersion) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
  pkg.version = newVersion;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  if (existsSync(lockPath)) {
    const lock = JSON.parse(readFileSync(lockPath, 'utf-8'));
    lock.version = newVersion;
    if (lock.packages && lock.packages['']) {
      lock.packages[''].version = newVersion;
    }
    writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  }

  if (existsSync(androidGradlePath)) {
    const code = computeVersionCode(newVersion);
    let gradle = readFileSync(androidGradlePath, 'utf-8');
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${code}`);
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${newVersion}"`);
    writeFileSync(androidGradlePath, gradle);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  // 1. Check current branch is main
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { capture: true }).trim();
  if (branch !== 'main') {
    throw new Error(`Refusing to release from branch "${branch}". Must be on "main".`);
  }

  // 2. Check clean working tree unless --commit-message explicitly provided
  const status = run('git', ['status', '--porcelain'], { capture: true }).trim();
  if (status && !args.commitMessage) {
    throw new Error(
      'Working tree has uncommitted changes. Commit them first or pass --commit-message "<msg>".',
    );
  }

  // 3. Synchronize with origin/main safely (never force-push)
  console.log('Checking synchronization with origin/main...');
  run('git', ['fetch', 'origin', 'main', '--tags']);
  const behind = Number(
    run('git', ['rev-list', '--count', 'HEAD..origin/main'], { capture: true }).trim(),
  );
  if (behind > 0) {
    throw new Error(
      `Local main is behind origin/main by ${behind} commit(s). Pull/reconcile before releasing.`,
    );
  }

  // 4. Determine target version
  const originalPkgContent = readFileSync(pkgPath, 'utf-8');
  const originalLockContent = existsSync(lockPath) ? readFileSync(lockPath, 'utf-8') : null;
  const originalGradleContent = existsSync(androidGradlePath)
    ? readFileSync(androidGradlePath, 'utf-8')
    : null;
  const currentVersion = JSON.parse(originalPkgContent).version;
  const targetVersion = args.skipBump
    ? args.version || currentVersion
    : args.version || (args.bump ? computeNextVersion(currentVersion, args.bump) : null);

  if (!targetVersion || !/^\d+\.\d+\.\d+$/.test(targetVersion)) {
    throw new Error(
      'Specify a valid SemVer via --version X.Y.Z, --bump patch|minor|major, or --skip-bump.',
    );
  }

  const tag = `v${targetVersion}`;
  const title = args.title || `Release ${tag}`;
  const notes = args.notesFile ? readFileSync(args.notesFile, 'utf-8') : args.notes;
  if (!notes || !notes.trim()) {
    throw new Error('Release notes are required via --notes or --notes-file.');
  }

  // 5. Verify tag and release do not already exist
  const existingLocalTag = run('git', ['tag', '-l', tag], { capture: true }).trim();
  if (existingLocalTag === tag) {
    throw new Error(`Git tag ${tag} already exists locally.`);
  }
  try {
    run('gh', ['release', 'view', tag], { capture: true });
    throw new Error(`GitHub Release ${tag} already exists.`);
  } catch (err) {
    if (err instanceof Error && err.message.includes('already exists')) throw err;
    // Expected 404 when release does not exist yet
  }

  // 6. Update version files
  const versionChanged = currentVersion !== targetVersion;
  if (versionChanged) {
    console.log(`Updating version: ${currentVersion} -> ${targetVersion}`);
    updatePackageVersion(targetVersion);
  }

  // 7. Run complete test suite, production build, and version sync verification
  try {
    console.log('Running full verification suite (npm run test:all)...');
    run('npm', ['run', 'test:all']);
    console.log('Verifying built application version...');
    run('npm', ['run', 'verify:version']);
  } catch (err) {
    console.error('Verification failed! Reverting version metadata changes...');
    writeFileSync(pkgPath, originalPkgContent);
    if (originalLockContent !== null) {
      writeFileSync(lockPath, originalLockContent);
    }
    if (originalGradleContent !== null) {
      writeFileSync(androidGradlePath, originalGradleContent);
    }
    throw err;
  }

  if (args.dryRun) {
    console.log(`[dry-run] Verified ${tag} successfully. Reverting version file changes.`);
    writeFileSync(pkgPath, originalPkgContent);
    if (originalLockContent !== null) {
      writeFileSync(lockPath, originalLockContent);
    }
    if (originalGradleContent !== null) {
      writeFileSync(androidGradlePath, originalGradleContent);
    }
    return;
  }

  // 8. Commit changes directly to main if needed
  const dirtyAfterBuild = run('git', ['status', '--porcelain'], { capture: true }).trim();
  if (dirtyAfterBuild) {
    const commitMsg = args.commitMessage || `chore(release): ${tag}`;
    run('git', ['add', '-A']);
    run('git', ['commit', '-m', commitMsg]);
  }

  const releaseSha = run('git', ['rev-parse', 'HEAD'], { capture: true }).trim();

  // 9. Push to origin/main BEFORE creating the release
  console.log(`Pushing main (${releaseSha.slice(0, 7)}) to origin/main...`);
  run('git', ['push', 'origin', 'main']);

  // 10. Create GitHub Release referencing the exact pushed commit
  console.log(`Creating GitHub Release ${tag} for commit ${releaseSha}...`);
  run('gh', [
    'release',
    'create',
    tag,
    '--target',
    releaseSha,
    '--title',
    title,
    '--notes',
    notes,
  ]);

  // 11. Fetch newly created remote tag and verify release on GitHub
  run('git', ['fetch', 'origin', '--tags']);
  const verifiedJson = run('gh', ['release', 'view', tag, '--json', 'tagName,name,url,isDraft'], {
    capture: true,
  });
  const verified = JSON.parse(verifiedJson);
  if (verified.tagName !== tag || verified.isDraft) {
    throw new Error(`Release verification failed for ${tag}: ${verifiedJson}`);
  }

  const finalPkgVersion = JSON.parse(readFileSync(pkgPath, 'utf-8')).version;
  if (`v${finalPkgVersion}` !== verified.tagName) {
    throw new Error(
      `Post-release version mismatch: package.json=${finalPkgVersion}, GitHub Release=${verified.tagName}`,
    );
  }

  // 12. Build & attach signed Android APK if local signing env & Android project are available
  const signingEnvExists =
    Boolean(process.env.ANDROID_KEYSTORE_FILE) ||
    existsSync(resolve(homedir(), '.android-keys', 'githubissuetracker-signing.env'));
  if (!args.skipApk && existsSync(androidGradlePath) && signingEnvExists) {
    console.log(`\nBuilding and attaching signed Android APK for ${tag}...`);
    run('npm', ['run', 'android:build:release']);
    const apkPath = resolve(
      rootDir,
      'android',
      'app',
      'build',
      'outputs',
      'apk',
      'release',
      `github-issue-tracker-${tag}.apk`,
    );
    if (existsSync(apkPath)) {
      run('gh', ['release', 'upload', tag, apkPath, '--clobber']);
      console.log(`Uploaded Android APK to release ${tag}: github-issue-tracker-${tag}.apk`);
    }
  }

  console.log(`\nRelease ${verified.tagName} verified successfully!`);
  console.log(`Commit: ${releaseSha}`);
  console.log(`URL:    ${verified.url}`);
}

try {
  main();
} catch (err) {
  console.error(`\nRelease aborted: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
