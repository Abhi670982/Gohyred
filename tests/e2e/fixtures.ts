import { test, expect } from '@playwright/test';
import { setupClerkTestingToken } from '@clerk/testing/playwright';
import { loadDotEnv } from './env';

// Ensure E2E_TEST_* credentials from .env.local/.env are visible in workers
// (CI provides them as real environment variables, which always win).
loadDotEnv();

/**
 * Shared helpers for authenticated E2E tests.
 *
 * Strategy (per Clerk's official Playwright guide):
 * - `clerkSetup()` runs once in tests/e2e/global.setup.ts and obtains a
 *   Testing Token from the Clerk dev instance (pk_test_/sk_test_ keys only).
 * - Each authenticated test calls `setupClerkTestingToken({ page })` so the
 *   browser can bypass Clerk's bot detection, then signs in through the real
 *   UI with a dedicated test account whose credentials come from the
 *   E2E_TEST_EMAIL / E2E_TEST_PASSWORD environment variables
 *   (GitHub Actions secrets or local .env — never committed).
 * - No accounts are created by the suite; the test account is provisioned
 *   once, manually, in the Clerk dev instance.
 *
 * If credentials are absent the auth-dependent tests skip themselves, so the
 * suite still runs (anonymous flows only) without failing.
 */

export const TEST_EMAIL = process.env.E2E_TEST_EMAIL ?? '';
export const TEST_PASSWORD = process.env.E2E_TEST_PASSWORD ?? '';

export function hasTestCredentials(): boolean {
  return TEST_EMAIL.length > 0 && TEST_PASSWORD.length > 0;
}

export { test, expect };
export { setupClerkTestingToken };
