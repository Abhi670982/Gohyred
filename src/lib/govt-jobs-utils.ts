/**
 * Formats a date string to clean DD MMM YYYY or descriptive text
 */
export function formatGovtDate(rawDate: string | null | undefined): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // If DD/MM/YYYY or D/M/YYYY or DD.MM.YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const monthIdx = parseInt(dmyMatch[2], 10) - 1;
    const year = dmyMatch[3];
    if (monthIdx >= 0 && monthIdx <= 11) {
      return `${day} ${MONTHS[monthIdx]} ${year}`;
    }
  }

  // If YYYY-MM-DD or YYYY.MM.DD
  const ymdMatch = trimmed.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})/);
  if (ymdMatch) {
    const year = ymdMatch[1];
    const monthIdx = parseInt(ymdMatch[2], 10) - 1;
    const day = ymdMatch[3].padStart(2, '0');
    if (monthIdx >= 0 && monthIdx <= 11) {
      return `${day} ${MONTHS[monthIdx]} ${year}`;
    }
  }

  // If contains embedded date like "27/09/2026 (Date Extended)" or "11.03.2026 upto 09 PM"
  const embeddedDateMatch = trimmed.match(/(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{4})/);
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
    } catch { }
  }

  const datesList: string[] = Array.isArray(jsonObj?.dates) ? [...jsonObj.dates] : [];

  if (jsonObj) {
    try {
      const tables = processJobTables(job);
      for (const t of tables) {
        if (t.headers.length === 2 || (t.headers.some(h => h.toLowerCase().includes('event')) && t.headers.some(h => h.toLowerCase().includes('date')))) {
          if (t.headers[0] && t.headers[1]) datesList.push(`${t.headers[0]}: ${t.headers[1]}`);
          for (const row of t.rows) {
            if (row[0] && row[1]) datesList.push(`${row[0]}: ${row[1]}`);
          }
        }
      }
    } catch {}
  }

  if (Array.isArray(datesList)) {
    for (const item of datesList) {
      if (typeof item !== 'string') continue;
      const lower = item.toLowerCase();
      // Start date check: look for online registration begin/start/open keywords
      if (
        !rawStart &&
        (lower.includes('begin') ||
          lower.includes('start') ||
          lower.includes('open') ||
          lower.includes('starting') ||
          lower.includes('commence') ||
          lower.includes('apply online')) &&
        !lower.includes('exam') &&
        !lower.includes('admit') &&
        !lower.includes('result') &&
        !lower.includes('training') &&
        !lower.includes('notification') // notification date is NOT the application start
      ) {
        const match = item.match(/[:\-–]\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}.*)/)
        if (match) {
          rawStart = match[1].trim();
        } else {
          const parts = item.split(':');
          if (parts.length > 1) {
            rawStart = parts.slice(1).join(':').trim();
          } else {
            const dashParts = item.split(/[-\u2013\u2014]\s+/);
            if (dashParts.length > 1) rawStart = dashParts.slice(1).join('-').trim();
          }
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
        lower.includes('last date for receipt') ||
        lower.includes('last date of receipt') ||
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
          !lower.includes('walk-in') &&
          !lower.includes('walkin') &&
          !lower.includes('interview') &&
          !lower.includes('re-exam'));

      if (isApplicationLastDate) {
        let val = '';
        const match = item.match(/[:\-–]\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}.*)/);
        if (match) {
          val = match[1].trim();
        } else {
          const parts = item.split(':');
          if (parts.length > 1) {
            val = parts.slice(1).join(':').trim();
          } else {
            const dashParts = item.split(/[-\u2013\u2014]\s+/);
            if (dashParts.length > 1) val = dashParts.slice(1).join('-').trim();
          }
        }

        if (val) {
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

  // DD MMM YYYY (e.g. "04 Sep 2026")
  const dMmmY = formatted.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
  if (dMmmY) {
    const day = parseInt(dMmmY[1], 10);
    const monthStr = dMmmY[2].toLowerCase();
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const month = MONTHS.indexOf(monthStr);
    const year = parseInt(dMmmY[3], 10);
    if (month !== -1) {
      const d = new Date(year, month, day, 23, 59, 59, 999);
      if (!isNaN(d.getTime())) return d;
    }
  }

  // DD/MM/YYYY (fallback for safety)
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

  // Fallback to native Date parser for strings like "8th September 2026"
  const cleanStr = formatted.replace(/(\d+)(st|nd|rd|th)\b/gi, '$1');
  const d = new Date(cleanStr);
  if (!isNaN(d.getTime())) {
    d.setHours(23, 59, 59, 999);
    return d;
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

export interface GovtJobItem {
  id: string;
  title: string;
  slug?: string;
  created_at: string;
  startDate?: string | null;
  lastDate?: string | null;
  isExtended?: boolean;
  applyUrl?: string | null;
  officialUrl?: string | null;
  notificationUrl?: string | null;
  vacancies?: number | string | null;
  fee?: any;
  eligibility?: any;
  extracted_json?: any;
  organizationName?: string | null;
  organizations?: {
    name: string;
    short_name: string;
    state?: string;
  } | null;
  sources?: {
    name: string;
  } | null;
  // Enriched Filter Fields
  state?: string;
  minAge?: number | null;
  maxAge?: number | null;
  organization?: string | null;
  orgMatches?: string[];
  category?: string;
  jobType?: string[] | string;
  applicationStatus?: 'Applications Open' | 'Closing Soon' | 'Closed';
  applicationStartDate?: string | null;
}

export const GOVT_STATES = [
  'All India',
  'Uttar Pradesh',
  'Delhi',
  'Maharashtra',
  'Karnataka',
  'Rajasthan',
  'Bihar',
  'Madhya Pradesh',
  'Haryana',
  'Punjab',
  'Gujarat',
  'West Bengal',
  'Tamil Nadu',
  'Telangana',
  'Andhra Pradesh',
  'Kerala',
  'Odisha',
  'Jharkhand',
  'Chhattisgarh',
  'Uttarakhand',
  'Himachal Pradesh',
  'Jammu & Kashmir',
  'Assam',
  'Arunachal Pradesh',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Sikkim',
  'Tripura',
  'Goa',
  'Other States',
] as const;

export type GovtState = typeof GOVT_STATES[number];

export const GOVT_ORGANIZATIONS = [
  'UPSC',
  'SSC',
  'IBPS',
  'RRB',
  'RRC',
  'BPSC',
  'State PSC',
  'Police',
  'Teaching',
  'Banking',
  'Railway',
  'Defence',
  'Other',
  // Central Government
  'SBI', 'RBI', 'LIC', 'NIA', 'NTA', 'EPFO', 'ESIC', 'FCI',
  'CRPF', 'BSF', 'CISF', 'ITBP', 'SSB', 'Assam Rifles', 'Indian Coast Guard',
  'NDA', 'DGMI', 'DRDO', 'ISRO', 'DAE', 'BARC', 'NIC', 'CBSE', 'KVS', 'NVS',
  'NHAI', 'AAI', 'NABARD', 'SIDBI', 'SEBI', 'PFRDA', 'CCI', 'TRAI', 'CERC',
  // State PSCs
  'APPSC', 'APSC', 'CGPSC', 'GPSC', 'HPSC', 'HPPSC', 'JPSC', 'JKPSC', 'KPSC',
  'Kerala PSC', 'MPPSC', 'MPSC', 'Manipur PSC', 'Mizoram PSC', 'NPSC', 'OPSC',
  'PPSC', 'RPSC', 'SPSC', 'TNPSC', 'TSPSC', 'TPSC', 'UPPSC', 'UKPSC', 'WBPSC',
  // State Subordinate / SSC
  'BSSC', 'BTSC', 'UPSSSC', 'RSMSSB', 'MPESB', 'GSSSB', 'HSSC', 'JSSC', 'OSSC',
  'OSSSC', 'WBSSC', 'WBMSC', 'KEA', 'TNUSRB', 'TRB', 'TSLPRB', 'TREIRB',
  'CG Vyapam', 'Goa SSC', 'HPSSC', 'JKSSB', 'PSSSB', 'UKSSSC', 'TRBT',
  // Police & Teaching Specific
  'UPPRPB', 'CSBC', 'BPSSC', 'WBPRB', 'NCTE', 'CTET'
] as const;

export type GovtOrganization = typeof GOVT_ORGANIZATIONS[number];

export const GOVT_APPLICATION_STATUSES = [
  'Applications Open',
  'Closing Soon',
  'Closed',
] as const;

export type GovtApplicationStatus = typeof GOVT_APPLICATION_STATUSES[number];

export const GOVT_JOB_TYPES = [
  'Central Government',
  'State Government',
  'PSU',
  'Banking',
  'Railway',
  'Defence',
  'Teaching',
] as const;

export type GovtJobType = typeof GOVT_JOB_TYPES[number];

export const QUICK_AGE_OPTIONS = [
  { label: 'Up to 25 years', minAge: 18, maxAge: 25 },
  { label: 'Up to 27 years', minAge: 18, maxAge: 27 },
  { label: 'Up to 30 years', minAge: 18, maxAge: 30 },
  { label: 'Up to 35 years', minAge: 18, maxAge: 35 },
  { label: '36+ years', minAge: 36, maxAge: 65 },
] as const;

/**
 * Extracts minimum and maximum age requirements from job eligibility data and title.
 */
export function extractGovtJobAge(job: any): { minAge: number | null; maxAge: number | null } {
  if (typeof job?.minAge === 'number' && typeof job?.maxAge === 'number') {
    return { minAge: job.minAge, maxAge: job.maxAge };
  }

  let minFound: number | null = typeof job?.minAge === 'number' ? job.minAge : null;
  let maxFound: number | null = typeof job?.maxAge === 'number' ? job.maxAge : null;

  const items: string[] = [];
  if (job?.eligibility?.items && Array.isArray(job.eligibility.items)) {
    items.push(...job.eligibility.items);
  }
  if (typeof job?.eligibility?.details === 'string') {
    items.push(job.eligibility.details);
  }
  if (job?.extracted_json?.eligibility?.items && Array.isArray(job.extracted_json.eligibility.items)) {
    items.push(...job.extracted_json.eligibility.items);
  }
  if (typeof job?.title === 'string') {
    items.push(job.title);
  }

  for (const rawItem of items) {
    if (typeof rawItem !== 'string') continue;
    const text = rawItem.toLowerCase();

    // Pattern: '18-28 Years', '18 to 30 Years'
    const rangeMatch = text.match(/\b(\d{2})\s*(?:-|to)\s*(\d{2})\s*(?:years?|yrs?)?/i);
    if (rangeMatch) {
      const min = parseInt(rangeMatch[1], 10);
      const max = parseInt(rangeMatch[2], 10);
      if (min >= 14 && min <= 60 && max >= min && max <= 70) {
        if (minFound === null || min < minFound) minFound = min;
        if (maxFound === null || max > maxFound) maxFound = max;
      }
    }

    // Pattern: 'Minimum Age : 18 Years' or 'Min Age 21'
    const minMatch = text.match(/(?:minimum|min)\s*age\s*[:\-–]?\s*(\d{1,2})/i);
    if (minMatch) {
      const val = parseInt(minMatch[1], 10);
      if (val >= 14 && val <= 65) {
        if (minFound === null || val < minFound) minFound = val;
      }
    }

    // Pattern: 'Maximum Age : 40 Years' or 'Max Age : 30'
    const maxMatch = text.match(/(?:maximum|max)\s*age\s*[:\-–]?\s*(\d{1,2})/i);
    if (maxMatch) {
      const val = parseInt(maxMatch[1], 10);
      if (val >= 18 && val <= 70) {
        if (maxFound === null || val > maxFound) maxFound = val;
      }
    }

    // Pattern: 'Age Limit : 18-35'
    const limitMatch = text.match(/age\s*limit\s*[:\-–]?\s*(\d{1,2})\s*(?:-|to)\s*(\d{1,2})/i);
    if (limitMatch) {
      const min = parseInt(limitMatch[1], 10);
      const max = parseInt(limitMatch[2], 10);
      if (min >= 14 && min <= 60 && max >= min && max <= 70) {
        if (minFound === null || min < minFound) minFound = min;
        if (maxFound === null || max > maxFound) maxFound = max;
      }
    }

    // Pattern: 'Age Limit : 40 Years' or 'Age Limit Upto 35'
    const limitSingle = text.match(/age\s*limit\s*(?:upto|up\s*to)?\s*[:\-–]?\s*(\d{1,2})/i);
    if (limitSingle && !limitMatch && !minMatch && !maxMatch) {
      const val = parseInt(limitSingle[1], 10);
      if (val >= 18 && val <= 70) {
        if (maxFound === null || val > maxFound) maxFound = val;
        if (minFound === null) minFound = 18;
      }
    }
  }

  // Default minAge to 18 if maxAge exists but minAge not specified
  if (maxFound && !minFound) {
    minFound = 18;
  }

  return { minAge: minFound, maxAge: maxFound };
}

/**
 * Determines state or All India for a given job.
 */
export function extractGovtJobState(job: any): GovtState {
  if (job?.organizations?.state && (GOVT_STATES as readonly string[]).includes(job.organizations.state.trim())) {
    return job.organizations.state.trim() as GovtState;
  }

  const text = ((job?.title || '') + ' ' + (job?.organizationName || '') + ' ' + (job?.organizations?.name || '')).toLowerCase();

  if (/\b(arunachal pradesh|arunachal)\b/i.test(text)) return 'Arunachal Pradesh';
  if (/\b(manipur|manipur psc)\b/i.test(text)) return 'Manipur';
  if (/\b(mizoram|mizoram psc)\b/i.test(text)) return 'Mizoram';
  if (/\b(meghalaya)\b/i.test(text)) return 'Meghalaya';
  if (/\b(nagaland|npsc)\b/i.test(text)) return 'Nagaland';
  if (/\b(sikkim|spsc)\b/i.test(text)) return 'Sikkim';
  if (/\b(tripura|tpsc)\b/i.test(text)) return 'Tripura';
  if (/\b(goa)\b/i.test(text)) return 'Goa';
  if (/\b(uttar pradesh|uppsc|upsssc|up police|upessc|upcisb|dgmhup|anganwadi.*(?:gonda|shahjahanpur)|up special tet|lucknow|kanpur|varanasi|allahabad)\b/i.test(text)) return 'Uttar Pradesh';
  if (/\b(delhi|dsssb|delhi police|dhc|delhi high court|new delhi)\b/i.test(text)) return 'Delhi';
  if (/\b(bihar|bpsc|bpssc|bihar police|patna high court|patna)\b/i.test(text)) return 'Bihar';
  if (/\b(rajasthan|rpsc|rsmssb|ruhs|rajasthan police|jaipur)\b/i.test(text)) return 'Rajasthan';
  if (/\b(madhya pradesh|mppsc|mpesb|mphc|mp police|mp high court|bhopal|indore)\b/i.test(text)) return 'Madhya Pradesh';
  if (/\b(haryana|hpsc|hssc|haryana police)\b/i.test(text)) return 'Haryana';
  if (/\b(punjab|ppsc|psssb|punjab police)\b/i.test(text)) return 'Punjab';
  if (/\b(gujarat|gpsc|gsssb|ahmedabad|gandhinagar)\b/i.test(text)) return 'Gujarat';
  if (/\b(west bengal|wbpsc|wbprb|calcutta|kolkata)\b/i.test(text)) return 'West Bengal';
  if (/\b(tamil nadu|tnpsc|southern railway|rrc sr|chennai)\b/i.test(text)) return 'Tamil Nadu';
  if (/\b(telangana|tspsc|hyderabad)\b/i.test(text)) return 'Telangana';
  if (/\b(andhra pradesh|appsc|andhra|vijayawada)\b/i.test(text)) return 'Andhra Pradesh';
  if (/\b(kerala|kerala psc|thiruvananthapuram)\b/i.test(text)) return 'Kerala';
  if (/\b(odisha|opsc|osssc|orissa|bhubaneswar)\b/i.test(text)) return 'Odisha';
  if (/\b(jharkhand|jpsc|jssc|ranchi)\b/i.test(text)) return 'Jharkhand';
  if (/\b(chhattisgarh|cgpsc|cg vyapam|raipur)\b/i.test(text)) return 'Chhattisgarh';
  if (/\b(uttarakhand|ukpsc|uksssc|dehradun)\b/i.test(text)) return 'Uttarakhand';
  if (/\b(himachal|hppsc|hpssc|shimla)\b/i.test(text)) return 'Himachal Pradesh';
  if (/\b(jammu|kashmir|jkpsc|jkssb|srinagar)\b/i.test(text)) return 'Jammu & Kashmir';
  if (/\b(assam|apsc|guwahati)\b/i.test(text)) return 'Assam';
  if (/\b(karnataka|kpsc|bengaluru|bangalore)\b/i.test(text)) return 'Karnataka';
  if (/\b(maharashtra|mpsc|mumbai|pune|nagpur)\b/i.test(text)) return 'Maharashtra';

  // Central / All India
  if (/\b(upsc|ssc|ibps|rrb|railway|nta|navy|air force|airforce|army|coast guard|aiims|sbi|rbi|boi|iob|central bank|drdo|isro|mecl|nbems|csir|ugc|ctet|all india)\b/i.test(text)) {
    return 'All India';
  }

  return 'All India';
}

/**
 * Extracts organization filter categories matching the job.
 */
export function extractGovtJobOrgMatches(job: any): string[] {
  const text = ((job?.title || '') + ' ' + (job?.organizationName || '') + ' ' + (job?.organizations?.name || '')).toLowerCase();
  const orgs: string[] = [];

  if (/\bupsc\b/i.test(text) || text.includes('union public service')) orgs.push('UPSC');
  if (/\bssc\b/i.test(text) || text.includes('staff selection')) orgs.push('SSC');
  if (/\bibps\b/i.test(text)) orgs.push('IBPS');
  if (/\b(rrb|railway|railways|rrc)\b/i.test(text)) {
    orgs.push('RRB');
    orgs.push('Railway');
  }
  if (/\bbpsc\b/i.test(text)) {
    orgs.push('BPSC');
    orgs.push('State PSC');
  }
  if (/\b(uppsc|ukpsc|mppsc|rpsc|jpsc|wbpsc|opsc|tnpsc|tspsc|appsc|kpsc|hpsc|gpsc|state psc|upsssc|uksssc|jssc|hssc|rsmssb|osssc)\b/i.test(text)) {
    if (!orgs.includes('State PSC')) orgs.push('State PSC');
  }
  if (/\b(police|constable|subedar|si capf|asi|jailor)\b/i.test(text)) orgs.push('Police');
  if (/\b(teacher|teaching|professor|lecturer|tgt|pgt|prt|tet|tre|ugc net|csir net|ctet)\b/i.test(text)) orgs.push('Teaching');
  if (/\b(bank|banking|ibps|sbi|rbi|boi|iob|pnb|bob|nabard|canara|central bank|bank of baroda|bank of india|punjab national)\b/i.test(text)) {
    if (!orgs.includes('Banking')) orgs.push('Banking');
  }
  if (/\b(defence|air force|airforce|navy|army|coast guard|nda|cds|afcat|agniveer|crpf|bsf|cisf|itbp|ssb|capf|armed forces)\b/i.test(text)) {
    if (!orgs.includes('Defence')) orgs.push('Defence');
  }

  if (orgs.length === 0) {
    orgs.push('Other');
  }

  // Inject exact parsed organization if it exists in the main list
  const exactOrg = getGovtJobOrganization(job);
  if (exactOrg && (GOVT_ORGANIZATIONS as readonly string[]).includes(exactOrg as any)) {
    if (!orgs.includes(exactOrg)) {
      orgs.push(exactOrg);
    }
  }

  return Array.from(new Set(orgs));
}

/**
 * Extracts job type tags (Central Government, State Government, PSU, Banking, Railway, Defence, Teaching)
 */
export function extractGovtJobTypes(job: any): string[] {
  const text = ((job?.title || '') + ' ' + (job?.organizationName || '') + ' ' + (job?.organizations?.name || '')).toLowerCase();
  const types: string[] = [];

  if (/\b(teacher|teaching|professor|lecturer|tgt|pgt|prt|tet|tre|school teacher|ugc net|csir net|ctet)\b/i.test(text)) types.push('Teaching');
  if (/\b(bank|banking|ibps|sbi|rbi|boi|iob|pnb|bob|nabard|canara)\b/i.test(text)) types.push('Banking');
  if (/\b(railway|rrb|rrc)\b/i.test(text)) types.push('Railway');
  if (/\b(defence|air force|airforce|navy|army|coast guard|nda|cds|afcat|agniveer|crpf|bsf|cisf|itbp|ssb|capf)\b/i.test(text)) types.push('Defence');
  if (/\b(mecl|ongc|bhel|sail|ntpc|iocl|gail|bel|coal india|drdo|isro|psu)\b/i.test(text)) types.push('PSU');
  if (/\b(uppsc|upsssc|bpsc|ukpsc|uksssc|mppsc|mpesb|rpsc|hpsc|hssc|jpsc|jssc|wbpsc|opsc|tnpsc|tspsc|appsc|kpsc|police|anganwadi|high court|patna high court|delhi high court|dhc|mphc)\b/i.test(text)) {
    types.push('State Government');
  }
  if (/\b(upsc|ssc|nta|central|aiims|nbems)\b/i.test(text)) {
    types.push('Central Government');
  }

  if (types.length === 0) {
    types.push('Central Government');
  }

  return Array.from(new Set(types));
}

/**
 * Computes application status: 'Applications Open' | 'Closing Soon' | 'Closed'
 */
export function extractGovtJobStatus(job: any): 'Applications Open' | 'Closing Soon' | 'Closed' {
  if (isGovtJobExpired(job)) {
    return 'Closed';
  }

  const dates = extractGovtJobDates(job);
  if (dates.lastDate) {
    const parsed = parseGovtDate(dates.lastDate);
    if (parsed) {
      const now = Date.now();
      const diffTime = parsed.getTime() - now;
      const diffDays = diffTime / (1000 * 60 * 60 * 24);
      if (diffDays >= 0 && diffDays <= 7) {
        return 'Closing Soon';
      }
    }
  }

  return 'Applications Open';
}

/**
 * Checks if user's age overlaps with job's minAge and maxAge eligibility.
 */
export function matchesAgeEligibility(
  jobMinAge: number | null | undefined,
  jobMaxAge: number | null | undefined,
  userMinAge: number | null | undefined,
  userMaxAge: number | null | undefined
): boolean {
  if (!userMinAge && !userMaxAge) return true;

  const jMin = typeof jobMinAge === 'number' ? jobMinAge : 18;
  const jMax = typeof jobMaxAge === 'number' ? jobMaxAge : 60;

  const uMin = typeof userMinAge === 'number' ? userMinAge : 14;
  const uMax = typeof userMaxAge === 'number' ? userMaxAge : 100;

  return jMin <= uMax && jMax >= uMin;
}

/**
 * Fully enriches a government job posting with all 9 required fields:
 * state, minAge, maxAge, organization, category, jobType, applicationStatus, applicationStartDate, lastDate
 */
export function enrichGovtJob(job: any): GovtJobItem {
  const safeJob = sanitizeGovData(job);
  const dates = extractGovtJobDates(safeJob);
  const orgName = getGovtJobOrganization(safeJob);
  const age = extractGovtJobAge(safeJob);
  const state = extractGovtJobState(safeJob);
  const orgMatches = extractGovtJobOrgMatches(safeJob);
  const jobTypes = extractGovtJobTypes(safeJob);
  const status = extractGovtJobStatus(safeJob);

  let parsedExtractedJson = safeJob.extracted_json;
  if (typeof parsedExtractedJson === 'string') {
    try {
      parsedExtractedJson = JSON.parse(parsedExtractedJson);
    } catch {
      parsedExtractedJson = null;
    }
  }

  return {
    id: safeJob.id,
    title: safeJob.title,
    slug: safeJob.slug,
    created_at: safeJob.created_at,
    startDate: dates.startDate,
    lastDate: dates.lastDate,
    applicationStartDate: dates.startDate,
    isExtended: dates.isExtended,
    applyUrl: getGovtJobApplyUrl(safeJob),
    officialUrl: getGovtJobOfficialUrl(safeJob),
    notificationUrl: getGovtJobNotificationUrl(safeJob),
    vacancies: safeJob.vacancies || safeJob.total_vacancies || parsedExtractedJson?.total_vacancies || null,
    fee: safeJob.fee || parsedExtractedJson?.fee || null,
    eligibility: safeJob.eligibility || parsedExtractedJson?.eligibility || null,
    extracted_json: parsedExtractedJson || null,
    organizationName: orgName,
    organizations: (safeJob.organizations?.name?.toLowerCase() === 'gohyred') ? null : safeJob.organizations,
    sources: safeJob.sources,
    // 9 standard fields required by prompt:
    state: safeJob.state || state,
    minAge: typeof safeJob.minAge === 'number' ? safeJob.minAge : age.minAge,
    maxAge: typeof safeJob.maxAge === 'number' ? safeJob.maxAge : age.maxAge,
    organization: safeJob.organization || orgName,
    orgMatches: safeJob.orgMatches || orgMatches,
    category: safeJob.category || (safeJob.sources?.name?.toLowerCase().includes('admission') ? 'Admissions' : 'Latest Jobs'),
    jobType: safeJob.jobType || jobTypes,
    applicationStatus: safeJob.applicationStatus || status,
  };
}

export interface CleanTable {
  title?: string;
  headers: string[];
  rows: string[][];
  isWide: boolean;
}

/**
 * Known recruitment bodies and organizations to detect from job titles.
 * NEVER returns 'Gohyred'.
 */
const KNOWN_ORGS: { pattern: RegExp; name: string }[] = [
  { pattern: /\bUPSC\b/i, name: 'UPSC' },
  { pattern: /\bSSC\b/i, name: 'SSC' },
  { pattern: /\bIBPS\b/i, name: 'IBPS' },
  { pattern: /\b(Railway|RRB)\b/i, name: 'RRB' },
  { pattern: /\bRRC\b/i, name: 'RRC' },
  { pattern: /\bSBI\b/i, name: 'SBI' },
  { pattern: /\bRBI\b/i, name: 'RBI' },
  { pattern: /\bLIC\b/i, name: 'LIC' },
  { pattern: /\bNIA\b/i, name: 'NIA' },
  { pattern: /\bNTA\b/i, name: 'NTA' },
  { pattern: /\bEPFO\b/i, name: 'EPFO' },
  { pattern: /\bESIC\b/i, name: 'ESIC' },
  { pattern: /\bFCI\b/i, name: 'FCI' },
  { pattern: /\bCRPF\b/i, name: 'CRPF' },
  { pattern: /\bBSF\b/i, name: 'BSF' },
  { pattern: /\bCISF\b/i, name: 'CISF' },
  { pattern: /\bITBP\b/i, name: 'ITBP' },
  { pattern: /\bSSB\b/i, name: 'SSB' },
  { pattern: /\bAssam Rifles\b/i, name: 'Assam Rifles' },
  { pattern: /\bIndian Coast Guard|Coast Guard\b/i, name: 'Indian Coast Guard' },
  { pattern: /\bNDA\b/i, name: 'NDA' },
  { pattern: /\bDGMI\b/i, name: 'DGMI' },
  { pattern: /\bDRDO\b/i, name: 'DRDO' },
  { pattern: /\bISRO\b/i, name: 'ISRO' },
  { pattern: /\bDAE\b/i, name: 'DAE' },
  { pattern: /\bBARC\b/i, name: 'BARC' },
  { pattern: /\bNIC\b/i, name: 'NIC' },
  { pattern: /\bCBSE\b/i, name: 'CBSE' },
  { pattern: /\bKVS\b/i, name: 'KVS' },
  { pattern: /\bNVS\b/i, name: 'NVS' },
  { pattern: /\bNHAI\b/i, name: 'NHAI' },
  { pattern: /\bAAI\b/i, name: 'AAI' },
  { pattern: /\bNABARD\b/i, name: 'NABARD' },
  { pattern: /\bSIDBI\b/i, name: 'SIDBI' },
  { pattern: /\bSEBI\b/i, name: 'SEBI' },
  { pattern: /\bPFRDA\b/i, name: 'PFRDA' },
  { pattern: /\bCCI\b/i, name: 'CCI' },
  { pattern: /\bTRAI\b/i, name: 'TRAI' },
  { pattern: /\bCERC\b/i, name: 'CERC' },
  { pattern: /\bAPPSC\b/i, name: 'APPSC' },
  { pattern: /\bAPSC\b/i, name: 'APSC' },
  { pattern: /\bBPSC\b/i, name: 'BPSC' },
  { pattern: /\bCGPSC\b/i, name: 'CGPSC' },
  { pattern: /\bGPSC\b/i, name: 'GPSC' },
  { pattern: /\bHPSC\b/i, name: 'HPSC' },
  { pattern: /\bHPPSC\b/i, name: 'HPPSC' },
  { pattern: /\bJPSC\b/i, name: 'JPSC' },
  { pattern: /\bJKPSC\b/i, name: 'JKPSC' },
  { pattern: /\bKPSC\b/i, name: 'KPSC' },
  { pattern: /\bKerala PSC\b/i, name: 'Kerala PSC' },
  { pattern: /\bMPPSC\b/i, name: 'MPPSC' },
  { pattern: /\bMPSC\b/i, name: 'MPSC' },
  { pattern: /\bManipur PSC\b/i, name: 'Manipur PSC' },
  { pattern: /\bMizoram PSC\b/i, name: 'Mizoram PSC' },
  { pattern: /\bNPSC\b/i, name: 'NPSC' },
  { pattern: /\bOPSC\b/i, name: 'OPSC' },
  { pattern: /\bPPSC\b/i, name: 'PPSC' },
  { pattern: /\bRPSC\b/i, name: 'RPSC' },
  { pattern: /\bSPSC\b/i, name: 'SPSC' },
  { pattern: /\bTNPSC\b/i, name: 'TNPSC' },
  { pattern: /\bTSPSC\b/i, name: 'TSPSC' },
  { pattern: /\bTPSC\b/i, name: 'TPSC' },
  { pattern: /\bUPPSC\b/i, name: 'UPPSC' },
  { pattern: /\bUKPSC\b/i, name: 'UKPSC' },
  { pattern: /\bWBPSC\b/i, name: 'WBPSC' },
  { pattern: /\bBSSC\b/i, name: 'BSSC' },
  { pattern: /\bBTSC\b/i, name: 'BTSC' },
  { pattern: /\bUPSSSC\b/i, name: 'UPSSSC' },
  { pattern: /\bRSMSSB|RSSB\b/i, name: 'RSMSSB' },
  { pattern: /\bMPESB|Vyapam\b/i, name: 'MPESB' },
  { pattern: /\bGSSSB\b/i, name: 'GSSSB' },
  { pattern: /\bHSSC\b/i, name: 'HSSC' },
  { pattern: /\bJSSC\b/i, name: 'JSSC' },
  { pattern: /\bOSSC\b/i, name: 'OSSC' },
  { pattern: /\bOSSSC\b/i, name: 'OSSSC' },
  { pattern: /\bWBSSC\b/i, name: 'WBSSC' },
  { pattern: /\bWBMSC\b/i, name: 'WBMSC' },
  { pattern: /\bKEA\b/i, name: 'KEA' },
  { pattern: /\bTNUSRB\b/i, name: 'TNUSRB' },
  { pattern: /\bTRB\b/i, name: 'TRB' },
  { pattern: /\bTSLPRB\b/i, name: 'TSLPRB' },
  { pattern: /\bTREIRB\b/i, name: 'TREIRB' },
  { pattern: /\bCG Vyapam\b/i, name: 'CG Vyapam' },
  { pattern: /\bGoa SSC\b/i, name: 'Goa SSC' },
  { pattern: /\bHPSSC\b/i, name: 'HPSSC' },
  { pattern: /\bJKSSB\b/i, name: 'JKSSB' },
  { pattern: /\bPSSSB\b/i, name: 'PSSSB' },
  { pattern: /\bUKSSSC\b/i, name: 'UKSSSC' },
  { pattern: /\bTRBT\b/i, name: 'TRBT' },
  { pattern: /\bUPPRPB\b/i, name: 'UPPRPB' },
  { pattern: /\bCSBC\b/i, name: 'CSBC' },
  { pattern: /\bBPSSC\b/i, name: 'BPSSC' },
  { pattern: /\bWBPRB\b/i, name: 'WBPRB' },
  { pattern: /\bNCTE\b/i, name: 'NCTE' },
  { pattern: /\bCTET\b/i, name: 'CTET' },

  // Other known banks/organizations fallback
  { pattern: /\bBank of India|BOI\b/i, name: 'Bank of India' },
  { pattern: /\bBank of Baroda|BOB\b/i, name: 'Bank of Baroda' },
  { pattern: /\bPunjab National Bank|PNB\b/i, name: 'PNB' },
  { pattern: /\bCanara Bank\b/i, name: 'Canara Bank' },
  { pattern: /\bIndian Overseas Bank|IOB\b/i, name: 'Indian Overseas Bank' },
  { pattern: /\bCentral Bank of India|CBI\b/i, name: 'Central Bank of India' },
  { pattern: /\bUnion Bank\b/i, name: 'Union Bank of India' },
  { pattern: /\bIndian Air Force|Air Force|Airmen|Agniveervayu\b/i, name: 'Indian Air Force' },
  { pattern: /\bIndian Navy|Navy SSR|Navy MR\b/i, name: 'Indian Navy' },
  { pattern: /\bIndian Army|Army Agniveer|Army Rally\b/i, name: 'Indian Army' },
  { pattern: /\bDelhi High Court\b/i, name: 'Delhi High Court' },
  { pattern: /\bAllahabad High Court\b/i, name: 'Allahabad High Court' },
  { pattern: /\bPatna High Court\b/i, name: 'Patna High Court' },
  { pattern: /\bHigh Court\b/i, name: 'High Court' },
  { pattern: /\bSupreme Court\b/i, name: 'Supreme Court' },
  { pattern: /\bBEL\b/i, name: 'BEL' },
  { pattern: /\bBHEL\b/i, name: 'BHEL' },
  { pattern: /\bGAIL\b/i, name: 'GAIL' },
  { pattern: /\bONGC\b/i, name: 'ONGC' },
  { pattern: /\bNTPC\b/i, name: 'NTPC' },
  { pattern: /\bIOCL\b/i, name: 'IOCL' },
  { pattern: /\bSAIL\b/i, name: 'SAIL' },
  { pattern: /\bCoal India\b/i, name: 'Coal India' },
  { pattern: /\bAIIMS\b/i, name: 'AIIMS' },
  { pattern: /\bIIT\b/i, name: 'IIT' },
  { pattern: /\bNIT\b/i, name: 'NIT' },
  { pattern: /\bBihar Police\b/i, name: 'Bihar Police' },
  { pattern: /\bUP Police\b/i, name: 'UP Police' },
  { pattern: /\bDelhi Police\b/i, name: 'Delhi Police' },
  { pattern: /\bRajasthan Police\b/i, name: 'Rajasthan Police' },
  { pattern: /\bHaryana Police\b/i, name: 'Haryana Police' },
  { pattern: /\bNBEMS\b|\bNAT Board\b|\bNBE\b/i, name: 'NBEMS' },
  { pattern: /\bICAR\b/i, name: 'ICAR' },
  { pattern: /\bCSIR\b/i, name: 'CSIR' },
  { pattern: /\bBSNL\b/i, name: 'BSNL' },
  { pattern: /\bNHM\b/i, name: 'NHM' },
];

/**
 * Extracts organization/recruitment body name.
 * Strictly avoids returning 'Gohyred'.
 * If unavailable, returns null so the field can be cleanly hidden.
 */
export function getGovtJobOrganization(job: {
  title?: string | null;
  organizations?: {
    name?: string | null;
    short_name?: string | null;
  } | null;
}): string | null {
  if (job?.organizations?.name) {
    const raw = job.organizations.name.trim();
    if (raw.toLowerCase() !== 'gohyred') {
      return job.organizations.short_name?.trim() || raw;
    }
  }

  const title = job?.title || '';
  if (!title) return null;

  for (const item of KNOWN_ORGS) {
    if (item.pattern.test(title)) {
      return item.name;
    }
  }

  // Fallback: Check if title begins with an uppercase acronym (e.g. "NBEMS NAT Board...", "ECIL Technical...")
  const acronymMatch = title.trim().match(/^([A-Z]{3,8})\b/);
  if (acronymMatch) {
    const candidate = acronymMatch[1];
    const nonOrgWords = ['POST', 'EXAM', 'DATE', 'LAST', 'ADMIT', 'CARD', 'RESULT', 'FORM', 'NEW', 'APPLY', 'ONLINE', 'VACANCY'];
    if (!nonOrgWords.includes(candidate.toUpperCase())) {
      return candidate;
    }
  }

  return null;
}

/**
 * Cleans the job title by removing redundant trailing phrases like "| Date Extended"
 */
export function cleanJobTitle(rawTitle: string | null | undefined): string {
  if (!rawTitle) return '';
  return rawTitle
    .replace(/\s*[|\-–]\s*Date Extended.*$/i, '')
    .replace(/\s*\(Date Extended\)/i, '')
    .replace(/\s*[|\-–]\s*Last Date Extended.*$/i, '')
    .trim();
}

/**
 * Extracts the genuine application URL from a job record.
 */
export function getGovtJobApplyUrl(job: {
  apply_url?: string | null;
  applyUrl?: string | null;
  official_url?: string | null;
  extracted_json?: any;
}): string | null {
  const direct = job?.applyUrl || job?.apply_url;
  if (direct && typeof direct === 'string' && direct.startsWith('http')) {
    if (!direct.includes('sarkariresult.com') && !direct.includes('freejobalert.com') && !direct.includes('youtube.com') && !direct.includes('t.me')) {
      return direct.trim();
    }
  }

  let jsonObj = job?.extracted_json;
  if (typeof jsonObj === 'string') {
    try {
      jsonObj = JSON.parse(jsonObj);
    } catch { }
  }

  const links = jsonObj?.important_links;
  if (Array.isArray(links)) {
    const found = links.find((l: any) => {
      if (!l || !l.url || typeof l.url !== 'string') return false;
      const url = l.url.toLowerCase();
      const label = (l.label || '').toLowerCase();
      if (!url.startsWith('http')) return false;
      if (url.includes('youtube.com') || url.includes('t.me') || url.includes('telegram') || url.includes('whatsapp') || url.includes('sarkariresult.com') || url.includes('freejobalert.com')) {
        return false;
      }
      return (
        label.includes('apply online') ||
        label.includes('apply now') ||
        label.includes('registration') ||
        label.includes('online form') ||
        label.includes('candidate login')
      );
    });
    if (found?.url) return found.url.trim();
  }

  return null;
}

/**
 * Extracts the genuine official notification PDF/link from a job record.
 */
export function getGovtJobNotificationUrl(job: {
  notification_url?: string | null;
  notificationUrl?: string | null;
  extracted_json?: any;
}): string | null {
  const direct = job?.notificationUrl || job?.notification_url;
  if (direct && typeof direct === 'string' && direct.startsWith('http')) {
    if (!direct.includes('sarkariresult.com') && !direct.includes('freejobalert.com') && !direct.includes('youtube.com') && !direct.includes('t.me')) {
      return direct.trim();
    }
  }

  let jsonObj = job?.extracted_json;
  if (typeof jsonObj === 'string') {
    try {
      jsonObj = JSON.parse(jsonObj);
    } catch { }
  }

  const links = jsonObj?.important_links;
  if (Array.isArray(links)) {
    const found = links.find((l: any) => {
      if (!l || !l.url || typeof l.url !== 'string') return false;
      const url = l.url.toLowerCase();
      const label = (l.label || '').toLowerCase();
      if (!url.startsWith('http')) return false;
      if (url.includes('youtube.com') || url.includes('t.me') || url.includes('telegram') || url.includes('whatsapp') || url.includes('sarkariresult.com') || url.includes('freejobalert.com')) {
        return false;
      }
      return (
        label.includes('download notification') ||
        label.includes('official notification') ||
        label.includes('detailed notification') ||
        label.includes('notification') ||
        url.endsWith('.pdf')
      );
    });
    if (found?.url) return found.url.trim();
  }

  return null;
}

/**
 * Extracts the genuine official website URL from a job record.
 */
export function getGovtJobOfficialUrl(job: {
  official_url?: string | null;
  officialUrl?: string | null;
  extracted_json?: any;
}): string | null {
  const direct = job?.officialUrl || job?.official_url;
  if (direct && typeof direct === 'string' && direct.startsWith('http')) {
    if (!direct.includes('sarkariresult.com') && !direct.includes('freejobalert.com') && !direct.includes('t.me') && !direct.includes('youtube.com')) {
      return direct.trim();
    }
  }

  let jsonObj = job?.extracted_json;
  if (typeof jsonObj === 'string') {
    try {
      jsonObj = JSON.parse(jsonObj);
    } catch { }
  }

  const links = jsonObj?.important_links;
  if (Array.isArray(links)) {
    const found = links.find((l: any) => {
      if (!l || !l.url || typeof l.url !== 'string') return false;
      const url = l.url.toLowerCase();
      const label = (l.label || '').toLowerCase();
      if (!url.startsWith('http')) return false;
      if (
        url.includes('youtube.com') ||
        url.includes('t.me') ||
        url.includes('telegram') ||
        url.includes('whatsapp') ||
        url.includes('sarkariresult.com') ||
        url.includes('freejobalert.com')
      ) {
        return false;
      }
      return (
        label.includes('official website') ||
        label.includes('official portal') ||
        label.includes('official link') ||
        label.includes('home page') ||
        label.includes('portal') ||
        label.includes('website')
      );
    });
    if (found?.url) return found.url.trim();
  }

  // Fallback 1: Check extracted_json for direct admit_card_url or result_url
  if (jsonObj?.admit_card_url && typeof jsonObj.admit_card_url === 'string' && jsonObj.admit_card_url.startsWith('http')) {
    return jsonObj.admit_card_url.trim();
  }
  if (jsonObj?.result_url && typeof jsonObj.result_url === 'string' && jsonObj.result_url.startsWith('http')) {
    return jsonObj.result_url.trim();
  }

  // Fallback 2: Check known organizations to provide verified official portals
  const title = ((job as any)?.title || '').toLowerCase();
  const org = ((job as any)?.organizationName || (job as any)?.organizations?.name || '').toLowerCase();
  const combined = `${title} ${org}`;

  if (combined.includes('dsssb')) return 'https://dsssb.delhi.gov.in/';
  if (combined.includes('indian overseas bank') || combined.includes('iob')) return 'https://www.iob.bank.in/';
  if (combined.includes('sbi') || combined.includes('state bank')) return 'https://sbi.co.in/';
  if (combined.includes('ibps')) return 'https://ibps.in/';
  if (combined.includes('upsc')) return 'https://upsc.gov.in/';
  if (combined.includes('ssc')) return 'https://ssc.gov.in/';
  if (combined.includes('railway') || combined.includes('rrb') || combined.includes('rrc')) return 'https://indianrailways.gov.in/';
  if (combined.includes('nta')) return 'https://nta.ac.in/';
  if (combined.includes('nbems') || combined.includes('nat board') || combined.includes('nbe')) return 'https://natboard.edu.in/';
  if (combined.includes('bpsc')) return 'https://bpsc.bih.nic.in/';
  if (combined.includes('uppsc')) return 'https://uppsc.up.nic.in/';
  if (combined.includes('upsssc')) return 'https://upsssc.gov.in/';
  if (combined.includes('air force') || combined.includes('iaf')) return 'https://iafrecruitment.edcil.co.in/';
  if (combined.includes('navy')) return 'https://www.joinindiannavy.gov.in/';
  if (combined.includes('army')) return 'https://joinindianarmy.nic.in/';
  if (combined.includes('mppsc')) return 'https://mppsc.mp.gov.in/';
  if (combined.includes('upcisb')) return 'https://upcisb.upsdc.gov.in/';
  if (combined.includes('ruhs')) return 'https://ruhsraj.org/';

  return null;
}

/**
 * Sanitizes government job data to strip competitor brand names.
 */
export function sanitizeGovData(obj: any, keyName?: string): any {
  if (typeof obj === 'string') {
    if (keyName && keyName.toLowerCase().includes('url')) {
      return obj;
    }
    if (obj.startsWith('http://') || obj.startsWith('https://')) {
      return obj;
    }

    let s = obj;
    s = s.replace(/For the latest updates on.*?\(Since 2012\)\.?/gi, '');
    s = s.replace(/Sarkari Result®?\s*:\s*/gi, '');
    s = s.replace(/SarkariResult®?\s*:\s*/gi, '');
    s = s.replace(/Sarkari\s*Result®?\s*:?\s*/gi, '');
    s = s.replace(/SarkariResult®?\s*:?\s*/gi, '');
    s = s.replace(/SarkariResult\.com/gi, '');
    s = s.replace(/FreeJobAlert/gi, '');
    s = s.replace(/FreeJobAlert\.com/gi, '');

    return s.trim();
  }
  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeGovData(item, keyName));
  }
  if (obj !== null && typeof obj === 'object') {
    const newObj: any = {};
    for (const key in obj) {
      newObj[key] = sanitizeGovData(obj[key], key);
    }
    return newObj;
  }
  return obj;
}

