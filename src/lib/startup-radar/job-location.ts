/**
 * Startup Radar — Job Location & NCR Relevance Classifier
 *
 * Determines whether an active job is relevant to a job seeker browsing
 * the Delhi NCR Startup Radar.
 *
 * Rules:
 *   1. Physical Delhi NCR Location:
 *      Matches explicit NCR cities/localities (Delhi, Gurugram, Noida, etc.)
 *      and Indeed-style state codes ("DL, IN", "HR, IN", "UP, IN" within the
 *      verified NCR startup context).
 *   2. Domestic / Pan-India Remote:
 *      Matches jobs flagged as remote ("Remote, IN", "Remote - India",
 *      "Work from home", "WFH", plain "Remote") UNLESS explicitly restricted
 *      to a foreign country/region (e.g. "Remote - USA", "Remote, Canada").
 *   3. Multi-Location Strings:
 *      Splits multi-location delimiters (";", "/", ",") — if any segment is NCR
 *      or domestic remote, the job is NCR-relevant.
 *   4. Exclusions:
 *      Other Indian cities (Bengaluru, Mumbai, Pune, etc.) and other state codes
 *      ("KA, IN", "MH, IN", etc.) are excluded unless paired with an NCR location.
 */

// ── Physical NCR Keywords ──────────────────────────────────────────────────

export const NCR_KEYWORDS = [
  "delhi",
  "new delhi",
  "gurugram",
  "gurgaon",
  "noida",
  "greater noida",
  "faridabad",
  "ghaziabad",
  "okhla",
  "cyber city",
  "cybercity",
  "connaught place",
  "aerocity",
  "manesar",
  "sahibabad",
  "saket",
] as const;

// ── Indeed / Portal State Codes (NCR Startup Context) ───────────────────────

const NCR_STATE_CODE_PATTERNS = [
  /\bdl\s*,\s*in\b/i,
  /\bdelhi\s*,\s*in\b/i,
  /\bhr\s*,\s*in\b/i,
  /\bup\s*,\s*in\b/i,
];

// ── Foreign Location & Region Exclusions ────────────────────────────────────

// ── Foreign Location & Region Exclusions ────────────────────────────────────

const FOREIGN_COUNTRY_PATTERNS = [
  // North America
  /\b(usa|united\s+states|u\.s\.a?|u\.s\.)\b/i,
  /\b(canada|can)\b/i,
  /\b,\s*(us|usa)\b/i,
  /\b(california|texas|florida|new\s+york|virginia|colorado|massachusetts|pennsylvania|washington|arizona|nevada|north\s+carolina|south\s+carolina|georgia|illinois|ohio|michigan|new\s+jersey|oregon|utah|maryland|indiana|wisconsin|tennessee|missouri|minnesota)\b/i,
  /\b(san\s+francisco|san\s+jose|palo\s+alto|mountain\s+view|sunnyvale|santa\s+clara|seattle|bellevue|cincinnati|chicago|austin|boston|richmond|carmel|philadelphia|tallahassee|atlanta|los\s+angeles|san\s+diego)\b/i,
  // UK & Ireland
  /\b(uk|united\s+kingdom|great\s+britain|england|scotland|wales|london|dublin|ireland)\b/i,
  // Europe
  /\b(germany|deutschland|berlin|munich|frankfurt|france|paris|spain|madrid|barcelona|italy|rome|milan|switzerland|zurich|geneva|netherlands|amsterdam|poland|warsaw|czech\s+republic|prague|austria|vienna|belgium|brussels|sweden|stockholm|denmark|copenhagen|norway|finland|portugal|lisbon|cyprus|ukraine|romania|hungary|estonia|latvia|lithuania|greece|athens)\b/i,
  // Middle East
  /\b(saudi\s+arabia|united\s+arab\s+emirates|uae|dubai|abu\s+dhabi|qatar|kuwait|bahrain|israel|tel\s+aviv)\b/i,
  // Asia-Pacific & Oceania
  /\b(australia|sydney|melbourne|brisbane|new\s+zealand|auckland|singapore|japan|tokyo|south\s+korea|seoul|hong\s+kong|taiwan|taipei|philippines|manila|vietnam|thailand|bangkok|indonesia|jakarta|malaysia|kuala\s+lumpur)\b/i,
  // Latin America
  /\b(brazil|argentina|mexico|chile|colombia|peru|desde\s+casa)\b/i,
  // Foreign Regions
  /\b(emea|apac|latam|europe|asia-pacific|north\s+america|latin\s+america)\b/i,
];

