/**
 * Formats a date string to clean DD/MM/YYYY or descriptive text
 */
export function formatGovtDate(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  // If DD/MM/YYYY or D/M/YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${day}/${month}/${year}`;
  }

  // If YYYY-MM-DD
  const ymdMatch = trimmed.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const month = ymdMatch[2].padStart(2, '0');
    const day = ymdMatch[3].padStart(2, '0');
    return `${day}/${month}/${year}`;
  }

  // If contains embedded date like "27/09/2026 (Date Extended)" or "11/03/2026 upto 09 PM"
  const embeddedDateMatch = trimmed.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
  if (embeddedDateMatch) {
    return formatGovtDate(embeddedDateMatch[1]);
  }

  return trimmed.replace(/^[:\s–-]+/, '').trim();
}

/**
 * Extracts start date and last date from a government job posting.
 * If an extended date / period (e.g. Phase II, Date Extended, with Late Fee) is present,
 * it prioritizes the extended deadline as the effective lastDate.
 */
export function extractGovtJobDates(job: {
  application_start?: string | null;
  application_end?: string | null;
  created_at?: string | null;
  startDate?: string | null;
  lastDate?: string | null;
  isExtended?: boolean;
  title?: string | null;
  extracted_json?: {
    dates?: string[] | null;
  } | null;
}): {
  startDate: string | null;
  lastDate: string | null;
  regularLastDate: string | null;
  extendedLastDate: string | null;
  isExtended: boolean;
} {
  if (job.startDate && job.lastDate) {
    return {
      startDate: formatGovtDate(job.startDate),
      lastDate: formatGovtDate(job.lastDate),
      regularLastDate: formatGovtDate(job.lastDate),
      extendedLastDate: null,
      isExtended: !!job.isExtended,
    };
  }

  let rawStart: string | null = null;
  let rawRegularLast: string | null = null;
  let rawExtendedLast: string | null = null;

  let jsonObj: any = job.extracted_json;
  if (typeof jsonObj === 'string') {
    try {
      jsonObj = JSON.parse(jsonObj);
    } catch {}
  }

  const datesList = jsonObj?.dates || [];
  if (Array.isArray(datesList)) {
    for (const item of datesList) {
      if (typeof item !== 'string') continue;
      const lower = item.toLowerCase();

      // Start date check: look for begin / start / open / commence
      if (
        !rawStart &&
        (lower.includes('begin') ||
          lower.includes('start') ||
          lower.includes('open') ||
          lower.includes('starting') ||
          lower.includes('commence')) &&
        !lower.includes('exam') &&
        !lower.includes('admit') &&
        !lower.includes('result') &&
        !lower.includes('training')
      ) {
        const parts = item.split(/[:\-–]/);
        if (parts.length > 1) {
          rawStart = parts.slice(1).join(':').trim();
        }
      }

      // Check if this date entry represents an extended application window or late fee period
      const isExtended =
        lower.includes('extended') ||
        lower.includes('extend') ||
        lower.includes('with late fee') ||
        lower.includes('with late fees') ||
        lower.includes('late fee') ||
        lower.includes('late fees') ||
        lower.includes('phase ii') ||
        lower.includes('phase 2') ||
        lower.includes('re-open') ||
        lower.includes('reopen');

      const isApplicationLastDate =
        lower.includes('last date for apply') ||
        lower.includes('last date to apply') ||
        lower.includes('last date for registration') ||
        lower.includes('last date online') ||
        lower.includes('closing date') ||
        lower.includes('end date') ||
        lower.includes('last date with late') ||
        (lower.includes('last date') &&
          !lower.includes('correction') &&
          !lower.includes('hard copy') &&
          !lower.includes('modify') &&
          !lower.includes('admit') &&
          !lower.includes('result') &&
          !lower.includes('answer key') &&
          !lower.includes('re-exam'));

      if (isApplicationLastDate) {
        const parts = item.split(/[:\-–]/);
        if (parts.length > 1) {
          const val = parts.slice(1).join(':').trim();
          const parsed = parseGovtDate(val);
          if (isExtended) {
            // Track extended date: keep the latest valid date among extended entries
            if (parsed) {
              const currentExtTime = parseGovtDate(rawExtendedLast)?.getTime() || 0;
              if (!rawExtendedLast || parsed.getTime() > currentExtTime) {
                rawExtendedLast = val;
              }
            } else if (!rawExtendedLast) {
              rawExtendedLast = val;
            }
          } else {
            // Track regular last date: keep the latest valid date among regular entries
            if (parsed) {
              const currentRegTime = parseGovtDate(rawRegularLast)?.getTime() || 0;
              if (!rawRegularLast || parsed.getTime() > currentRegTime) {
                rawRegularLast = val;
              }
            } else if (!rawRegularLast) {
              rawRegularLast = val;
            }
          }
        }
      }
    }
  }

  // Resolve effective chosen last date: extended date takes precedence if valid and >= regular
  const pExt = parseGovtDate(rawExtendedLast);
  const pReg = parseGovtDate(rawRegularLast);

  let chosenLast = rawRegularLast;
  let isExtendedDate = false;

  if (pExt && pReg) {
    // Both have valid dates: if extended >= regular, extended wins!
    if (pExt.getTime() >= pReg.getTime()) {
      chosenLast = rawExtendedLast;
      isExtendedDate = true;
    } else {
      chosenLast = rawRegularLast;
    }
  } else if (pExt && !pReg) {
    // Only extended has a valid date
    chosenLast = rawExtendedLast;
    isExtendedDate = true;
  } else if (!pExt && pReg) {
    // Only regular has a valid date: keep valid date over unparsed text
    chosenLast = rawRegularLast;
  } else {
    // Neither has a valid date: fall back to whatever text was found
    chosenLast = rawExtendedLast || rawRegularLast;
    if (rawExtendedLast) isExtendedDate = true;
  }

  // Fallbacks to direct table columns if not found in extracted dates list
  if (!rawStart && job.application_start) rawStart = job.application_start;
  if (!chosenLast && job.application_end) chosenLast = job.application_end;

  const titleLower = (job.title || '').toLowerCase();
  if (titleLower.includes('date extended') || titleLower.includes('extended')) {
    isExtendedDate = true;
  }

  return {
    startDate: formatGovtDate(rawStart),
    lastDate: formatGovtDate(chosenLast),
    regularLastDate: formatGovtDate(rawRegularLast),
    extendedLastDate: formatGovtDate(rawExtendedLast),
    isExtended: isExtendedDate,
  };
}

