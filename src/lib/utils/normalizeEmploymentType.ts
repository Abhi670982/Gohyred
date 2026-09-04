import {
  classifyEmploymentType,
  StandardEmploymentType,
} from "./classifyEmploymentType";

export type { StandardEmploymentType };

/**
 * Generic provider-agnostic employment type normalizer.
 * Delegates to canonical token-aware classifier.
 */
export function normalizeEmploymentType(
  rawType?: string | null,
  title?: string
): StandardEmploymentType | undefined {
  if (!rawType && !title) return undefined;
  const res = classifyEmploymentType({ title, rawType });
  return res.standardType;
}
