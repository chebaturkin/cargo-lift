import { defineConfig } from '@playwright/test';

const port = process.env.LIFT_TEST_PORT ?? '4492';
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './test/browser',
  workers: 2,
  timeout: 45_000,
  use: { baseURL, viewport: { width: 390, height: 844 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit', viewport: { width: 320, height: 680 }, hasTouch: true } }
  ],
  webServer: {
    command: 'npm run dev',
    url: baseURL,
    env: { PORT: port },
    reuseExistingServer: false
  }
});