/**
 * Parses a govt date string (DD/MM/YYYY or YYYY-MM-DD) into a Date object set to 23:59:59.999.
 * Returns null if the string cannot be parsed into a calendar date.
 */
export function parseGovtDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const formatted = formatGovtDate(dateStr);
  if (!formatted) return null;

  // DD/MM/YYYY
  const dmy = formatted.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10) - 1; // 0-indexed month
    const year = parseInt(dmy[3], 10);
    const d = new Date(year, month, day, 23, 59, 59, 999);
    if (!isNaN(d.getTime())) return d;
  }

  // YYYY-MM-DD
  const ymd = formatted.match(/^(\d{4})\-(\d{1,2})\-(\d{1,2})$/);
  if (ymd) {
    const year = parseInt(ymd[1], 10);
    const month = parseInt(ymd[2], 10) - 1;
    const day = parseInt(ymd[3], 10);
    const d = new Date(year, month, day, 23, 59, 59, 999);
    if (!isNaN(d.getTime())) return d;
  }

  return null;
}

/**
 * Checks whether a government job or admission has expired.
 * A posting is considered expired if its application deadline (lastDate or application_end)
 * has already passed (end-of-day timestamp < current timestamp).
 * 
 * If no valid deadline is present (e.g. "Coming Soon", "Notified Soon", null), returns false (active).
 */
export function isGovtJobExpired(job: {
  lastDate?: string | null;
  startDate?: string | null;
  application_start?: string | null;
  application_end?: string | null;
  extracted_json?: any;
}): boolean {
  if (!job) return false;

  // 1. If extracted_json exists, extract the most accurate dates (including extended deadline)
  if (job.extracted_json) {
    const dates = extractGovtJobDates(job);
    if (dates.lastDate) {
      const parsed = parseGovtDate(dates.lastDate);
      if (parsed) {
        return parsed.getTime() < Date.now();
      }
    }
  }

  // 2. Direct lastDate property (if already formatted/extracted)
  if (job.lastDate) {
    const parsed = parseGovtDate(job.lastDate);
    if (parsed) {
      return parsed.getTime() < Date.now();
    }
  }

  // 3. Fallback to direct application_end database field
  if (job.application_end) {
    const parsed = parseGovtDate(job.application_end);
    if (parsed) {
      return parsed.getTime() < Date.now();
    }
    const native = new Date(job.application_end);
    if (!isNaN(native.getTime())) {
      native.setHours(23, 59, 59, 999);
      return native.getTime() < Date.now();
    }
  }

  return false;
}
