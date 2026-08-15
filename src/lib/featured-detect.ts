// src/lib/featured-detect.ts
/**
 * Deterministic feature flag for a job. Uses a stable hash of title and company.
 * Returns true for roughly the top 20% of jobs (hash value > 200 out of 255).
 */
import crypto from "crypto";
export function computeFeatured(title: string | null | undefined, company: string | null | undefined): boolean {
  const t = title ?? "";
  const c = company ?? "";
  const hash = crypto.createHash("sha256").update(`${t}|${c}`).digest("hex");
  const val = parseInt(hash.slice(0, 2), 16); // 0-255
  return val > 200; // ~20% chance
}
