import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { test, expect, TEST_EMAIL, TEST_PASSWORD, hasTestCredentials } from './fixtures';

/**
 * Authentication smoke tests.
 *
 * Uses the dedicated E2E test account (E2E_TEST_EMAIL / E2E_TEST_PASSWORD env
 * vars — GitHub Actions secrets or local .env, never committed). Clerk's
 * Testing Token bypasses bot detection only; no real users are created and
 * no production auth behavior is modified.
 */

test.describe('Authentication', () => {
  test.skip(!hasTestCredentials(), 'E2E_TEST_EMAIL / E2E_TEST_PASSWORD not configured — skipping auth tests');

  test('login with the dedicated test account', async ({ page }) => {
    await setupClerkTestingToken({ page });

    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(TEST_EMAIL);
    await page.getByLabel('Password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();

    // Successful sign-in navigates away from /sign-in.
    await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });
  });

  test('logout ends the session', async ({ page }) => {
    // Sign in first (self-contained test).
    await setupClerkTestingToken({ page });
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(TEST_EMAIL);
    await page.getByLabel('Password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });

    // Sign out through Settings → confirmation dialog.
    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign Out' }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Sign Out', exact: true }).click();

    // Signed out → Clerk redirects to '/' (redirectUrl configured in settings page).
    await expect(page).toHaveURL(/\/(\?|$)/, { timeout: 30_000 });
    await expect(page).not.toHaveURL(/\/settings/);
  });

  test('protected route redirects anonymous visitors to sign-in', async ({ page }) => {
    // /dashboard is protected by Clerk middleware (src/proxy.ts).
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 30_000 });
  });
});
