/**
 * Startup Eligibility Classifier
 *
 * Deterministic, cached, extensible company classification for Startup Radar.
 * Filters out non-startup entities:
 *   - Banks & financial institutions
 *   - Telecom giants
 *   - IT service giants (consultancies, body shops)
 *   - Government organizations
 *   - Universities & educational institutions
 *   - Staffing / recruitment agencies
 *   - Job aggregators
 *   - Large established corporations
 *
 * This is NOT an AI classifier. It uses pattern-matching on company names
 * against known exclusion patterns. It is intentionally conservative:
 *   - If uncertain → classify as startup (allow through)
 *   - Only exclude when confident the company is NOT a startup
 *
 * Classification is cached per normalizedCompany name during batch runs.
 */

// ── Non-startup patterns ─────────────────────────────────────────────────

const EXCLUDED_SUFFIXES: string[] = [
  // Government / Public Sector
  "government",
  "ministry",
  "department",
  "council",
  "commission",
  "authority",
  "board",
  "municipal",
  "municipality",
  "panchayat",
  "parliament",
  "senate",

  // Education
  "university",
  "college",
  "institute of technology",
  "school",
  "academy",
  "polytechnic",
  "iit ",
  "iim ",
  "nit ",
  "Bits ",
  "aiims",

  // Banks & Financial Institutions (non-fintech startups)
  "bank",
  "banking",
  "financial services",
  "insurance",
  "securities",
  "brokerage",
  "mutual fund",
  "exchange",
  "stock exchange",

  // Telecom / Utilities
  "telecom",
  "telecommunications",
  "broadband",
  "power generation",
  "electricity",
  "gas supply",
  "water supply",
  "sanitation",

  // Consulting / IT Services (large firms)
  "consulting",
  "consultancy",
  "advisory",
  "staffing",
  "recruitment agency",
  "placement",
  "manpower",
  "human resources",

  // Media / Entertainment (large established)
  "broadcasting",
  "television",
  "studio",
  "films",
  "cinema",
];

const EXCLUDED_PATTERNS: string[] = [
  // Banks (common Indian banks)
  "^State Bank",
  "^HDFC Bank",
  "^ICICI Bank",
  "^Axis Bank",
  "^Punjab National",
  "^Canara Bank",
  "^Bank of Baroda",
  "^Union Bank",
  "^Central Bank",
  "^Indian Bank",
  "^IDBI Bank",
  "^Kotak Mahindra Bank",
  "^Yes Bank",
  "^IndusInd Bank",
  "^Federal Bank",
  "^South Indian Bank",
  "^Bandhan Bank",
  "^UCO Bank",
  "^Bank of India",
  "^Indian Overseas Bank",
  "^Corporation Bank",
  "^Vijaya Bank",
  "^Dena Bank",
  "^Allahabad Bank",
  "^Andhra Bank",
  "^Oriental Bank",
  "^United Bank",
  "^Syndicate Bank",
  "^Punjab Sind Bank",
  "^Maharashtra Bank",

  // Telecom
  "^Airtel$",
  "^Jio$",
  "^Vi$",
  "^BSNL$",
  "^MTNL$",
  "^Reliance Jio",
  "^Bharti Airtel",
  "^Vodafone Idea",

  // Large IT Services
  "^TCS$",
  "^Infosys$",
  "^Wipro$",
  "^HCL Technologies$",
  "^HCLTech$",
  "^Tech Mahindra$",
  "^L&T Infotech$",
  "^Mphasis$",
  "^LTIMindtree$",
  "^Persistent Systems$",
  "^Cognizant$",
  "^Accenture$",
  "^Capgemini$",
  "^Deloitte$",
  "^PwC$",
  "^EY$",
  "^KPMG$",
  "^McKinsey$",
  "^BCG$",
  "^Bain$",
  "^IBM$",
  "^Oracle$",
  "^SAP$",
  "^Microsoft$",
  "^Google$",
  "^Amazon$",
  "^Meta$",
  "^Apple$",
  "^Netflix$",

  // Government
  "^Government of",
  "^Ministry of",
  "^NTPC$",
  "^ONGC$",
  "^GAIL$",
  "^IOCL$",
  "^BPCL$",
  "^HPCL$",
  "^BHEL$",
  "^SAIL$",
  "^Coal India$",
  "^Railway",
  "^DRDO$",
  "^ISRO$",
  "^HAL$",
  "^BEL$",

  // Universities
  "^IIT ",
  "^IIM ",
  "^NIT ",
  "^AIIMS",
  "^JNU$",
  "^DU$",
  "^JMI$",
  "^AMU$",
  "^BHU$",
  "^Anna University",
  "^VIT$",
  "^SRM$",
  "^Manipal$",
  "^Amity$",
];

