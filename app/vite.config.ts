import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { fileURLToPath, URL } from 'node:url';

// Preview / Stable: the same code base, selected by Vite mode.
//   vite build --mode preview  -> synthetic demo data only, no network access to Supabase
//   vite build                 -> stable build (not deployed without owner approval)
export default defineConfig(({ mode }) => ({
  base: process.env.APP_BASE ?? './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        name: 'منظومة الإدارة الإعلامية — أمانة الحوامدية',
        short_name: 'إعلام الحوامدية',
        description: 'منظومة الإدارة الإعلامية لأمانة مدينة الحوامدية وبودكاست «صوت الأمانات»',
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
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        runtimeCaching: [],
      },
    }),
  ],
  define: { __APP_MODE__: JSON.stringify(mode === 'preview' || mode === 'test' ? 'preview' : 'stable') },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
    testTimeout: 60000,
  },
}));
