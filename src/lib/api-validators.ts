/**
 * Shared input validation utility for API routes.
 * Prevents parameter injection, ReDoS, and invalid pagination.
 */

const ALLOWED_SORT_FIELDS = ["postedAt", "salaryMin", "fetchedAt", "latest", "oldest", "relevance"] as const;
type SortField = (typeof ALLOWED_SORT_FIELDS)[number];

export interface ValidatedJobsQuery {
  page: number;
  limit: number;
  q: string;
  location: string;
  skills: string;
  sortBy: SortField;
  order: "asc" | "desc";
}

export function validateJobsQuery(
  searchParams: URLSearchParams
): ValidatedJobsQuery {
  // Pagination — clamp to safe ranges
  const page = Math.max(
    1,
    parseInt(searchParams.get("page") || "1", 10) || 1
  );
  const limit = Math.min(
    100,
    Math.max(1, parseInt(searchParams.get("limit") || "20", 10) || 20)
  );

  // String params — truncate to prevent oversized inputs
  const q = (searchParams.get("q") || "").slice(0, 200).trim();
  const location = (searchParams.get("location") || "").slice(0, 100).trim();
  const skills = (searchParams.get("skills") || "").slice(0, 500).trim();

  // Sort field — allowlist to prevent injection
  // Legacy 'postedAt' maps to 'latest'; unrecognized values default to 'latest'.
  const rawSortBy = searchParams.get("sortBy") || "";
  let normalizedSortBy: string = rawSortBy;
  if (normalizedSortBy === 'postedAt') normalizedSortBy = 'latest';
  const sortBy: SortField = (ALLOWED_SORT_FIELDS as readonly string[]).includes(
    normalizedSortBy as SortField
  )
    ? (normalizedSortBy as SortField)
    : "latest";

  // Sort order — binary choice only
  const order: "asc" | "desc" =
    searchParams.get("order") === "asc" ? "asc" : "desc";

  return { page, limit, q, location, skills, sortBy, order };
}

/**
 * Escape a string for safe use as a MongoDB regex pattern.
 * Prevents ReDoS via catastrophic backtracking.
 */
export function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * List of system-protected fields that client requests must never write or mutate.
 */
export const PROTECTED_SYSTEM_FIELDS = [
  "clerkId",
  "userId",
  "role",
  "isAdmin",
  "subscription",
  "plan",
  "planId",
  "credits",
  "usage",
  "paymentStatus",
  "subscriptionStatus",
  "ownerId",
  "createdAt",
  "updatedAt",
  "_id",
  "id",
] as const;

/**
 * Strip protected fields from any incoming request body object to prevent mass assignment vulnerabilities.
 */
export function stripProtectedFields<T extends Record<string, any>>(obj: T): Partial<T> {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    return {};
  }
  const clean: Record<string, any> = { ...obj };
  for (const field of PROTECTED_SYSTEM_FIELDS) {
    delete clean[field];
  }
  return clean as Partial<T>;
}

/**
 * Clamp pagination parameters safely.
 */
export function validatePagination(
  searchParams: URLSearchParams,
  defaultLimit = 10,
  maxLimit = 100
): { page: number; limit: number; skip: number } {
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
  const limit = Math.min(
    maxLimit,
    Math.max(1, parseInt(searchParams.get("limit") || String(defaultLimit), 10) || defaultLimit)
  );
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

