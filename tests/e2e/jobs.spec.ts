import { expect } from '@playwright/test';
import { test } from './fixtures';

/**
 * Jobs smoke tests — exercised through the public UI only.
 *
 * The /jobs page fetches /api/jobs (server-side Redis-cached, 6h TTL with
 * stale-while-revalidate). Anonymous search runs against the same cached API,
 * so this suite adds no DB load beyond what any single visitor generates.
 */

test.describe('Jobs', () => {
  test('jobs page loads and shows job cards', async ({ page }) => {
    await page.goto('/jobs');

    await expect(page.getByRole('heading', { name: 'Find Your Next Opportunity' })).toBeVisible();
    // Job cards render titles as h3 elements.
    await expect(page.locator('.card-premium h3').first()).toBeVisible({ timeout: 30_000 });
  });

  test('job search returns results', async ({ page }) => {
    await page.goto('/jobs');

    // Search input is enabled for anonymous users (isLoggedOut is false in
    // the current page implementation).
    const searchInput = page.getByPlaceholder('Role, title, or company...');
    await expect(searchInput).toBeEnabled();
    await searchInput.fill('developer');
    // Both a mobile and a desktop Search button exist, and after the input is
    // filled a "Clear search" button mounts too — its accessible name contains
    // "Search" as a substring, so exact matching is required to click only
    // the real Search button.
    await page.getByRole('button', { name: 'Search', exact: true }).click();

    // The card list re-renders after the search request completes.
    await expect(page.locator('.card-premium h3').first()).toBeVisible({ timeout: 30_000 });
  });

  test('job detail page opens from the API list', async ({ page }) => {
    // Read the same public list API the UI uses to pick a real job id, then
    // visit the detail page directly. This verifies the detail route renders
    // without depending on clickable card behavior (cards open external
    // apply URLs for anonymous users, so navigation differs per job source).
    const res = await page.request.get('/api/jobs?limit=1');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body?.success, 'jobs API should respond successfully').toBeTruthy();
    const jobId: string | undefined = body?.data?.[0]?._id;
    expect(jobId, 'at least one job must exist to verify the detail page').toBeTruthy();

    await page.goto(`/jobs/${jobId}`);
    // The detail page server-renders the job title as an h1.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
  });
});