// ── Non-NCR Major Indian Cities (Fast Negative Boundary Check) ───────────────

const NON_NCR_INDIAN_CITIES = [
  "bengaluru",
  "bangalore",
  "mumbai",
  "pune",
  "hyderabad",
  "chennai",
  "kolkata",
  "calcutta",
  "ahmedabad",
  "jaipur",
  "indore",
  "kochi",
  "coimbatore",
  "surat",
  "nagpur",
  "bhubaneswar",
  "chandigarh",
  "mohali",
  "trivandrum",
  "thiruvananthapuram",
  "visakhapatnam",
  "vizag",
  "mysore",
  "mysuru",
  "vadodara",
  "guwahati",
  "patna",
  "bhopal",
  "lucknow",
  "kanpur",
  "varanasi",
  "agra",
  "thane",
  "navi mumbai",
];

const NON_NCR_STATE_CODES = [
  /\bka\s*,\s*in\b/i,
  /\bmh\s*,\s*in\b/i,
  /\btn\s*,\s*in\b/i,
  /\bts\s*,\s*in\b/i,
  /\bgj\s*,\s*in\b/i,
  /\bkl\s*,\s*in\b/i,
  /\bpb\s*,\s*in\b/i,
  /\brj\s*,\s*in\b/i,
  /\bmp\s*,\s*in\b/i,
  /\bwb\s*,\s*in\b/i,
  /\bap\s*,\s*in\b/i,
  /\bct\s*,\s*in\b/i,
  /\bbr\s*,\s*in\b/i,
  /\bjh\s*,\s*in\b/i,
  /\bor\s*,\s*in\b/i,
  /\bod\s*,\s*in\b/i,
  /\bas\s*,\s*in\b/i,
  /\bga\s*,\s*in\b/i,
  /\but\s*,\s*in\b/i,
  /\buk\s*,\s*in\b/i,
  /\bch\s*,\s*in\b/i,
];

export interface JobLocationCandidate {
  location?: string | null;
  city?: string | null;
  country?: string | null;
  isRemote?: boolean | null;
  locationType?: string | null;
}

/**
 * Check if a single location string matches a physical Delhi NCR location.
 */
function isPhysicalDelhiNcrText(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase().trim();

  // 1. Explicit NCR keywords
  for (const kw of NCR_KEYWORDS) {
    if (lower.includes(kw)) {
      // Guard against false positives like "Delhi, OH" (Delhi Township in Ohio, USA)
      if (lower.includes("delhi, oh") || lower.includes("delhi, usa") || lower.includes("delhi township")) {
        return false;
      }
      return true;
    }
  }

  // 2. Indeed-style state codes for NCR (in verified NCR startup context)
  for (const pattern of NCR_STATE_CODE_PATTERNS) {
    if (pattern.test(lower)) {
      // Guard: Make sure it's not a US state abbreviation like ", in, us"
      if (lower.includes(", us") || lower.includes(", usa") || lower.includes(", united states")) {
        return false;
      }
      return true;
    }
  }

  return false;
}

/**
 * Check if a location text is explicitly foreign-restricted.
 */
