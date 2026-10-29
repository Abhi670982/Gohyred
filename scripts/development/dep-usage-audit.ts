// One-off audit: list package.json dependencies with no import/require reference
// anywhere in project source (src, scripts, tests, prisma, scraper, configs).
import fs from "fs";
import path from "path";

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const deps = pkg.dependencies || {};

function walk(dir: string, acc: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, acc);
    else if (/\.(ts|tsx|js|mjs|cjs)$/.test(e.name)) acc.push(p);
  }
  return acc;
}

const files = [
  ...walk("src"),
  ...walk("scripts"),
  ...walk("tests"),
  ...walk("prisma"),
  ...walk("scraper"),
  ...walk("supabase-gov"),
  "next.config.js",
  "playwright.config.ts",
  "prisma.config.ts",
  "eslint.config.mjs",
];

const all = files.map((f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } }).join("\n");

for (const d of Object.keys(deps)) {
  const esc = d.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`['"]${esc}['"]`);
  if (!re.test(all)) console.log("UNUSED?", d);
}
console.log("scan complete:", files.length, "files");
