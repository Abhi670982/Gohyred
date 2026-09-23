/**
 * Company Careers Crawler V2 — shared, company-independent normalization core.
 *
 * Every provider driver converts its raw job into a `BoardJobInput` and this
 * module turns it into the one, stable `BoardJobWrite` the persist layer
 * understands. Identity is provider-native and board-qualified:
 *
 *   sourceId  = `${provider}-${boardId}-${rawSourceJobId}`
 *   sourceJobKey = buildSourceJobKey("careers", sourceId)
 *   dedupeHash = sha256(`careers:${company}:${boardId}:${rawSourceJobId}`)
 *   fingerprint = buildCanonicalFingerprint({company,title,location,type})
 *
 * Company is NOT required upstream — it falls back to a humanized board token
 * and is later enriched from registry / board metadata. Global locations and
 * dateless jobs are always kept (never filtered, never dated from crawl time).
 */

import crypto from "crypto";
import { parseJobLocation } from "../../../utils/parseLocation";
import { parsePostedDate } from "../../../utils/parsePostedDate";
import { classifyEmploymentType } from "../../../utils/classifyEmploymentType";
import { canonicalizeUrl } from "../../../url-cleaner";
import { buildJobIdentity } from "../../../job-identity";
import { extractNormalizedSkills } from "../../../skills-extractor";
import { classifyJobDepartment } from "../../../departments";
import { computeFeatured } from "../../../featured-detect";
import type { BoardJobWrite, CareerBoardRow } from "../types";

export interface ProviderJobInput {
  provider: string;
  boardId: string;
  /** Resolved company label (board companyName, or a humanized board token). */
  company: string;
  rawSourceJobId: string;
  title: string;
  rawLocation: string;
  applyUrl?: string | null;
  sourceUrl?: string | null;
  description?: string | null;
  descriptionHtml?: string | null;
  /** Raw provider date; unparseable ⇒ dateless (never fabricated). */
  postedAtRaw?: string | number | Date | null;
  department?: string | null;
  jobTypeRaw?: string | null;
  isRemoteHint?: boolean;
}

/** Humanizes a board token into a readable company fallback. Pure + testable. */
export function humanizeBoardId(boardId: string): string {
  const cleaned = String(boardId || "")
    .replace(/^(greenhouse|workable|recruitee|ashby)-/i, "")
    .trim();
  if (!cleaned) return "Unknown Company";
  return cleaned
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/** Experience level derived from the title, mirroring the careers pipeline. */
export function deriveExperienceLevel(title: string, jobType: string): string {
  const t = String(title || "").toLowerCase();
  if (jobType === "internship") return "entry";
  if (t.includes("senior") || t.includes("sr.") || t.includes("sr ")) return "senior";
  if (t.includes("lead") || t.includes("principal") || t.includes("staff")) return "lead";
  if (t.includes("junior") || t.includes("jr.") || t.includes("entry")) return "entry";
  return "mid";
}

export type BoardLike = Pick<CareerBoardRow, "boardId" | "companyName">;

/**
 * Converts a provider job to the canonical persistable row.
 * Returns null only for truly unusable jobs (blank title / no stable ID).
 */
export function buildBoardJobWrite(
  input: ProviderJobInput,
  board: BoardLike
): BoardJobWrite | null {
  const title = String(input.title || "").trim();
  const rawId = String(input.rawSourceJobId ?? "").trim();
  if (!title || !rawId) return null;

  const company = input.company?.trim() || board.companyName?.trim() || humanizeBoardId(board.boardId);

  const rawLoc = input.rawLocation || "Remote";
  const { location } = parseJobLocation(rawLoc);
  const rawLocText = location.rawLocation || rawLoc;
  const isRemote =
    Boolean(input.isRemoteHint) ||
    location.remoteType === "remote" ||
    /remote|anywhere|work from home|wfh/i.test(rawLocText);

  const sourceId = `${input.provider}-${board.boardId}-${rawId}`;
  const applyUrl = canonicalizeUrl(input.applyUrl) || input.applyUrl || null;
  const description = input.description || `${title} at ${company}. Location: ${rawLocText}.`;

  const empRes = classifyEmploymentType({
    title,
    rawType: input.jobTypeRaw,
    source: "careers",
  });
  const jobType = empRes.standardType;
  const experienceLevel = deriveExperienceLevel(title, jobType);

  const skills = extractNormalizedSkills(title, description, []);
  const department = classifyJobDepartment(title, skills, input.department);

  const dateResult = parsePostedDate(input.postedAtRaw);

  const identity = buildJobIdentity({
    source: "careers",
    sourceJobId: sourceId,
    sourceUrl: input.sourceUrl || input.applyUrl || undefined,
    applyUrl: applyUrl || undefined,
    company,
    title,
    location: rawLocText,
    employmentType: jobType,
  });

  const dedupeHash = crypto
    .createHash("sha256")
    .update(
      `careers:${company.toLowerCase()}:${board.boardId.toLowerCase()}:${rawId.toLowerCase()}`
    )
    .digest("hex");

  return {
    title,
    company,
    location: rawLocText,
    locationType: isRemote ? "remote" : (location.remoteType ?? "onsite"),
    city: location.city ?? null,
    country: location.country ?? null,
    isRemote,
    rawSourceJobId: rawId,
    sourceId,
    sourceJobId: sourceId,
    sourceUrl: identity.canonicalUrl || input.sourceUrl || applyUrl || null,
    applyUrl,
    postedAtDate: dateResult.date ?? null,
    dateConfidence: dateResult.confidence,
    dedupeHash,
    sourceJobKey: identity.sourceJobKey,
    canonicalUrlKey: identity.canonicalUrlKey,
    canonicalUrl: identity.canonicalUrl,
    fingerprint: identity.fingerprint,
    description,
    descriptionHtml: input.descriptionHtml ?? `<p>${description}</p>`,
    skills,
    jobType,
    employmentType: jobType,
    experienceLevel,
    department,
    category: null,
    featured: computeFeatured(title, company),
  };
}

/** Newest content signal from a set of raw jobs across date-key candidates. */
export function deriveContentSignalFrom(
  rawJobs: Array<Record<string, unknown>>,
  dateKeys: readonly string[]
): string | null {
  let latest = 0;
  for (const job of rawJobs) {
    for (const field of dateKeys) {
      const value = job?.[field];
      if (typeof value !== "string" || !value.trim()) continue;
      const t = new Date(value).getTime();
      if (!isNaN(t) && t > latest) latest = t;
    }
  }
  return latest > 0 ? new Date(latest).toISOString() : null;
}