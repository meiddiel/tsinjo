import { defineConfig, devices } from '@playwright/test';

/** Teste le build de production servi comme GitHub Pages. Google est remplacé par un simulateur. */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  timeout: 20_000,
  expect: { timeout: 6_000 },
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: 'http://localhost:4173/suivi-depenses/', locale: 'fr-FR', timezoneId: 'America/Los_Angeles', trace: 'off', actionTimeout: 5_000 },
  projects: [{ name: 'android', use: { ...devices['Pixel 7'] } }],
  webServer: { command: 'npm run build && npm run preview', url: 'http://localhost:4173/suivi-depenses/', reuseExistingServer: !process.env.CI },
});
