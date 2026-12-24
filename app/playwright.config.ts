import { defineConfig, devices } from '@playwright/test';

const exe = process.env.PW_CHROMIUM_PATH || undefined;
const port = 4173;
// E2E_BASE_URL (must end with "/") points the smoke spec at an already deployed Preview; no local server is started.
const remote = process.env.E2E_BASE_URL;
export default defineConfig({
  testDir: './e2e',
  testMatch: remote ? /smoke\.deployed\.spec\.ts/ : /^(?!.*smoke\.deployed).*\.spec\.ts$/,
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  // in CI the github reporter also writes each failure as an annotation on the check run, which can be read without downloading job logs
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: { baseURL: remote ?? `http://127.0.0.1:${port}/`, trace: 'off', launchOptions: exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] } },
  webServer: remote ? undefined : {
    command: `npm run build:preview && npx vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
