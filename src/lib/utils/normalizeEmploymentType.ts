export type StandardEmploymentType =
  | "full-time"
  | "part-time"
  | "contract"
  | "internship"
  | "freelance";

/**
 * Generic provider-agnostic employment type normalizer.
 * Normalizes ATS source strings (e.g. "Full Time", "Permanent", "Regular", "Contractor", "Internship")
 * to JobFusion's canonical employment types.
 */
export function normalizeEmploymentType(
  rawType?: string | null,
  title?: string
): StandardEmploymentType | undefined {
  const typeStr = String(rawType || "")
    .trim()
    .toLowerCase()
    .replace(/[-_/]/g, " ");

  const titleStr = String(title || "")
    .trim()
    .toLowerCase()
    .replace(/[-_/]/g, " ");

  const combined = `${typeStr} ${titleStr}`;

  // 1. Internship / Trainee / Apprentice / Co-op
  if (
    typeStr.includes("intern") ||
    typeStr.includes("trainee") ||
    typeStr.includes("apprentice") ||
    typeStr.includes("co op") ||
    typeStr.includes("coop") ||
    titleStr.includes("intern") ||
    titleStr.includes("trainee") ||
    titleStr.includes("apprentice")
  ) {
    return "internship";
  }

  // 2. Contract / Temporary / Fixed-term / Consultant
  if (
    typeStr.includes("contract") ||
    typeStr.includes("temporary") ||
    typeStr.includes("temp") ||
    typeStr.includes("fixed term") ||
    typeStr.includes("consultant") ||
    titleStr.includes("contract") ||
    titleStr.includes("freelance contract")
  ) {
    return "contract";
  }

  // 3. Part-time
  if (
    typeStr.includes("part time") ||
    typeStr.includes("parttime") ||
    typeStr === "pt" ||
    titleStr.includes("part time") ||
    titleStr.includes("parttime")
  ) {
    return "part-time";
  }

  // 4. Freelance
  if (
    typeStr.includes("freelance") ||
    typeStr.includes("self employed") ||
    titleStr.includes("freelance")
  ) {
    return "freelance";
  }

  // 5. Full-time / Permanent / Regular
  if (
    typeStr.includes("full time") ||
    typeStr.includes("fulltime") ||
    typeStr.includes("full_time") ||
    typeStr.includes("permanent") ||
    typeStr.includes("regular") ||
    typeStr.includes("perm") ||
    typeStr === "ft" ||
    titleStr.includes("full time") ||
    titleStr.includes("fulltime")
  ) {
    return "full-time";
  }

  // Do not blindly classify unknown values as full-time if typeStr is unrecognized and title has no indicator
  return undefined;
}

