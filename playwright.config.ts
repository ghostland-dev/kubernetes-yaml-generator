import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * Point the suite at something already running, such as the container image
 * or the live site, instead of a local preview of the build.
 */
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL;

/**
 * End-to-end tests run against the production build, so they exercise what
 * is actually deployed: relative asset URLs and the Content Security Policy
 * included.
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL ?? `http://localhost:${PORT}`,
    // Set PLAYWRIGHT_CHANNEL=chrome to use an installed browser instead of the bundled one.
    channel: process.env.PLAYWRIGHT_CHANNEL,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'desktop',
      testIgnore: /screenshots|mobile/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    { name: 'mobile', testMatch: /mobile/, use: { ...devices['Pixel 7'] } },
    // Regenerates the images used by the documentation: `npm run screenshots`.
    ...(process.env.SCREENSHOTS
      ? [
          {
            name: 'screenshots',
            testMatch: /screenshots/,
            use: {
              ...devices['Desktop Chrome'],
              viewport: { width: 1440, height: 900 },
              deviceScaleFactor: 2,
            },
          },
        ]
      : []),
  ],
  webServer: BASE_URL
    ? undefined
    : {
        command: `npm run preview -- --port ${PORT} --strictPort`,
        port: PORT,
        reuseExistingServer: !process.env.CI,
      },
});
