import { defineConfig, devices } from '@playwright/test';

// Run against build:docs output. No rebuild, dev server or visual fixture server.
const port = Number(process.env.WE_ELEVENTY_PORT) || 8080;

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${port}` },
  webServer: {
    command: `node node_modules/@11ty/eleventy-dev-server/cmd.js --dir=_site --port=${port}`,
    cwd: '../..',
    url: `http://localhost:${port}/intents/action/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
