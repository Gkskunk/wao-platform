import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const executablePath = process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);
export default defineConfig({
  testDir: './tests/browser',
  timeout: 45000,
  expect: {timeout:10000},
  workers: 1,
  reporter: [['list'],['json',{outputFile:'test-results/playwright-results.json'}]],
  use: {
    baseURL: process.env.WAO_TEST_BASE || 'http://127.0.0.1:8788',
    browserName:'chromium',
    launchOptions: { ...(executablePath ? {executablePath} : {}), args:['--no-sandbox']},
    trace:'retain-on-failure',
  },
  webServer: process.env.WAO_TEST_BASE ? undefined : {
    command: 'node scripts/audit-preview.mjs',
    url:'http://127.0.0.1:8788/',
    reuseExistingServer: !process.env.CI,
    timeout:30000,
  },
});
