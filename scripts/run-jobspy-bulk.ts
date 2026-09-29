/**
 * Backwards-compatible entry point for the pre-`scripts/crawler/` command.
 *
 * The canonical CLI is `scripts/crawler/run-jobspy-bulk.ts`. This shim keeps the
 * historical `scripts/run-jobspy-bulk.ts` path working, because that is the
 * command referenced in older runbooks and CI notes.
 *
 * The canonical module is loaded with a runtime-anchored dynamic import built
 * from `import.meta.url`. A relative specifier such as "../../scripts/crawler/..."
 * must NOT be used here: from a git worktree that path escapes the worktree root
 * and silently loads a stale copy from the parent checkout (which still has the
 * pre-`scripts/crawler/` layout and points at a `jobspy_crawler.py` that no longer
 * exists there). Anchoring to this file guarantees the crawler that actually runs
 * is the one in this checkout, and always matches argv since the import is
 * relative to this module with no argument forwarding.
 */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const canonical = path.join(here, "crawler", "run-jobspy-bulk.ts");

// The canonical module runs main() at module scope, so importing it starts the
// crawl with exactly the argv this process received. Top-level await is avoided
// because tsx may emit CommonJS for this file.
// @ts-expect-error - importing a TypeScript entry point at runtime under tsx.
void import(pathToFileURL(canonical).href).catch((err: unknown) => {
  process.stderr.write(
    `\n[Runner] Failed to load ${canonical}: ${
      err instanceof Error ? err.message : String(err)
    }\n`
  );
  process.exit(1);
});
