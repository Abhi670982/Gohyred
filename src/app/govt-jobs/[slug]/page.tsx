import { Metadata } from 'next';
import Script from 'next/script';
import { notFound, redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { govPublicClient } from '@/lib/supabase-gov/public';
import { format } from 'date-fns';
import { getRedisClient } from '@/lib/redis';
import { getOrSetCache } from '@/lib/server-cache';
import { 
  extractGovtJobDates, 
  cleanJobTitle, 
  getGovtJobOrganization, 
  getGovtJobApplyUrl, 
  getGovtJobNotificationUrl, 
  getGovtJobOfficialUrl 
} from '@/lib/govt-jobs-utils';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';
import { GovtJobDetailView, CleanTable } from '@/components/govt-jobs/govt-job-detail-view';

export const revalidate = 3600;

function sanitizeGovData(obj: any, keyName?: string): any {
  if (typeof obj === 'string') {
    // Don't sanitize URLs
    if (keyName && keyName.toLowerCase().includes('url')) {
      return obj;
    }
    if (obj.startsWith('http://') || obj.startsWith('https://')) {
      return obj;
    }
    
    let s = obj;
    // Remove specific paragraph
    s = s.replace(/For the latest updates on.*?\(Since 2012\)\.?/gi, '');
    // Remove "Sarkari Result : " prefixes
    s = s.replace(/Sarkari Result®?\s*:\s*/gi, '');
    s = s.replace(/SarkariResult®?\s*:\s*/gi, '');
    // Cleanly remove references to Sarkari Result / SarkariResult
    s = s.replace(/Sarkari\s*Result®?\s*:?\s*/gi, '');
    s = s.replace(/SarkariResult®?\s*:?\s*/gi, '');
    s = s.replace(/SarkariResult\.com/gi, '');
    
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

function isJunkTable(rows: string[][]): boolean {
  if (!rows || rows.length === 0) return true;
  const flatText = rows.map(r => Array.isArray(r) ? r.join(' ') : String(r)).join(' ').toLowerCase();

  // Page header / short info junk
  if (
    flatText.includes('name of post') ||
    flatText.includes('post date / update') ||
    flatText.includes('post date') ||
    flatText.includes('short information')
  ) {
    return true;
  }

  // Links, tools, and social junk tables
  if (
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

  // 1-2 row tables with action/link text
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

function isGenuineGovLink(link: any): boolean {
  if (!link || !link.url || !link.label) return false;
  const label = link.label.toLowerCase();
  const url = link.url.toLowerCase();

  // Junk URLs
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
    url.includes('sarkariresult.com')
  ) {
    return false;
  }

  // Junk Labels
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

function sanitizeAndSplitTableRows(rawRows: string[][], defaultTitle?: string): CleanTable[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];

  const validRows = rawRows.filter(row => {
    if (!Array.isArray(row) || row.length === 0) return false;
    // Reject scraped nested table blobs or giant rows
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

    // Detect section title row (single cell with descriptive text)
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
      // Split when column count changes or when a clear new header row is encountered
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

function processJobTables(job: any): CleanTable[] {
  const ej = job.extracted_json || {};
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

  // Deduplicate tables (e.g. if category table appears both in extra_tables and vacancy_table)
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

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string }>;
};



async function getGovtJobBySlug(slug: string) {
  const cacheKey = `govt_job:full:v10:${slug}`;
  return getOrSetCache<any>(cacheKey, 86400, async () => {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
    const query = govPublicClient.from('job_postings').select('*');
    const { data, error } = isUuid 
      ? await query.eq('id', slug).maybeSingle()
      : await query.eq('slug', slug).maybeSingle();

    if (error || !data) return null;
    return data;
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const job = await getGovtJobBySlug(slug);

  if (!job || !job.title) return { title: 'Government Job | Gohyred' };

  const cleanTitle = cleanJobTitle(job.title) || job.title;
  const orgName = getGovtJobOrganization(job) || '';
  
  const dates = extractGovtJobDates(job);
  const displayEnd = dates.lastDate || (job.application_end ? format(new Date(job.application_end), 'MMM d, yyyy') : null);

  const titleParts = [cleanTitle];
  if (orgName) titleParts.push(orgName);
  if (displayEnd) titleParts.push(`Last Date: ${displayEnd}`);
  const metaTitle = `${titleParts.join(' - ')} | Gohyred`;

  const metaDescription = `Find official government job notification, eligibility, last date to apply, and direct links for ${cleanTitle}${orgName ? ` by ${orgName}` : ''}.${displayEnd ? ` Apply online before ${displayEnd}.` : ''} Verified notifications and direct apply links on Gohyred.`.replace(/\s+/g, ' ').trim();

  return {
    title: metaTitle,
    description: metaDescription,
    keywords: `government jobs, sarkari naukri, ${cleanTitle}, ${orgName}, admit card, result, syllabus, notification`,
    alternates: {
      canonical: `https://www.gohyred.com/govt-jobs/${slug}`,
    },
    robots: {
      index: true,
      follow: true,
    },
    openGraph: {
      title: metaTitle,
      description: metaDescription,
      url: `https://www.gohyred.com/govt-jobs/${slug}`,
      type: 'article',
      images: [
        {
          url: 'https://www.gohyred.com/og-image.jpg',
          width: 1200,
          height: 630,
          alt: metaTitle,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: metaTitle,
      description: metaDescription,
      images: ['https://www.gohyred.com/og-image.jpg'],
    },
  };
}

function parseSafeIsoDate(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const lower = dateStr.toLowerCase();
  if (lower.includes('not specified') || lower.includes('soon') || lower.includes('as per schedule') || lower.includes('available') || lower.includes('later') || lower.includes('notify')) {
    return null;
  }
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toISOString();
    }
  } catch (e) {
    // Ignore invalid dates
  }
  return null;
}

export default async function GovtJobDetailPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const resolvedSearchParams = await searchParams;
  const cookieStore = await cookies();
  const cookieLang = cookieStore.get('govt_jobs_lang')?.value;
  const urlLang = resolvedSearchParams?.lang;
  const initialLang: GovtJobsLang = (urlLang === 'hi' || cookieLang === 'hi') ? 'hi' : 'en';
  
  const job = await getGovtJobBySlug(slug);

  if (!job) {
    const slugLower = slug.toLowerCase();
    const categories = ['upsc', 'ssc', 'rrb', 'bank', 'defence', 'teaching', 'police', 'railway', 'bpsc', 'uppsc', 'ukpsc', 'mppsc', 'jpsc', 'hpsc', 'rpsc', 'ossc', 'opsc', 'tspsc', 'appsc', 'tnpsc', 'kpsc'];
    if (categories.includes(slugLower)) {
      redirect(`/govt-jobs/category/${slugLower}`);
    }
    
    const states = ['up', 'mp', 'bihar', 'delhi', 'rajasthan', 'haryana', 'uttarakhand', 'jharkhand', 'punjab', 'gujarat', 'maharashtra'];
    if (states.includes(slugLower)) {
      redirect(`/govt-jobs/state/${slugLower}`);
    }

    notFound();
  }

  // Sanitize all data to remove competitor brand names before rendering
  const safeJob = sanitizeGovData(job);
  if (typeof safeJob.extracted_json === 'string') {
    try {
      safeJob.extracted_json = JSON.parse(safeJob.extracted_json);
    } catch {
      safeJob.extracted_json = null;
    }
  }

  // Lift properties from extracted_json if missing in top-level columns
  if (!safeJob.fee && safeJob.extracted_json?.fee) {
    safeJob.fee = safeJob.extracted_json.fee;
  }
  if (!safeJob.eligibility && safeJob.extracted_json?.eligibility) {
    safeJob.eligibility = safeJob.extracted_json.eligibility;
  }
  if (!safeJob.vacancies && !safeJob.total_vacancies && safeJob.extracted_json?.total_vacancies) {
    safeJob.vacancies = safeJob.extracted_json.total_vacancies;
  }

  const cleanTitle = cleanJobTitle(safeJob.title) || safeJob.title;
  const orgName = getGovtJobOrganization(safeJob);
  const applyUrl = getGovtJobApplyUrl(safeJob);
  const notificationUrl = getGovtJobNotificationUrl(safeJob);
  const officialUrl = getGovtJobOfficialUrl(safeJob);
  let cleanTables = processJobTables(safeJob);
  cleanTables = cleanTables.filter(t => {
    const title = (t.title || '').toLowerCase();
    if (title.includes('syllabus')) return false;
    if (title.includes('pattern')) return false;
    if (title.includes('instruction')) return false;
    if (title.includes('how to')) return false;
    return true;
  });

  const dates = extractGovtJobDates(safeJob);
  const displayStart = dates.startDate || (safeJob.application_start ? format(new Date(safeJob.application_start), 'MMM d, yyyy') : null);
  const displayEnd = dates.lastDate || (safeJob.application_end ? format(new Date(safeJob.application_end), 'MMM d, yyyy') : null);

  const rawLinks = safeJob.extracted_json && Array.isArray((safeJob.extracted_json as any).important_links)
    ? (safeJob.extracted_json as any).important_links
    : [];
  // Filter to only genuine government links (not social media etc.)
  const verifiedLinks: Array<{ label: string; url: string }> = rawLinks
    .filter(isGenuineGovLink)
    .filter((link: any) => {
      const url = (link.url || '').toLowerCase();
      const label = (link.label || '').toLowerCase();
      // Skip freejobalert self-links
      if (url.includes('freejobalert.com')) return false;
      // Skip URLs that are already shown as primary action buttons to avoid duplicates
      if (applyUrl && url === applyUrl.toLowerCase()) return false;
      if (notificationUrl && url === notificationUrl.toLowerCase()) return false;
      if (officialUrl && url === officialUrl.toLowerCase()) return false;
      
      // As requested, KEEP ONLY Apply Online and Notification links. 
      // Discard syllabus, pattern, instructions, etc.
      const isApply = label.includes('apply') || label.includes('registration') || label.includes('login');
      const isNotification = label.includes('notification') || url.endsWith('.pdf');
      const isAdmit = label.includes('admit') || label.includes('hall ticket');
      const isResult = label.includes('result') || label.includes('score card') || label.includes('answer key');
      
      if (!isApply && !isNotification && !isAdmit && !isResult) {
        return false;
      }
      return true;
    });

  const parsedStartDate = parseSafeIsoDate(dates.startDate) || (safeJob.application_start ? new Date(safeJob.application_start).toISOString() : null) || (safeJob.created_at ? new Date(safeJob.created_at).toISOString() : new Date().toISOString());
  const parsedValidThrough = parseSafeIsoDate(dates.lastDate) || (safeJob.application_end ? new Date(safeJob.application_end).toISOString() : null);
  const isExpired = parsedValidThrough ? new Date(parsedValidThrough).getTime() < Date.now() : false;

  // Build Schema.org JobPosting structured data
  const jsonLd: Record<string, any> = {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: cleanTitle,
    description: (safeJob.extracted_json as any)?.short_info || `Government job opportunity for ${cleanTitle} by ${orgName || 'Government Sector'}. Apply online before ${displayEnd || 'the last date'}.`,
    datePosted: parsedStartDate,
    hiringOrganization: {
      '@type': 'Organization',
      name: orgName || 'Government Sector',
    },
    jobLocation: {
      '@type': 'Place',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'India',
        addressCountry: 'IN',
      },
    },
    employmentType: 'FULL_TIME',
    url: `https://www.gohyred.com/govt-jobs/${slug}`,
    directApply: applyUrl ? (applyUrl.includes('gohyred.com') ? true : false) : false
  };

  if (safeJob.state) {
    jsonLd.jobLocation.address.addressRegion = safeJob.state;
  } else if (safeJob.extracted_json?.state) {
    jsonLd.jobLocation.address.addressRegion = safeJob.extracted_json.state;
  }

  if (parsedValidThrough) {
    jsonLd.validThrough = parsedValidThrough;
  }

  // Safely serialize JSON-LD to prevent script injection
  const safeJsonLdString = JSON.stringify(jsonLd).replace(/</g, '\\u003c');

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString }}
      />
      <GovtJobDetailView
        job={safeJob}
        cleanTitle={cleanTitle}
        orgName={orgName}
        applyUrl={applyUrl}
        notificationUrl={notificationUrl}
        officialUrl={officialUrl}
        cleanTables={cleanTables}
        displayStart={displayStart}
        displayEnd={displayEnd}
        isExtended={dates.isExtended}
        verifiedLinks={verifiedLinks}
        initialLang={initialLang}
        isExpired={isExpired}
      />
    </>
  );
}
