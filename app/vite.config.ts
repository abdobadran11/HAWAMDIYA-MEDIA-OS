import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Identity of the app *code*: the last commit that touched app/ or the brand assets (docs-only commits do not change it, so they never trigger an update prompt). */
function appCommit(): string {
  if (process.env.APP_COMMIT) return process.env.APP_COMMIT;
  try { return execSync('git log -1 --format=%h -- . ../assets/brand', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'dev'; } catch { return 'dev'; }
}
/** The checked-out commit (in the Pages workflow: the exact CI-tested develop commit; GITHUB_SHA there is main's, not the built one). */
function headCommit(fallback: string): string {
  try { return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return fallback; }
}
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** Emits version.json next to index.html. It is deliberately NOT precached: the app fetches it from the network (no-store) to learn what is really published. */
function versionFile(channel: string, commit: string): Plugin {
  return {
    name: 'hmos-version-json',
    apply: 'build',
    writeBundle(opts) {
      if (!opts.dir) return;
      const out = `${opts.dir}/version.json`;
      const info = { version: pkg.version, appCommit: commit, headCommit: headCommit(commit), builtAt: new Date().toISOString(), channel };
      writeFileSync(out, JSON.stringify(info, null, 2));
    },
  };
}

/** Synthetic pages must never appear in search results. */
const hideFromSearch: Plugin = { name: 'hmos-noindex', transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex, nofollow' }, injectTo: 'head' }] };

// Preview / Stable: the same code base, selected by Vite mode.
//   vite build --mode preview  -> synthetic demo data only, no network access to Supabase
//   vite build                 -> stable build (not deployed without owner approval)
export default defineConfig(({ mode }) => {
  const channel = mode === 'preview' || mode === 'test' ? 'preview' : 'stable';
  const commit = appCommit();
  return {
  base: process.env.APP_BASE ?? './',
  plugins: [
    react(),
    ...(channel === 'preview' ? [hideFromSearch] : []),
    versionFile(channel, commit),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'منظومة الإدارة الإعلامية — الحوامدية وأبو النمرس',
        short_name: 'إعلام الأمانتين',
        description: 'أخبار وفعاليات أمانتي الحوامدية وأبو النمرس وبودكاست «صوت الأمانات»',
        lang: 'ar',
        dir: 'rtl',
        theme_color: '#070B2E',
        background_color: '#070B2E',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Only the public shell and static assets are precached. No API or internal data is cached.
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,webp,woff2}'],
        globIgnores: ['**/introStage-*.js'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [],
      },
    }),
  ],
  define: {
    __APP_MODE__: JSON.stringify(channel),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_COMMIT__: JSON.stringify(commit),
  },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 60000,
  },
};
});
