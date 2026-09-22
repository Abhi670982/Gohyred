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
 * Extracts start date and last date from a government job posting
 */
export function extractGovtJobDates(job: {
  application_start?: string | null;
  application_end?: string | null;
  created_at?: string | null;
  startDate?: string | null;
  lastDate?: string | null;
  extracted_json?: {
    dates?: string[] | null;
  } | null;
}): { startDate: string | null; lastDate: string | null } {
  if (job.startDate || job.lastDate) {
    return {
      startDate: formatGovtDate(job.startDate),
      lastDate: formatGovtDate(job.lastDate),
    };
  }

  let rawStart: string | null = null;
  let rawLast: string | null = null;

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
          lower.includes('commence'))
      ) {
        const parts = item.split(/[:\-–]/);
        if (parts.length > 1) {
          rawStart = parts.slice(1).join(':').trim();
        }
      }

      // Last date check: look for apply online last date / registration last date / closing date / end date
      if (
        !rawLast &&
        (lower.includes('last date for apply') ||
          lower.includes('last date to apply') ||
          lower.includes('last date for registration') ||
          lower.includes('closing date') ||
          lower.includes('end date') ||
          (lower.includes('last date') &&
            !lower.includes('fee') &&
            !lower.includes('correction') &&
            !lower.includes('hard copy') &&
            !lower.includes('modify')))
      ) {
        const parts = item.split(/[:\-–]/);
        if (parts.length > 1) {
          rawLast = parts.slice(1).join(':').trim();
        }
      }
    }
  }

  // Fallbacks to direct table columns if not found in extracted dates list
  if (!rawStart && job.application_start) rawStart = job.application_start;
  if (!rawLast && job.application_end) rawLast = job.application_end;

  return {
    startDate: formatGovtDate(rawStart),
    lastDate: formatGovtDate(rawLast),
  };
}
