import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:8080',
    viewport: { width: 1200, height: 800 },
    locale: 'vi-VN',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
});
