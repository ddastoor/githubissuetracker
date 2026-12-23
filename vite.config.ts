import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';

interface PackageJson {
  version: string;
  name: string;
}

const pkg: PackageJson = JSON.parse(
  readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf-8'),
);

function getGitCommit(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'dev';
  }
}

const buildDate = new Date().toISOString();
const gitCommit = getGitCommit();

function versionMetadataPlugin(): Plugin {
  return {
    name: 'version-metadata-sync',
    generateBundle(_options, bundle) {
      const metadata = {
        name: pkg.name,
        version: pkg.version,
        commit: gitCommit,
        buildDate,
      };
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(metadata, null, 2)}\n`,
      });
      // Synchronize manifest.webmanifest version if emitted in bundle
      const manifestAsset = bundle['manifest.webmanifest'];
      if (manifestAsset && manifestAsset.type === 'asset' && typeof manifestAsset.source === 'string') {
        try {
          const parsed = JSON.parse(manifestAsset.source) as Record<string, unknown>;
          parsed.version = pkg.version;
          manifestAsset.source = `${JSON.stringify(parsed, null, 2)}\n`;
        } catch {
          // Leave manifest untouched if not valid JSON
        }
      }
    },
    closeBundle() {
      // Also synchronize public/manifest.webmanifest copy written to dist/
      const distManifest = resolve(import.meta.dirname, 'dist', 'manifest.webmanifest');
      try {
        const raw = readFileSync(distManifest, 'utf-8');
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        parsed.version = pkg.version;
        writeFileSync(distManifest, `${JSON.stringify(parsed, null, 2)}\n`);
      } catch {
        // Ignore if manifest is absent
      }
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss(), versionMetadataPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(buildDate),
    __GIT_COMMIT__: JSON.stringify(gitCommit),
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom') || id.includes('node_modules/react-router')) {
            return 'react';
          }
          if (id.includes('node_modules/marked') || id.includes('node_modules/dompurify') || id.includes('node_modules/js-yaml')) {
            return 'markdown';
          }
          if (id.includes('node_modules/@tiptap') || id.includes('node_modules/prosemirror')) {
            return 'editor';
          }
        },
      },
    },
  },
});
