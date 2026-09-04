/**
 * Gohyred Canonical Employment-Type Classifier
 *
 * Provides pure, deterministic, token-aware classification of employment types
 * across all ingestion adapters, crawlers, pipelines, and persistence paths.
 *
 * Precedence:
 * 1. Strong title-level internship signal (Token & multilingual aware, word-boundary enforced)
 * 2. Reliable explicit source metadata (unless corrupted by known upstream false positives)
 * 3. Title-level contract / temporary / part-time / freelance signal
 * 4. Platform-level guarantee (e.g., Internshala defaults)
 * 5. Fallback metadata normalization
 * 6. Default: "full-time"
 */

export type StandardEmploymentType =
  | "full-time"
  | "part-time"
  | "contract"
  | "internship"
  | "freelance"
  | "temporary";

export interface EmploymentTypeClassificationInput {
  title?: string | null;
  rawType?: string | null;
  employmentType?: string | null;
  jobType?: string | null;
  source?: string | null;
}

export interface EmploymentTypeClassificationResult {
  /** Canonical standardized string */
  standardType: StandardEmploymentType;
  /** Prisma JobType enum compatible string */
  prismaType: "full_time" | "part_time" | "contract" | "internship" | "freelance";
  /** Prisma Job.jobType column string */
  prismaJobType: string;
  /** Rule that matched for diagnostic auditing */
  matchedBy: "title_internship" | "title_other" | "source_metadata" | "platform_guarantee" | "fallback_default";
}

// ── Token & Word-Boundary Regex Patterns ─────────────────────────────────────

/**
 * Positive internship tokens:
 * - English: intern, interns, internship, internships
 * - Multilingual (Observed in dataset):
 *   - Portuguese/Spanish: estagiario, estagiaria, estagio, practicante, pasantia, pasante
 *   - French/Dutch: stagiaire, stagiair
 *   - German: schulerpraktikum, schuelerpraktikum, praktikum, praktikant, praktikantin
 *   - Turkish: stajyeri, stajyer, staj
 *   - Italian: tirocinio, tirocinante, stagista
 */
const INTERNSHIP_TITLE_REGEX =
  /\b(intern|interns|internship|internships|estagiario|estagiaria|estagio|practicante|pasantia|pasante|stagiaire|stagiaires|stagiair|schulerpraktikum|schuelerpraktikum|praktikum|praktikant|praktikantin|stajyeri|stajyer|staj|tirocinio|tirocinante|stagista)\b/i;

/**
 * Words that contain "intern" as a substring but are NOT internships.
 * Used to guard metadata when upstream buggy scrapers misclassified title strings.
 */
const NON_INTERNSHIP_COLLISIONS_REGEX =
  /\b(internal|international|internet|interim|intermediate|interval|internist)\b/i;

const CONTRACT_TITLE_REGEX = /\b(contract|contractor|contractual|freelance|freelancer)\b/i;
const TEMPORARY_TITLE_REGEX = /\b(temporary|temp)\b/i;
const PART_TIME_TITLE_REGEX = /\b(part[- ]time|parttime)\b/i;
const FREELANCE_TITLE_REGEX = /\b(freelance|freelancer|gig)\b/i;

