import { defineConfig, devices } from '@playwright/test';
// @ts-expect-error Shared executable configuration is plain JavaScript.
import { configureIsolatedE2E } from './scripts/isolated-e2e-env.mjs';

configureIsolatedE2E();
export default defineConfig({
  testDir: './e2e-accounts',
  outputDir: './test-results/accounts',
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: 'line',
  // Captured emails contain disposable reset tokens. Never upload them or browser traces.
  use: { baseURL: 'http://127.0.0.1:3101', actionTimeout: 15_000, trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'node scripts/start-account-e2e-server.mjs',
    url: 'http://127.0.0.1:3101/api/health',
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
