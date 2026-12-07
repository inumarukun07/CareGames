import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export default defineConfig({
  testDir: './tests/browser',
  timeout: 120_000,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:3100', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run dev -- --port 3100',
    url: 'http://127.0.0.1:3100/api/state',
    timeout: 120_000,
    env: { DATABASE_URL: '', CARE_AUCTION_E2E: '1', ADMIN_PIN: '638291', SESSION_SECRET: randomUUID() + randomUUID(), DATABASE_PATH: 'test-results/' + randomUUID() + '.sqlite' },
  },
});
