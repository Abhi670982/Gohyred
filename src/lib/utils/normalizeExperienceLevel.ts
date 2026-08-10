export type StandardExperienceLevel =
  | "entry"
  | "mid"
  | "senior"
  | "lead"
  | "executive";

/**
 * Generic provider-agnostic experience level normalizer.
 * Maps ATS experience strings and job title patterns into JobFusion's
 * canonical experience levels.
 */
export function normalizeExperienceLevel(
  rawLevel?: string | null,
  title?: string
): StandardExperienceLevel | undefined {
  const levelStr = String(rawLevel || "")
    .trim()
    .toLowerCase()
    .replace(/[-_/]/g, " ");

  const titleStr = String(title || "")
    .trim()
    .toLowerCase()
    .replace(/[-_/]/g, " ");

  const combined = `${levelStr} ${titleStr}`;

  // 1. Executive
  if (
    /\b(director|vp|vice president|head of|cto|chief)\b/i.test(combined) ||
    levelStr.includes("executive")
  ) {
    return "executive";
  }

  // 2. Lead / Principal / Staff / Architect
  if (
    /\b(lead|principal|staff|architect)\b/i.test(combined) ||
    levelStr.includes("lead")
  ) {
    return "lead";
  }

  // 3. Senior
  if (
    /\b(senior|sr|sde 3|sde iii|software engineer 3|software engineer iii)\b/i.test(combined) ||
    levelStr.includes("senior") ||
    levelStr.includes("sr")
  ) {
    return "senior";
  }

  // 4. Entry Level / Fresher / Trainee / Graduate / 0-2 yrs / SDE 1
  if (
    /\b(fresher|entry|junior|jr|trainee|graduate|early career|associate|intern)\b/i.test(combined) ||
    /\b(sde 1|sde i|software engineer 1|software engineer i)\b/i.test(combined) ||
    /\b(0|1)[- ]?(1|2|3)?\s*(years?|yrs?)\b/i.test(combined) ||
    levelStr.includes("entry") ||
    levelStr.includes("junior")
  ) {
    return "entry";
  }

  // 5. Mid Level / Intermediate / SDE 2
  if (
    /\b(mid|intermediate|sde 2|sde ii|software engineer 2|software engineer ii)\b/i.test(combined) ||
    levelStr.includes("mid") ||
    levelStr.includes("intermediate")
  ) {
    return "mid";
  }

  // Return undefined for unclassifiable strings rather than blindly guessing
  return undefined;
}
