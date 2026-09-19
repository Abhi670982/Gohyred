/**
 * Unified Crawler Orchestrator — Daily Profile System
 *
 * ONE profile is selected per IST calendar day; the ONE scheduled 17:00 IST
 * crawl uses that profile. Selection is deterministic (pure function of the
 * day's date string), so GitHub Actions retries / re-runs on the same day
 * always resolve to the SAME profile and never advance the rotation.
 *
 * Rotation advance rule: the rotation advances only when a run with a LATER
 * date key completes — the dayKey maps to a fixed profile index:
 *   profileIndex(dayKey) = sum(1 per enabled profile-day between the anchor
 *   and dayKey) → enabled-day changes advance the rotation, retries on the
 *   same dayKey cannot.
 *
 * No new DB tables: custom profile overrides / ordering / enabled flags are
 * stored in the existing Settings.featureFlags JSON under key
 * `crawlerProfiles`.
 */

// ─── Anchor: 2026-06-01 IST rotates to profile index 0. Change at your own ──
// risk: changing the anchor re-bases the rotation for all future days.
const ANCHOR_DAY_KEY = "2026-06-01";

// ─── IST day key (YYYY-MM-DD in Asia/Kolkata) ────────────────────────────────
// en-CA locale formats as YYYY-MM-DD; computing it in IST is the single source
// of truth for "which calendar day is this run part of".
export function istDayKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Milliseconds to add to a UTC timestamp to read wall-clock IST (+5:30). */
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * UTC instant of 17:00 IST for the IST calendar day of `date`.
 * 17:00 IST === 11:30 UTC.
 */
export function utcInstantForIst5pm(dayKey: string): Date {
  return new Date(`${dayKey}T17:00:00.000+05:30`);
}

/** The UTC cron expression for the daily 17:00 IST schedule. */
export const DAILY_5PM_IST_CRON = "30 11 * * *";

// ─── Profile shape ───────────────────────────────────────────────────────────

export interface CrawlerProfile {
  /** Stable identifier used by Storage + logs (never re-use after delete). */
  id: string;
  name: string;
  keywords: string[];
  location: string;
  /** Subset of Playwright sources to use for this profile (optional). */
  playwrightSources?: string[];
  /** Optional portals subset; empty/undefined = existing default chain. */
  portals?: string[];
  /** Optional JobSpy sites; empty/undefined = existing default chain. */
  jobspySites?: string[];
  /** Whether the profile participates in rotation. */
  enabled: boolean;
}

export const DEFAULT_PROFILES: CrawlerProfile[] = [
  {
    id: "profile-software-india",
    name: "Software / SDE — India",
    keywords: ["Software Engineer", "SDE", "Full Stack Developer"],
    location: "India",
    enabled: true,
  },
  {
    id: "profile-ai-gurgaon",
    name: "AI / ML — Gurgaon",
    keywords: ["AI Engineer", "Machine Learning Engineer", "Data Scientist"],
    location: "Gurgaon",
    enabled: true,
  },
  {
    id: "profile-frontend-bangalore",
    name: "Frontend — Bangalore",
    keywords: ["Frontend Developer", "React Developer", "Next.js Developer"],
    location: "Bangalore",
    enabled: true,
  },
  {
    id: "profile-backend-hyderabad",
    name: "Backend — Hyderabad",
    keywords: ["Backend Developer", "Node.js Developer", "Java Developer"],
    location: "Hyderabad",
    enabled: true,
  },
];

// ─── Settings.featureFlags storage (no new tables) ───────────────────────────

export const CRAWLER_PROFILES_FLAG_KEY = "crawlerProfiles";

export interface StoredCrawlerProfiles {
  profiles: CrawlerProfile[];
  /** Rotation anchor override (ISO day key). Empty = default anchor. */
  anchorDayKey?: string;
}

export function isStoredCrawlerProfiles(v: unknown): v is StoredCrawlerProfiles {
  if (!v || typeof v !== "object") return false;
  const obj = v as Record<string, unknown>;
  return Array.isArray(obj.profiles);
}

/** Parse featureFlags JSON safely (raw may be object or JSON string). */
function parseFeatureFlags(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as Record<string, unknown>;
  return {};
}