/**
 * Filters out spam/ad/social links from government links.
 */
export function isGenuineGovLink(link: any): boolean {
  if (!link || !link.url || !link.label) return false;
  const label = link.label.toLowerCase();
  const url = link.url.toLowerCase();

  if (
    url.includes('youtube.com') ||
    url.includes('t.me') ||
    url.includes('telegram') ||
    url.includes('whatsapp') ||
    url.includes('itunes.apple.com') ||
    url.includes('play.google.com') ||
    url.includes('sarkariresultportal.com') ||
    url.includes('sarkariresult.tools') ||
    url.includes('tools.sarkariresult.com') ||
    url.includes('sarkariresult.com/page/') ||
    url.includes('sarkariresult.com') ||
    url.includes('freejobalert.com')
  ) {
    return false;
  }

  if (
    label.includes('pdf tool') ||
    label.includes('remove background') ||
    label.includes('resizer') ||
    label.includes('photo') ||
    label.includes('video') ||
    label.includes('android app') ||
    label.includes('apple') ||
    label.includes('ios app') ||
    label.includes('how to fill') ||
    label.includes('join sarkari') ||
    label.includes('telegram') ||
    label.includes('whatsapp') ||
    label.includes('mobile app') ||
    label.includes('tool portal')
  ) {
    return false;
  }

  return true;
}