// Also exclude if the name contains these keywords in specific contexts
const EXCLUDED_KEYWORDS: string[] = [
  "government office",
  "district court",
  "high court",
  "supreme court",
  "police station",
  "post office",
  "railway station",
  "airport authority",
  "municipal corporation",
];

/**
 * Classification result with confidence level.
 */
export interface ClassificationResult {
  isStartup: boolean;
  confidence: "high" | "medium" | "low";
  reason?: string;
}

/**
 * In-memory classification cache (per batch run).
 * Key: normalized company name → ClassificationResult
 */
const classificationCache = new Map<string, ClassificationResult>();

/**
 * Clear the classification cache (call at start of each batch run).
 */
export function clearClassificationCache(): void {
  classificationCache.clear();
}

/**
 * Classify whether a company name represents a startup.
 *
 * Uses deterministic pattern matching (no AI calls).
 * Returns ClassificationResult with isStartup flag + confidence level.
 *
 * Design principle: when uncertain, classify as startup (allow through).
 * Only exclude when we are highly confident the entity is NOT a startup.
 */
export function classifyCompany(companyName: string): ClassificationResult {
  if (!companyName || companyName.trim().length === 0) {
    return { isStartup: false, confidence: "high", reason: "Empty company name" };
  }

  const normalized = companyName.toLowerCase().trim();

  // Check cache first
  const cached = classificationCache.get(normalized);
  if (cached) return cached;

  let result: ClassificationResult;

  // ── Tier 1: High-confidence exclusions ──────────────────────────────
  // Exact pattern match on well-known non-startup entities
  for (const pattern of EXCLUDED_PATTERNS) {
    const regex = new RegExp(pattern, "i");
    if (regex.test(companyName)) {
      result = { isStartup: false, confidence: "high", reason: `Matches pattern: ${pattern}` };
      classificationCache.set(normalized, result);
      return result;
    }
  }

  // ── Tier 2: Suffix-based exclusions ────────────────────────────────
  for (const suffix of EXCLUDED_SUFFIXES) {
    if (normalized.includes(suffix.toLowerCase())) {
      result = { isStartup: false, confidence: "medium", reason: `Contains excluded suffix: ${suffix}` };
      classificationCache.set(normalized, result);
      return result;
    }
  }

  // ── Tier 3: Keyword exclusions ─────────────────────────────────────
  for (const keyword of EXCLUDED_KEYWORDS) {
    if (normalized.includes(keyword.toLowerCase())) {
      result = { isStartup: false, confidence: "medium", reason: `Contains excluded keyword: ${keyword}` };
      classificationCache.set(normalized, result);
      return result;
    }
  }

  // ── Default: assume startup ────────────────────────────────────────
  // When uncertain, allow through. Better to show a borderline company
  // than miss a real startup.
  result = { isStartup: true, confidence: "medium", reason: "No exclusion patterns matched" };
  classificationCache.set(normalized, result);
  return result;
}

/**
 * Batch classify multiple company names.
 * Returns a Map of normalizedName → ClassificationResult.
 */
export function classifyCompanies(
  companyNames: string[]
): Map<string, ClassificationResult> {
  const results = new Map<string, ClassificationResult>();
  for (const name of companyNames) {
    const normalized = name.toLowerCase().trim();
    results.set(normalized, classifyCompany(name));
  }
  return results;
}

/**
 * Get classification statistics for a batch.
 */
export function getClassificationStats(
  results: Map<string, ClassificationResult>
): {
  total: number;
  startups: number;
  excluded: number;
  byConfidence: Record<string, number>;
} {
  let startups = 0;
  let excluded = 0;
  const byConfidence: Record<string, number> = { high: 0, medium: 0, low: 0 };

  for (const result of results.values()) {
    byConfidence[result.confidence] = (byConfidence[result.confidence] || 0) + 1;
    if (result.isStartup) {
      startups++;
    } else {
      excluded++;
    }
  }

  return {
    total: results.size,
    startups,
    excluded,
    byConfidence,
  };
}
