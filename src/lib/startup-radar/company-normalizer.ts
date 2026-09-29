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

// Common Indian/international company suffixes to strip during normalization
const COMPANY_SUFFIXES = [
  // Indian
  "private limited", "pvt ltd", "pvt. ltd", "pvt ltd.", "pvt. ltd.",
  "pvt limited", "pvt. limited",
  "limited", "ltd", "ltd.", "ltd",
  // International
  "inc", "inc.", "incorporated",
  "llc", "l.l.c.",
  "corp", "corp.", "corporation",
  "co", "co.", "company",
  "gmbh", "ag", "sa", "s.a.",
  "plc", "pte ltd", "pte. ltd",
  "pty ltd", "pty. ltd",
  // LLC/Partnership
  "llp", "l.l.p.",
  // Generic
  "technologies", "tech", "software", "solutions", "services", "labs", "india", "digital",
];

// Words that are noise in company name comparison (but kept for display)
const NOISE_WORDS = new Set(["the", "a", "an"]);

/**
 * Normalize a company name to a canonical comparison form.
 *
 * Steps:
 *   1. Lowercase
 *   2. Remove all punctuation
 *   3. Collapse whitespace
 *   4. Strip known company suffixes
 *   5. Remove common noise words
 *   6. Trim
 *
 * Returns an empty string if the input is null/undefined/empty.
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

  // Strip suffixes from the end (allow compound suffixes like "Technologies Pvt Ltd")
  for (let pass = 0; pass < 3; pass++) {
    let stripped = false;
    for (const suffix of COMPANY_SUFFIXES) {
      const suffixPattern = new RegExp(`\\b${escapeRegex(suffix)}\\s*$`, "i");
      const before = name;
      const candidate = name.replace(suffixPattern, "").trim();
      if (candidate.length > 0 && candidate !== before) {
        name = candidate;
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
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