/** Strips combining diacritical marks (accents) for uniform matching */
function normalizeText(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Normalizes raw metadata string into a canonical employment type if recognizable.
 */
function parseRawMetadataType(raw?: string | null): StandardEmploymentType | null {
  const norm = normalizeText(raw);
  if (!norm) return null;

  // Exact or boundary matches on metadata
  if (/\b(intern|internship|estagio|pasantia|praktikum|stagiaire)\b/.test(norm)) {
    return "internship";
  }
  if (/\b(part[- ]?time|parttime)\b/.test(norm)) {
    return "part-time";
  }
  if (/\b(freelance|freelancer|gig)\b/.test(norm)) {
    return "freelance";
  }
  if (/\b(temporary|temp)\b/.test(norm)) {
    return "temporary";
  }
  if (/\b(contract|contractor|contractual|c2c|1099)\b/.test(norm)) {
    return "contract";
  }
  if (/\b(full[- ]?time|fulltime|permanent|regular|direct[- ]?hire)\b/.test(norm)) {
    return "full-time";
  }

  return null;
}

/**
 * Core canonical employment-type classifier.
 */
export function classifyEmploymentType(
  input: EmploymentTypeClassificationInput
): EmploymentTypeClassificationResult {
  const normTitle = normalizeText(input.title);
  const rawMeta = input.rawType || input.employmentType || input.jobType;
  const parsedMeta = parseRawMetadataType(rawMeta);
  const src = (input.source || "").toLowerCase().trim();

  // ── 1. Strong title-level internship signal ─────────────────────────────────
  // Title explicitly specifies internship via token-aware word boundary.
  // Note: "Trainee", "Apprentice", "Co-op" are intentionally NOT matched here
  // and do NOT automatically become internships unless explicit intern token exists.
  if (normTitle && INTERNSHIP_TITLE_REGEX.test(normTitle)) {
    return buildResult("internship", "title_internship");
  }

  // ── 2. Reliable explicit source employment metadata ─────────────────────────
  // When source metadata specifies an employment type, verify it does not contradict
  // a known title false-positive (e.g. "Internal Audit Manager" tagged as "internship" by a buggy scraper).
  if (parsedMeta) {
    if (parsedMeta === "internship") {
      // Guard: If title has a known non-intern collision (like "Internal Audit" or "Internet Operations")
      // and lacks any real internship token, reject the upstream false-positive internship metadata.
      if (normTitle && NON_INTERNSHIP_COLLISIONS_REGEX.test(normTitle) && !INTERNSHIP_TITLE_REGEX.test(normTitle)) {
        // Reject false-positive metadata; fall through to title / default
      } else {
        return buildResult("internship", "source_metadata");
      }
    } else {
      return buildResult(parsedMeta, "source_metadata");
    }
  }

  // ── 3. Explicit title-level contract / temporary / part-time / freelance ────
  if (normTitle) {
    if (TEMPORARY_TITLE_REGEX.test(normTitle)) {
      return buildResult("temporary", "title_other");
    }
    if (FREELANCE_TITLE_REGEX.test(normTitle)) {
      return buildResult("freelance", "title_other");
    }
    if (CONTRACT_TITLE_REGEX.test(normTitle)) {
      return buildResult("contract", "title_other");
    }
    if (PART_TIME_TITLE_REGEX.test(normTitle)) {
      return buildResult("part-time", "title_other");
    }
  }

  // ── 4. Platform-level guarantees ───────────────────────────────────────────
  if (src === "internshala") {
    // Internshala is primarily an internship portal. If title does not specify
    // full-time/contract, default to internship.
    if (!normTitle.includes("full time") && !normTitle.includes("full-time") && !normTitle.includes("job")) {
      return buildResult("internship", "platform_guarantee");
    }
  }

  // ── 5. Default Fallback ────────────────────────────────────────────────────
  return buildResult("full-time", "fallback_default");
}

/** Helper to construct uniform classification output */
function buildResult(
  standardType: StandardEmploymentType,
  matchedBy: EmploymentTypeClassificationResult["matchedBy"]
): EmploymentTypeClassificationResult {
  let prismaType: EmploymentTypeClassificationResult["prismaType"] = "full_time";
  let prismaJobType: string = standardType;

  switch (standardType) {
    case "internship":
      prismaType = "internship";
      prismaJobType = "internship";
      break;
    case "part-time":
      prismaType = "part_time";
      prismaJobType = "part-time";
      break;
    case "contract":
      prismaType = "contract";
      prismaJobType = "contract";
      break;
    case "temporary":
      // Prisma JobType enum supports full_time, part_time, contract, internship, freelance.
      // Temporary maps to contract enum in DB, while jobType preserves "temporary".
      prismaType = "contract";
      prismaJobType = "temporary";
      break;
    case "freelance":
      prismaType = "freelance";
      prismaJobType = "freelance";
      break;
    case "full-time":
    default:
      prismaType = "full_time";
      prismaJobType = "full-time";
      break;
  }

  return {
    standardType,
    prismaType,
    prismaJobType,
    matchedBy,
  };
}