/** Read the profile registry from Settings.featureFlags (falls back to defaults). */
export async function loadCrawlerProfiles(): Promise<StoredCrawlerProfiles> {
  try {
    const { prisma } = await import("../prisma");
    const settings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
      select: { featureFlags: true },
    });
    const flags = parseFeatureFlags(settings?.featureFlags);
    const stored = flags[CRAWLER_PROFILES_FLAG_KEY];
    if (isStoredCrawlerProfiles(stored) && stored.profiles.length > 0) {
      return stored;
    }
  } catch {
    // fall through to defaults (e.g. no DB in unit tests)
  }
  return { profiles: DEFAULT_PROFILES };
}

/** Persist the profile registry into Settings.featureFlags (merge, not clobber). */
export async function saveCrawlerProfiles(stored: StoredCrawlerProfiles): Promise<void> {
  const { prisma } = await import("../prisma");
  const settings = await prisma.settings.findUnique({
    where: { settingsId: "global" },
    select: { featureFlags: true },
  });
  const flags = parseFeatureFlags(settings?.featureFlags);
  flags[CRAWLER_PROFILES_FLAG_KEY] = stored;
  await prisma.settings.update({
    where: { settingsId: "global" },
    data: { featureFlags: flags as any },
  });
}

// ─── Deterministic rotation ──────────────────────────────────────────────────

/** Number of days between two YYYY-MM-DD day keys (b - a, in whole days). */
export function dayKeyDiff(a: string, b: string): number {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  const aMs = Date.UTC(ay, am - 1, ad);
  const bMs = Date.UTC(by, bm - 1, bd);
  return Math.round((bMs - aMs) / 86_400_000);
}

/**
 * Deterministic profile selection.
 *
 * Only ENABLED profiles take a "turn": each elapsed enabled-profile day
 * advances the rotation by one. Pure function of (dayKey, profiles) → the
 * same calendar day ALWAYS resolves to the same profile regardless of how
 * many times it is computed (workflow retries are safe).
 */
export function selectProfileForDay(
  dayKey: string,
  profiles: CrawlerProfile[]
): CrawlerProfile {
  const enabled = profiles.filter((p) => p.enabled);
  if (enabled.length === 0) {
    throw new Error("No enabled crawler profiles configured.");
  }
  const diff = dayKeyDiff(ANCHOR_DAY_KEY, dayKey);
  // Each elapsed calendar day advances the rotation by exactly one turn;
  // retries on the same day recompute the same index. Negative-safe modulo
  // for days before the anchor.
  const n = enabled.length;
  const idx = ((diff % n) + n) % n;
  return enabled[idx];
}

/** Today's profile (convenience wrapper over loadCrawlerProfiles). */
export async function selectTodaysProfile(): Promise<{
  dayKey: string;
  profile: CrawlerProfile;
}> {
  const { profiles } = await loadCrawlerProfiles();
  const dayKey = istDayKey();
  return { dayKey, profile: selectProfileForDay(dayKey, profiles) };
}

/**
 * The profile that the NEXT rotation day (dayKey + 1 IST) will select.
 * Used only for dashboard display ("Next in rotation").
 */
export async function selectTomorrowsProfile(): Promise<CrawlerProfile | null> {
  try {
    const { profiles } = await loadCrawlerProfiles();
    const tomorrowUtc = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return selectProfileForDay(istDayKey(tomorrowUtc), profiles);
  } catch {
    return null;
  }
}

// ─── Schedule metadata for the dashboard ─────────────────────────────────────

export interface ScheduleInfo {
  /** Human-readable schedule label. */
  label: string;
  /** UTC cron expression used by GitHub Actions. */
  cronUtc: string;
  /** UTC instant of today's (or next) 17:00 IST run. */
  nextRunUtc: Date;
}

export function getScheduleInfo(now: Date = new Date()): ScheduleInfo {
  const dayKey = istDayKey(now);
  let next = utcInstantForIst5pm(dayKey);
  if (next.getTime() <= now.getTime()) {
    const nextDay = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    next = utcInstantForIst5pm(istDayKey(nextDay));
  }
  return {
    label: "Daily at 5:00 PM IST",
    cronUtc: DAILY_5PM_IST_CRON,
    nextRunUtc: next,
  };
}