function isForeignRestricted(text: string, country?: string | null): boolean {
  if (country) {
    const countryLower = country.toLowerCase().trim();
    if (countryLower !== "india" && countryLower !== "in" && countryLower !== "remote / global") {
      for (const pattern of FOREIGN_COUNTRY_PATTERNS) {
        if (pattern.test(countryLower)) return true;
      }
    }
  }

  if (!text) return false;
  const lower = text.toLowerCase().trim();

  for (const pattern of FOREIGN_COUNTRY_PATTERNS) {
    if (pattern.test(lower)) {
      // Check if this text has explicit domestic India remote phrasing e.g. "Remote - India" or "Remote, IN"
      const hasExplicitIndiaRemote =
        lower.includes("remote - india") ||
        lower.includes("remote, in") ||
        lower.includes("india (remote)") ||
        lower.includes("india - remote") ||
        lower.includes("india + remote");

      if (hasExplicitIndiaRemote) {
        // If it specifies an explicit foreign country prefix, still reject
        if (
          lower.startsWith("remote - usa") ||
          lower.startsWith("remote - united states") ||
          lower.startsWith("remote - canada") ||
          lower.startsWith("remote - uk") ||
          lower.startsWith("remote, us") ||
          lower.startsWith("remote, usa")
        ) {
          return true;
        }
        return false;
      }

      return true;
    }
  }

  return false;
}

/**
 * Check if a job is classified as domestic / pan-India remote.
 */
function isDomesticRemote(job: JobLocationCandidate): boolean {
  const loc = (job.location || "").toLowerCase().trim();
  const city = (job.city || "").toLowerCase().trim();
  const combined = `${loc} ${city}`.trim();

  const isRemoteFlag = Boolean(
    job.isRemote === true ||
    (job.locationType && job.locationType.toLowerCase() === "remote") ||
    combined.includes("remote") ||
    combined.includes("work from home") ||
    combined.includes("wfh") ||
    combined.includes("anywhere")
  );

  if (!isRemoteFlag) return false;

  // Reject if explicitly foreign-restricted
  if (isForeignRestricted(combined, job.country)) {
    return false;
  }

  // Reject if explicitly bound to a non-NCR Indian city or non-NCR state code
  // unless there is an explicit pan-India domestic remote indicator
  const hasNonNcrCityOrState =
    NON_NCR_INDIAN_CITIES.some((c) => loc.includes(c) || city.includes(c)) ||
    NON_NCR_STATE_CODES.some((p) => p.test(loc));

  if (hasNonNcrCityOrState) {
    const hasExplicitPanIndiaRemote =
      loc.includes("remote, in") ||
      loc.includes("remote - india") ||
      loc.includes("india (remote)") ||
      loc.includes("india - remote") ||
      loc.includes("india + remote") ||
      loc.includes("work from home") ||
      loc.includes("wfh") ||
      (loc.includes("india") && loc.includes("remote"));

    if (!hasExplicitPanIndiaRemote) {
      return false;
    }
  }

  return true;
}

/**
 * Core Classifier: Is this job relevant to a Delhi NCR job seeker on Startup Radar?
 */
export function isDelhiNcrRelevantJob(job: JobLocationCandidate | null | undefined): boolean {
  if (!job) return false;

  const rawLoc = (job.location || "").trim();
  const rawCity = (job.city || "").trim();

  // 1. Direct Physical NCR Location Check on full string
  if (isPhysicalDelhiNcrText(rawLoc) || isPhysicalDelhiNcrText(rawCity)) {
    return true;
  }

  // 2. Multi-Location Segmentation (handles ";", "/")
  // E.g., "Gurugram, Haryana; Bengaluru, Karnataka" or "Delhi / Mumbai / Bengaluru"
  const delimiters = [";", "/"];
  for (const delim of delimiters) {
    if (rawLoc.includes(delim)) {
      const segments = rawLoc.split(delim).map((s) => s.trim());
      for (const seg of segments) {
        if (isPhysicalDelhiNcrText(seg)) return true;
        if (isDomesticRemote({ ...job, location: seg })) return true;
      }
    }
  }

  // 3. Domestic / Pan-India Remote Check
  if (isDomesticRemote(job)) {
    return true;
  }

  // 4. Default to false for other Indian cities, foreign onsite, and ambiguous locations
  return false;
}