function isJunkTable(rows: string[][]): boolean {
  if (!rows || rows.length === 0) return true;
  const flatText = rows.map(r => Array.isArray(r) ? r.join(' ') : String(r)).join(' ').toLowerCase();

  if (
    flatText.includes('name of post') ||
    flatText.includes('post date / update') ||
    flatText.includes('post date') ||
    flatText.includes('short information') ||
    flatText.includes('apply online') ||
    flatText.includes('official website') ||
    flatText.includes('download notification') ||
    flatText.includes('click here') ||
    flatText.includes('useful important links') ||
    flatText.includes('how to fill') ||
    flatText.includes('telegram') ||
    flatText.includes('whatsapp') ||
    flatText.includes('download mobile app') ||
    flatText.includes('android app') ||
    flatText.includes('remove background') ||
    flatText.includes('pdf tool') ||
    flatText.includes('resizer') ||
    flatText.includes('photo resizer') ||
    flatText.includes('tool portal')
  ) {
    return true;
  }

  if (rows.length <= 2) {
    if (
      flatText.includes('registration') ||
      flatText.includes('login') ||
      flatText.includes('website') ||
      flatText.includes('portal')
    ) {
      return true;
    }
  }

  return false;
}

function sanitizeAndSplitTableRows(rawRows: string[][], defaultTitle?: string): CleanTable[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];

  const validRows = rawRows.filter(row => {
    if (!Array.isArray(row) || row.length === 0) return false;
    if (row.length > 25) return false;
    const joined = row.join(' ');
    if (joined.length > 300 && (joined.includes('Subject') && joined.includes('UR') && joined.includes('Total'))) return false;
    if (row.length === 1 && joined.length > 100 && joined.includes('\n\n')) return false;
    return true;
  });

  if (validRows.length === 0) return [];
  if (isJunkTable(validRows)) return [];

  const tables: CleanTable[] = [];
  let currentTitle = defaultTitle;
  let currentGroup: string[][] = [];
  let currentCols = 0;

  for (let i = 0; i < validRows.length; i++) {
    const row = validRows[i];

    if (row.length === 1 && row[0].length > 5 && !row[0].includes('http')) {
      if (currentGroup.length > 0) {
        if (!isJunkTable(currentGroup) && currentGroup.length > 1) {
          tables.push({
            title: currentTitle,
            headers: currentGroup[0],
            rows: currentGroup.slice(1),
            isWide: currentGroup[0].length > 4
          });
        }
        currentGroup = [];
      }
      currentTitle = row[0];
      currentCols = 0;
      continue;
    }

    const rowText = row.map(c => c.toLowerCase().trim());
    const isHeaderRow = rowText.some(c =>
      c === 'post name' || c === 'subject' || c === 'category' ||
      c === 'ur' || c === 'class' || c === 'trade name' || c === 'total' || c === 'total post'
    );

    if (currentGroup.length === 0) {
      currentGroup.push(row);
      currentCols = row.length;
    } else {
      if (row.length !== currentCols || (isHeaderRow && currentGroup.length >= 2)) {
        if (!isJunkTable(currentGroup) && currentGroup.length > 1) {
          tables.push({
            title: currentTitle,
            headers: currentGroup[0],
            rows: currentGroup.slice(1),
            isWide: currentGroup[0].length > 4
          });
        }
        currentGroup = [row];
        currentCols = row.length;
        if (isHeaderRow && rowText.includes('subject')) {
          currentTitle = 'Subject Wise Vacancy Details';
        } else if (!currentTitle || currentTitle === defaultTitle) {
          currentTitle = defaultTitle;
        }
      } else {
        currentGroup.push(row);
      }
    }
  }

  if (currentGroup.length > 0 && !isJunkTable(currentGroup) && currentGroup.length > 1) {
    tables.push({
      title: currentTitle,
      headers: currentGroup[0],
      rows: currentGroup.slice(1),
      isWide: currentGroup[0].length > 4
    });
  }

  return tables;
}

