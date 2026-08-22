/**
 * Deterministic Evidence Verifier
 * Validates whether AI-provided text quotes or evidence strings actually exist
 * within the raw resume text. Prevents fabricated/hallucinated quotes.
 */

export interface EvidenceVerificationResult {
  original: string;
  verified: boolean;
  matchedSnippet?: string;
  confidence: number; // 0.0 to 1.0
}

/**
 * Normalizes text for comparison by lowercasing, removing extra whitespace,
 * and normalizing common quotes/punctuation.
 */
function normalizeText(str: string): string {
  if (!str) return "";
  return str
    .toLowerCase()
    .replace(/[\u201C\u201D"]/g, '"')
    .replace(/[\u2018\u2019']/g, "'")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Checks if non-stop words in claim are present in resumeText window.
 */
function fuzzyCheck(claim: string, normResume: string): { matched: boolean; score: number } {
  const stopWords = new Set([
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "with",
    "by", "about", "against", "between", "into", "through", "during", "before",
    "after", "above", "below", "from", "up", "down", "in", "out", "on", "off",
    "over", "under", "again", "further", "then", "once", "here", "there", "when",
    "where", "why", "how", "all", "any", "both", "each", "few", "more", "most",
    "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so",
    "than", "too", "very", "s", "t", "can", "will", "just", "don", "should", "now"
  ]);

  const words = claim
    .split(/\s+/)
    .map(w => w.replace(/[^a-z0-9]/g, ""))
    .filter(w => w.length > 2 && !stopWords.has(w));

  if (words.length === 0) {
    return { matched: false, score: 0 };
  }

  let matchedWordsCount = 0;
  for (const word of words) {
    if (normResume.includes(word)) {
      matchedWordsCount++;
    }
  }

  const score = matchedWordsCount / words.length;
  // High threshold for fuzzy verification
  return { matched: score >= 0.75, score };
}

/**
 * Verifies a single evidence string against the full resume text.
 */
export function verifyEvidenceClaim(claim: string, resumeText: string): EvidenceVerificationResult {
  if (!claim || typeof claim !== "string" || !claim.trim()) {
    return { original: claim || "", verified: false, confidence: 0 };
  }

  const normClaim = normalizeText(claim);
  const normResume = normalizeText(resumeText);

  // 1. Exact Substring Match
  if (normResume.includes(normClaim)) {
    return {
      original: claim,
      verified: true,
      matchedSnippet: claim,
      confidence: 1.0,
    };
  }

  // 2. Short Claim Exact Match check (if claim is long, try checking core 8-word chunks)
  const words = normClaim.split(" ");
  if (words.length > 8) {
    const chunk = words.slice(0, 8).join(" ");
    if (normResume.includes(chunk)) {
      return {
        original: claim,
        verified: true,
        matchedSnippet: chunk,
        confidence: 0.85,
      };
    }
  }

  // 3. Conservative Fuzzy N-Gram Match
  const fuzzy = fuzzyCheck(normClaim, normResume);
  if (fuzzy.matched) {
    return {
      original: claim,
      verified: true,
      confidence: fuzzy.score,
    };
  }

  return {
    original: claim,
    verified: false,
    confidence: 0,
  };
}

/**
 * Verifies an array of evidence claims for a score category.
 * Filters out unverified quotes or replaces them with a non-hallucinated notice.
 */
export function verifyAndCleanEvidenceList(
  evidenceList: string[] | undefined,
  resumeText: string
): { verifiedEvidence: string[]; unverifiedClaims: string[]; verificationScore: number } {
  if (!evidenceList || !Array.isArray(evidenceList) || evidenceList.length === 0) {
    return { verifiedEvidence: [], unverifiedClaims: [], verificationScore: 1.0 };
  }

  const verifiedEvidence: string[] = [];
  const unverifiedClaims: string[] = [];
  let totalScore = 0;

  for (const claim of evidenceList) {
    const res = verifyEvidenceClaim(claim, resumeText);
    if (res.verified) {
      verifiedEvidence.push(res.original);
      totalScore += res.confidence;
    } else {
      unverifiedClaims.push(res.original);
    }
  }

  const verificationScore = evidenceList.length > 0 ? totalScore / evidenceList.length : 1.0;

  return {
    verifiedEvidence,
    unverifiedClaims,
    verificationScore,
  };
}
