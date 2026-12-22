import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const pkgPath = resolve(rootDir, 'package.json');
const distVersionPath = resolve(rootDir, 'dist', 'version.json');
const distManifestPath = resolve(rootDir, 'dist', 'manifest.webmanifest');

const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
const expectedVersion = pkg.version;

if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
  console.error(`Invalid SemVer in package.json: ${expectedVersion}`);
  process.exit(1);
}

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

console.log(`Version sync verified: ${expectedVersion} (commit ${distVersion.commit})`);
