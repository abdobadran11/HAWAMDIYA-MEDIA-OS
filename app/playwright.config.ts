import { defineConfig, devices } from '@playwright/test';

const exe = process.env.PW_CHROMIUM_PATH || undefined;
const port = 4173;
export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}/`, trace: 'off', launchOptions: exe ? { executablePath: exe, args: ['--no-sandbox'] } : { args: ['--no-sandbox'] } },
  webServer: {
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
