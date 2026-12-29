import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

/** The shared version in real browsers against the throwaway stack (scripts/local-supabase/up.sh). Never a hosted project. */
const file = new URL('../.local-supabase/env', import.meta.url);
if (!existsSync(file)) throw new Error('start the stack first: bash scripts/local-supabase/up.sh');
const env = Object.fromEntries(readFileSync(file, 'utf8').trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
if (!env.SUPABASE_URL.startsWith('http://127.0.0.1:')) throw new Error('these tests only ever run against the local stack');
process.env.TEAM_URL = env.SUPABASE_URL; process.env.TEAM_SERVICE = env.SUPABASE_SERVICE_KEY; process.env.TEAM_ANON = env.SUPABASE_ANON_KEY;
const exe = process.env.PW_CHROMIUM_PATH || undefined;
export default defineConfig({
  testDir: './e2e-team', timeout: 90_000, workers: 1, reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: { ...devices['Desktop Chrome'], baseURL: 'http://127.0.0.1:4174/', trace: 'off', launchOptions: exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] } },
  // 4174 asks Google directly (as the shared site does); 4175 has no client ID, so the trip goes through the server (as in a fresh copy)
  webServer: [{ port: 4174, client: 'local' }, { port: 4175, client: '' }].map(({ port, client }) => ({
    command: `npx vite build --mode team --outDir dist-team/${port} --bypass-lock && npx vite preview --outDir dist-team/${port} --host 127.0.0.1 --port ${port} --strictPort --bypass-lock`, url: `http://127.0.0.1:${port}/`, reuseExistingServer: false, timeout: 180_000,
    env: { VITE_STABLE_BACKEND: 'enabled', VITE_SUPABASE_URL: env.SUPABASE_URL!, VITE_SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY!, VITE_GOOGLE_CLIENT_ID: client },
  })),
});
