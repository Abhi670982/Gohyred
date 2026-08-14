const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

export interface ParsedDate {
  timestamp: Date;
  isWithin24Hours: boolean;
}

/**
 * Strict posted-date parser.
 *
 * Returns a REAL posting timestamp from the source, or NULL when the source
 * does not provide a reliable date. NEVER invents a date:
 *
 *   - Numeric relative text ("2 hours ago", "3 days ago", "1 week ago") is
 *     converted to a timestamp using the crawl/reference time (per spec).
 *   - Strong "very recent" signals ("just now", "today", "just posted") are
 *     treated as posted-now (derived from reference time).
 *   - Explicit ISO / absolute dates are used directly.
 *   - Vague text ("recently listed", "recent") and unparseable input return
 *     NULL so callers can store dateless jobs (isDateless = true) instead of
 *     silently using crawl time as the posting date.
 */
export function parsePostedDateStrict(raw: string | null | undefined): Date | null {
  const now = Date.now();
  if (!raw || typeof raw !== "string" || !raw.trim()) {
    return null;
  }

  const text = raw.toLowerCase().trim();

  // ── 1. Strong immediate-recent signals (posted now, from reference time) ──
  if (
    text.includes("just posted") ||
    text.includes("just now") ||
    text.includes("today") ||
    text.includes("moments ago") ||
    text.includes("active today") ||
    text === "new"
  ) {
    const hoursMatch = text.match(/(\d+)\s*hour/);
    if (hoursMatch) {
      const hours = parseInt(hoursMatch[1], 10);
      return new Date(now - hours * 60 * 60 * 1000);
    }
    return new Date(now);
  }

  // ── 2. Yesterday ─────────────────────────────────────────────────────────
  if (text.includes("yesterday")) {
    return new Date(now - 24 * 60 * 60 * 1000);
  }

  // ── 3. "X minutes ago" / "X mins ago" ────────────────────────────────────
  const minutesMatch = text.match(/(\d+)\s*(min|minute)/);
  if (minutesMatch) {
    const ms = parseInt(minutesMatch[1], 10) * 60 * 1000;
    return new Date(now - ms);
  }

  // ── 4. "X hours ago" / "X hr ago" ────────────────────────────────────────
  const hoursMatch = text.match(/(\d+)\s*(hr|hour)/);
  if (hoursMatch) {
    const hours = parseInt(hoursMatch[1], 10);
    return new Date(now - hours * 60 * 60 * 1000);
  }

  // ── 5. "X days ago" ──────────────────────────────────────────────────────
  const daysMatch = text.match(/(\d+)\s*(d|day)/);
  if (daysMatch) {
    const days = parseInt(daysMatch[1], 10);
    return new Date(now - days * 24 * 60 * 60 * 1000);
  }

  // ── 6. "X weeks ago" ─────────────────────────────────────────────────────
  const weeksMatch = text.match(/(\d+)\s*(wk|week)/);
  if (weeksMatch) {
    const weeks = parseInt(weeksMatch[1], 10);
    return new Date(now - weeks * 7 * 24 * 60 * 60 * 1000);
  }

  // ── 7. "X months ago" ────────────────────────────────────────────────────
  const monthsMatch = text.match(/(\d+)\s*(mo|month)/);
  if (monthsMatch) {
    const months = parseInt(monthsMatch[1], 10);
    return new Date(now - months * 30 * 24 * 60 * 60 * 1000);
  }

  // ── 8. Standard ISO or absolute date string ──────────────────────────────
  const parsed = new Date(raw);
  if (!isNaN(parsed.getTime())) {
    return parsed;
  }

  // ── 9. Vague / unparseable → NO reliable date ────────────────────────────
  return null;
}

/**
 * Backward-compatible lenient parser (old behavior): unknown/unparseable dates
 * fall back to the current timestamp instead of NULL. New code should prefer
 * parsePostedDateStrict so crawl time is never stored as the posting date.
 */
export function parsePostedDate(raw: string | null | undefined): ParsedDate {
  const now = Date.now();
  const strict = parsePostedDateStrict(raw);
  if (strict) {
    return {
      timestamp: strict,
      isWithin24Hours: now - strict.getTime() <= TWENTY_FOUR_HOURS_MS,
    };
  }
  return { timestamp: new Date(now), isWithin24Hours: true };
}

/**
 * True when the raw text contains any recognizable posting-date signal.
 * Used to distinguish "source said recently (vague)" from "no date at all".
 */
export function hasPostingDateSignal(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== "string" || !raw.trim()) return false;
  return parsePostedDateStrict(raw) !== null;
}
