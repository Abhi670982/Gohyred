// src/lib/placeholder-detect.ts
/**
 * Determines whether a value should be considered a placeholder/invalid identifier.
 * Covers typical placeholder patterns such as empty strings, whitespace, "n/a",
 * "undefined", "null", "random", etc.
 */
export function isPlaceholder(value: string | null | undefined): boolean {
  if (!value) return true;
  const v = String(value).trim().toLowerCase();
  if (v.length === 0) return true;
  const placeholderSet = new Set([
    "n/a",
    "na",
    "none",
    "null",
    "undefined",
    "random",
    "unknown",
  ]);
  if (placeholderSet.has(v)) return true;
  // Detect values that are purely numeric random ids (e.g., short hex strings)
  if (/^[0-9a-f]{6,12}$/i.test(v)) return true;
  return false;
}
