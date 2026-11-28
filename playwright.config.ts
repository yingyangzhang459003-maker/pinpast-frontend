import { defineConfig } from '@playwright/test';

// Default: the local dev server (static + contract-shaped mock API, dev clock 2026-12-01).
// Wave 2: E2E_BASE_URL=http://127.0.0.1:8787 runs the same specs against `wrangler dev` (tools/dev.ps1).
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    baseURL: external || 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: external
    ? undefined
    : {
        command: 'node scripts/dev/serve.mjs --port 4173',
        url: 'http://127.0.0.1:4173/packs/italy/pack.json',
        reuseExistingServer: !process.env.CI,
        timeout: 20_000,
      },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } } },
    {
      name: 'mobile',
      use: { browserName: 'chromium', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 },
    },
  ],
});