/**
 * Processes vacancy, category, and extra tables from a job record for display.
 */
export function processJobTables(job: any): CleanTable[] {
  let ej = job.extracted_json || {};
  if (typeof ej === 'string') {
    try {
      ej = JSON.parse(ej);
    } catch { }
  }
  const allTables: CleanTable[] = [];

  if (ej.vacancy_table?.length) {
    allTables.push(...sanitizeAndSplitTableRows(ej.vacancy_table, 'Vacancy Details'));
  }
  if (ej.category_table?.length) {
    allTables.push(...sanitizeAndSplitTableRows(ej.category_table, 'Category Wise Vacancy Details'));
  }
  if (Array.isArray(ej.extra_tables)) {
    ej.extra_tables.forEach((et: any) => {
      allTables.push(...sanitizeAndSplitTableRows(et.data, et.title));
    });
  }

  const uniqueTables: CleanTable[] = [];
  for (const t of allTables) {
    if (!t.headers || t.headers.length === 0 || !t.rows || t.rows.length === 0) continue;
    const headerKey = t.headers.join('|').toLowerCase();
    const firstRowKey = t.rows[0]?.join('|').toLowerCase() || '';
    const isDup = uniqueTables.some(u =>
      u.headers.join('|').toLowerCase() === headerKey &&
      (u.rows[0]?.join('|').toLowerCase() === firstRowKey)
    );
    if (!isDup) {
      uniqueTables.push(t);
    }
  }

  return uniqueTables;
}

