import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const pkgPath = resolve(rootDir, 'package.json');
const distVersionPath = resolve(rootDir, 'dist', 'version.json');
const distManifestPath = resolve(rootDir, 'dist', 'manifest.webmanifest');
const androidGradlePath = resolve(rootDir, 'android', 'app', 'build.gradle');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const expectedVersion = pkg.version;

const semverMatch = /^(\d+)\.(\d+)\.(\d+)$/.exec(expectedVersion);
if (!semverMatch) {
  console.error(`Invalid SemVer in package.json: ${expectedVersion}`);
  process.exit(1);
}
const expectedVersionCode =
  Number(semverMatch[1]) * 10000 + Number(semverMatch[2]) * 100 + Number(semverMatch[3]);

if (!existsSync(distVersionPath)) {
  console.error(`Missing build artifact: ${distVersionPath}. Run "npm run build" first.`);
  process.exit(1);
}

const distVersion = JSON.parse(readFileSync(distVersionPath, 'utf-8'));
if (distVersion.version !== expectedVersion) {
  console.error(
    `Version mismatch: package.json=${expectedVersion}, dist/version.json=${distVersion.version}`,
  );
  process.exit(1);
}

if (existsSync(distManifestPath)) {
  const manifest = JSON.parse(readFileSync(distManifestPath, 'utf-8'));
  if (manifest.version && manifest.version !== expectedVersion) {
    console.error(
      `Version mismatch: package.json=${expectedVersion}, dist/manifest.webmanifest=${manifest.version}`,
    );
    process.exit(1);
  }
}

if (existsSync(androidGradlePath)) {
  const gradleText = readFileSync(androidGradlePath, 'utf-8');
  const nameMatch = /versionName\s+"([^"]+)"/.exec(gradleText);
  const codeMatch = /versionCode\s+(\d+)/.exec(gradleText);
  if (!nameMatch || nameMatch[1] !== expectedVersion) {
    console.error(
      `Version mismatch: package.json=${expectedVersion}, android/app/build.gradle versionName=${nameMatch?.[1] ?? 'missing'}`,
    );
    process.exit(1);
  }
  if (!codeMatch || Number(codeMatch[1]) !== expectedVersionCode) {
    console.error(
      `Version code mismatch: expected=${expectedVersionCode}, android/app/build.gradle versionCode=${codeMatch?.[1] ?? 'missing'}`,
    );
    process.exit(1);
  }
}

console.log(
  `Version sync verified: ${expectedVersion} (Android versionCode ${expectedVersionCode}, commit ${distVersion.commit})`,
);
