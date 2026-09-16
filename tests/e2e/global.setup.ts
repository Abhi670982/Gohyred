import { clerkSetup } from '@clerk/testing/playwright';
import { test as setup } from '@playwright/test';
import { loadDotEnv } from './env';

/**
 * Global setup — runs as a dedicated project before the chromium project
 * (see playwright.config.ts). Project-based (not a function-based
 * globalSetup) so the env vars set by clerkSetup() propagate to workers.
 *
 * clerkSetup() talks to the Clerk API to obtain a Testing Token for the dev
 * instance (pk_test_/sk_test_ only). It creates no users and touches no
 * databases. When Clerk keys are not configured (e.g. a fresh CI checkout),
 * setup is skipped and auth-dependent tests skip themselves — anonymous
 * smoke tests still run.
 */

loadDotEnv();

const hasClerkKeys =
  !!process.env.CLERK_SECRET_KEY && !!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

setup.describe.configure({ mode: 'serial' });

setup('global setup', async ({}) => {
  setup.skip(!hasClerkKeys, 'Clerk keys not configured — authenticated tests will be skipped');
  await clerkSetup();
});