// Force HMR rebuild

export type GovtJobCategoryId =
  | 'all'
  | 'upsc'
  | 'ssc'
  | 'rrb'
  | 'bank'
  | 'state'
  | 'defence'
  | 'teaching'
  | 'admissions';

export function matchesGovtJobCategory(job: any, category: string): boolean {
  if (!category || category === 'all') return true;
  const cat = category.toLowerCase().trim();
  const title = (job.title || '').toLowerCase();
  const org = (
    job.organizationName ||
    job.organization ||
    job.organizations?.name ||
    job.organizations?.short_name ||
    ''
  ).toLowerCase();
  const jobCat = (job.category || job.extracted_json?.category || '').toLowerCase();
  const sourceName = (job.sources?.name || '').toLowerCase();
  const text = `${title} ${org} ${jobCat} ${sourceName}`;

  if (cat === 'upsc') {
    return /\bupsc\b/i.test(text) || text.includes('union public service');
  }
  if (cat === 'ssc') {
    return /\bssc\b/i.test(text) || text.includes('staff selection');
  }
  if (cat === 'rrb') {
    return /\b(rrb|railway|railways|rrc)\b/i.test(text) || text.includes('railway recruitment');
  }
  if (cat === 'bank') {
    return /\b(bank|banking|ibps|sbi|rbi|nabard|pnb|bob|canara|union bank)\b/i.test(text);
  }
  if (cat === 'state') {
    return /\b(psc|bpsc|uppsc|mppsc|mpsc|rpsc|tnpsc|kpsc|opsc|wbpsc|hpsc|gpsc|appsc|tspsc|jkpsc|ukpsc|spsc|state psc|public service commission)\b/i.test(text);
  }
  if (cat === 'defence') {
    return /\b(army|navy|air force|defence|defense|nda|cds|afcat|coast guard|agniveer|bsf|crpf|cisf|itbp|ssb|drdo)\b/i.test(text);
  }
  if (cat === 'teaching') {
    return /\b(teacher|teaching|tet|ctet|prt|tgt|pgt|professor|lecturer|kvs|nvs|dsssb|school education|faculty)\b/i.test(text);
  }
  if (cat === 'admissions') {
    if (sourceName.includes('admission') || jobCat.includes('admission')) return true;
    return /\b(admission|admissions|entrance exam|counselling|jee main|neet ug|cuet|gate \d{4}|aibe|scholarship)\b/i.test(text);
  }
  return true;
}

export function computeGovtJobCategoryCounts(jobs: any[] = [], admissions: any[] = []): Record<string, number> {
  const allPool = [...jobs, ...admissions];
  return {
    all: jobs.length || allPool.length,
    upsc: allPool.filter(j => matchesGovtJobCategory(j, 'upsc')).length,
    ssc: allPool.filter(j => matchesGovtJobCategory(j, 'ssc')).length,
    rrb: allPool.filter(j => matchesGovtJobCategory(j, 'rrb')).length,
    bank: allPool.filter(j => matchesGovtJobCategory(j, 'bank')).length,
    state: allPool.filter(j => matchesGovtJobCategory(j, 'state')).length,
    defence: allPool.filter(j => matchesGovtJobCategory(j, 'defence')).length,
    teaching: allPool.filter(j => matchesGovtJobCategory(j, 'teaching')).length,
    admissions: admissions.length > 0 ? admissions.length : allPool.filter(j => matchesGovtJobCategory(j, 'admissions')).length,
  };
}

