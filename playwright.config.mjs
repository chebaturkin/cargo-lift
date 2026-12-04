import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  timeout: 45_000,
  use: { baseURL: 'http://127.0.0.1:4392', viewport: { width: 390, height: 844 } },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit', viewport: { width: 320, height: 680 }, hasTouch: true } }
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:4392',
    reuseExistingServer: true
  }
});
