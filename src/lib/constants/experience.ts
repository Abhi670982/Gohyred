export interface ExperienceOption {
  value: string;
  label: string;
}

export const EXPERIENCE_OPTIONS: ExperienceOption[] = [
  { value: "entry", label: "Entry-Level (0-2 years)" },
  { value: "mid", label: "Mid-Level (2-5 years)" },
  { value: "senior", label: "Senior (5-8 years)" },
  { value: "lead", label: "(8+ years)" },
];

export const VALID_EXPERIENCE_VALUES = EXPERIENCE_OPTIONS.map((opt) => opt.value);
export const VALID_EXPERIENCE_LABELS = EXPERIENCE_OPTIONS.map((opt) => opt.label);

/**
 * Maps any input experience string to one of the canonical labels.
 * Returns empty string ("") if the input is null, undefined, empty, or "select".
 */
export function normalizeExperience(val?: string | null): string {
  if (!val || !val.trim()) return "";
  const trimmed = val.trim();
  if (trimmed.toLowerCase() === "select") return "";

  // Exact match by label or value
  const match = EXPERIENCE_OPTIONS.find(
    (opt) =>
      opt.label.toLowerCase() === trimmed.toLowerCase() ||
      opt.value.toLowerCase() === trimmed.toLowerCase()
  );
  if (match) return match.label;

  const lower = trimmed.toLowerCase();
  if (lower.includes("entry") || lower.includes("fresh") || lower.includes("0-2") || lower.includes("0") || lower.includes("1")) {
    return "Entry-Level (0-2 years)";
  }
  if (lower.includes("mid") || lower.includes("2-5") || lower.includes("2") || lower.includes("3") || lower.includes("4")) {
    return "Mid-Level (2-5 years)";
  }
  if (lower.includes("senior") || lower.includes("5-8") || lower.includes("5") || lower.includes("6")) {
    return "Senior (5-8 years)";
  }
  if (lower.includes("lead") || lower.includes("8+") || lower.includes("7") || lower.includes("8") || lower.includes("9") || lower.includes("10")) {
    return "(8+ years)";
  }

  return trimmed;
}
