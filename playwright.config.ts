// Run: npx playwright test --config=playwright.config.ts
const { defineConfig } = require('@playwright/test');

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:3000',
    headless: true,
  },
});
