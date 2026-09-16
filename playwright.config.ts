import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration for Gohyred.
 *
 * Design notes:
 * - Chromium-only for fast, stable CI; more browsers/projects can be added later.
 * - Locally the config REUSES an already-running `npm run dev` server
 *   (reuseExistingServer: true) so tests don't spawn extra Node processes.
 * - In CI the config starts its own dev server and tears it down afterwards.
 * - No Playwright execution ever runs inside the Vercel production runtime:
 *   this config is only used locally and in GitHub Actions.
 * - Tests exercise the local app through its normal UI/API boundaries; the
 *   app's server-side caches (Redis jobs cache, cached feedback config)
 *   behave exactly as in production, so tests don't bypass the architecture.
 */

const PORT = Number(process.env.PORT || 3000);
// Use `localhost` — Next.js 16's dev cross-origin protection only allows
// localhost-family origins for /_next/* dev assets, so navigating via
// 127.0.0.1 would get 403s on JS chunks in dev mode.
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  // Conservative: serial execution keeps concurrency against the local app
  // (and its DB-backed APIs) to a single browser at all times.
  fullyParallel: false,
  workers: 1,
  // One CI retry to absorb residual flakiness; no retries locally so
  // failures surface immediately during development.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['list'], ['html', { outputFolder: 'tests/e2e/report', open: 'none' }]]
    : [['list'], ['html', { outputFolder: 'tests/e2e/report', open: 'never' }]],

  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },

  expect: {
    timeout: 10_000,
  },

  // Generous: the first test may boot `next dev` in CI.
  globalTimeout: 10 * 60 * 1000,
  timeout: 60_000,

  outputDir: 'tests/e2e/artifacts',

  projects: [
    {
      // Project-based global setup (required so Clerk's clerkSetup() env
      // vars propagate to test workers — see Clerk's Playwright guide).
      name: 'setup',
      testMatch: /global\.setup\.ts$/,
    },
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
    },
  ],

  webServer: process.env.CI
    ? {
        command: 'npm run dev',
        url: baseURL,
        reuseExistingServer: false,
        timeout: 180_000,
        // Dev mode intentionally — never a production build for the test server.
        stdout: 'ignore',
        stderr: 'pipe',
      }
    : undefined,
});
