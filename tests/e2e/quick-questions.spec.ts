import { expect } from '@playwright/test';
import { test, hasTestCredentials, TEST_EMAIL, TEST_PASSWORD } from './fixtures';
import { setupClerkTestingToken } from '@clerk/testing/playwright';

/**
 * Quick Questions (feedback card) gating smoke tests.
 *
 * Component behavior (src/components/quick-questions-card.tsx):
 * - Anonymous: renders NOTHING (no config fetch, no DOM node).
 * - Signed in + admin flag ON + not dismissed: card auto-opens after ~800ms.
 * - Signed in + admin flag OFF: renders nothing.
 *
 * The anonymous check is always runnable. The "visible when eligible" check
 * requires credentials AND the admin feature flag to be ON in the test
 * environment; it skips cleanly otherwise so it never produces false alarms.
 *
 * DB safety: /api/feedback-config is a single cached select (s-maxage=300)
 * and never writes. Anonymous users never even trigger the fetch.
 */

test.describe('Quick Questions', () => {
  test('anonymous user never sees the card', async ({ page }) => {
    await page.goto('/jobs');

    // Wait for the job list to settle so the client app is fully hydrated
    // before asserting the card's absence.
    await expect(page.locator('.card-premium h3').first()).toBeVisible({ timeout: 30_000 });

    const cardHeading = page.getByText('Help us make Gohyred better');
    await expect(cardHeading).toHaveCount(0);

    // Give the component's 800ms auto-open window a chance to elapse, then
    // re-assert it stayed hidden (proves gating, not just slow rendering).
    await page.waitForTimeout(1_500);
    await expect(cardHeading).toHaveCount(0);
  });

  test('eligible signed-in user sees the card when the feature is enabled', async ({ page }) => {
    test.skip(!hasTestCredentials(), 'E2E_TEST_EMAIL / E2E_TEST_PASSWORD not configured');
    test.skip(
      process.env.E2E_QUICK_QUESTIONS !== 'on',
      'Set E2E_QUICK_QUESTIONS=on when the feedback card flag is enabled for the test environment',
    );

    await setupClerkTestingToken({ page });
    await page.goto('/sign-in');
    await page.getByLabel('Email address').fill(TEST_EMAIL);
    await page.getByLabel('Password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page).not.toHaveURL(/\/sign-in/, { timeout: 30_000 });

    // Fresh dismissal state for the current campaign version.
    await page.evaluate(() => {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('gohyred_quick_q_dismissed_v'))
        .forEach((k) => localStorage.removeItem(k));
    });

    await page.goto('/jobs');
    // Card auto-opens ~800ms after eligibility is confirmed.
    await expect(page.getByText('Help us make Gohyred better')).toBeVisible({ timeout: 20_000 });

    // Dismiss → hidden again for this campaign.
    await page.getByRole('button', { name: 'Close feedback' }).click();
    await expect(page.getByText('Help us make Gohyred better')).toHaveCount(0);
  });
});
