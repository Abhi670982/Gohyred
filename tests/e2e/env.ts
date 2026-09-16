import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Playwright does not auto-load .env files. Load them read-only (idempotent)
 * so local runs see Clerk keys / E2E_TEST_* credentials from .env.local/.env.
 * Values already present in the environment (e.g. GitHub Actions secrets)
 * always win — existing keys are never overwritten.
 */
export function loadDotEnv(): void {
  for (const file of ['.env.local', '.env']) {
    const path = resolve(process.cwd(), file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const key = match[1];
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = value;
    }
  }
}
