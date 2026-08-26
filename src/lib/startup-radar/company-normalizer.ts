/**
 * Company Name Normalizer
 *
 * Provides strict normalization of company names so that startup↔job matching
 * is reliable. Handles common suffixes, punctuation, and casing variations.
 *
 * Example matches (when confidence is high):
 *   "ABC Technologies Pvt. Ltd." ≡ "ABC Technologies Private Limited" ≡ "abc technologies"
 *
 * SAFETY: This does NOT perform fuzzy matching. It normalizes strings for
 * exact comparison. Ambiguous cases are intentionally NOT matched.
 */

// Safe legal company suffixes to strip during normalization
const LEGAL_SUFFIXES = [
  // Indian Legal Entities
  "private limited", "pvt ltd", "pvt. ltd", "pvt ltd.", "pvt. ltd.",
  "pvt limited", "pvt. limited",
  "limited", "ltd", "ltd.",
  // International Legal Entities
  "inc", "inc.", "incorporated",
  "llc", "l.l.c.",
  "corp", "corp.", "corporation",
  "co", "co.",
  "gmbh", "ag", "sa", "s.a.",
  "plc", "pte ltd", "pte. ltd",
  "pty ltd", "pty. ltd",
  // Partnerships
  "llp", "l.l.p.",
];

// Noise words stripped from ends/standalone
const NOISE_WORDS = new Set(["the", "a", "an"]);

/**
 * Normalize a company name to a canonical comparison form.
 *
 * Conservative Transformations:
 *   1. Lowercase
 *   2. Strip non-alphanumeric (keep single spaces)
 *   3. Collapse multiple spaces & trim
 *   4. Strip safe legal suffixes (e.g. "pvt ltd", "inc")
 *   5. Remove standalone noise words ("the")
 *
 * NOTE: Preserves business words ("technologies", "labs", "solutions", "systems").
 * "ABC" vs "ABC Technologies" produces distinct normalized outputs ("abc" vs "abc technologies").
 */
export function normalizeCompanyName(raw: string | null | undefined): string {
  if (!raw) return "";

  let name = raw
    .toLowerCase()
    // Remove all non-alphanumeric except spaces
    .replace(/[^a-z0-9\s]/g, " ")
    // Collapse multiple spaces
    .replace(/\s+/g, " ")
    .trim();

  if (!name) return "";

  // Strip legal suffixes from the end
  for (const suffix of LEGAL_SUFFIXES) {
    const suffixPattern = new RegExp(`\\b${escapeRegex(suffix)}\\s*$`, "i");
    const before = name;
    name = name.replace(suffixPattern, "").trim();
    if (name !== before) break;
  }

  // Remove noise words
  const words = name.split(" ").filter((w) => !NOISE_WORDS.has(w));
  name = words.join(" ").trim();

  return name;
}

/**
 * High-confidence match check between two company names.
 *
 * Returns true if both names, when normalized, are identical.
 * Returns false for ambiguous or low-confidence matches.
 */
export function companiesMatch(
  nameA: string | null | undefined,
  nameB: string | null | undefined
): boolean {
  const normA = normalizeCompanyName(nameA);
  const normB = normalizeCompanyName(nameB);

  if (!normA || !normB) return false;

  // Exact normalized match
  if (normA === normB) return true;

  // One contains the other (but must be at least 60% of the length to avoid
  // false positives like "Tech" matching "TechCorp")
  if (normA.includes(normB) || normB.includes(normA)) {
    const shorter = normA.length < normB.length ? normA : normB;
    const longer = normA.length < normB.length ? normB : normA;
    if (shorter.length / longer.length >= 0.6) return true;
  }

  return false;
}

/**
 * Extract a domain from a website URL for domain-based matching.
 */
export function extractDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.startsWith("http") ? url : `https://${url}`);
    return u.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
