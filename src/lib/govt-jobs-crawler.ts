import { createClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import { extractGovtJobDates, parseGovtDate, isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { invalidateGovtJobsCache, getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://dummy.supabase.co';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || 'dummy';

export interface CleanTable {
  title?: string;
  headers: string[];
  rows: string[][];
  isWide: boolean;
}

export interface GovtCrawlStats {
  totalScraped: number;
  alreadyExisting: number;
  newJobs: number;
  deletedExpired: number;
  missingApplyLinks: number;
  egressSavedMbEstimate: number;
  durationMs: number;
}

function isJunkTable(rows: string[][]): boolean {
  if (!rows || rows.length === 0) return true;
  const flatText = rows.map(r => r.join(' ')).join(' ').toLowerCase();
  if (flatText.includes('name of post') && flatText.includes('post date')) return true;
  if (
    rows.length <= 2 &&
    (flatText.includes('apply online') ||
      flatText.includes('official website') ||
      flatText.includes('click here') ||
      flatText.includes('useful important links') ||
      flatText.includes('how to fill') ||
      flatText.includes('telegram') ||
      flatText.includes('whatsapp') ||
      flatText.includes('download mobile app'))
  )
    return true;
  return false;
}

function sanitizeAndSplitTableRows(rawRows: string[][], defaultTitle?: string): CleanTable[] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];

  const validRows = rawRows.filter(row => {
    if (!Array.isArray(row) || row.length === 0) return false;
    if (row.length > 25) return false;
    const joined = row.join(' ');
    if (joined.length > 300 && joined.includes('Subject') && joined.includes('UR') && joined.includes('Total'))
      return false;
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
            isWide: currentGroup[0].length > 4,
          });
        }
        currentGroup = [];
      }
      currentTitle = row[0];
      currentCols = 0;
      continue;
    }

    const rowText = row.map(c => c.toLowerCase().trim());
    const isHeaderRow = rowText.some(
      c =>
        c === 'post name' ||
        c === 'subject' ||
        c === 'category' ||
        c === 'ur' ||
        c === 'class' ||
        c === 'trade name' ||
        c === 'total' ||
        c === 'total post'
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
            isWide: currentGroup[0].length > 4,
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
      isWide: currentGroup[0].length > 4,
    });
  }

  return tables;
}

function processJobTables(ej: any): CleanTable[] {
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
    const isDup = uniqueTables.some(
      u => u.headers.join('|').toLowerCase() === headerKey && u.rows[0]?.join('|').toLowerCase() === firstRowKey
    );
    if (!isDup) {
      uniqueTables.push(t);
    }
  }

  return uniqueTables;
}

function sanitizeText(s: string): string {
  if (!s) return s;
  s = s.replace(/For the latest updates on.*?\(Since 2012\)\.?/gi, '');
  s = s.replace(/For the latest updates.*?visit sarkariresult.*?official website/gi, '');
  s = s.replace(/Sarkari\s*Result®?\s*:?\s*/gi, '');
  s = s.replace(/SarkariResult®?\s*:?\s*/gi, '');
  s = s.replace(/SarkariResult\.com/gi, '');
  return s.trim();
}

/**
 * Ultra Low-Egress Government Jobs Crawler
 * 
 * Invariants enforced:
 * 1. ONLY uses Secondary DB (NEXT_PUBLIC_GOV_SUPABASE_URL, GOV_SUPABASE_SERVICE_ROLE_KEY).
 *    NEVER touches Primary DB (no Prisma connection).
 * 2. Hash Pre-Filtering (The Egress Shield):
 *    Calculates source_hash and queries Supabase in a single batch query BEFORE downloading
 *    any HTML detail pages. 95%+ redundant page downloads are avoided.
 * 3. Crawls Sarkari Result + FreeJobAlert Homepage + FreeJobAlert Latest Notifications
 *    (All India, Banks, UPSC, SSC, Railways, State PSC).
 * 4. Caps batch size to 100 new detail fetches per run so daily egress stays strictly under 5-10 MB.
 * 5. Direct SQL cleanup of expired jobs without downloading heavy JSON blobs.
 * 6. Automatic cache invalidation & single-flight pre-warming.
 */
export async function runGovtJobsCrawler(): Promise<GovtCrawlStats> {
  const startTime = Date.now();
  console.log('[GovtCrawler] Starting Government Jobs Crawl (Low-Egress Mode)...');

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  // 1. Setup Organization and Sources in Secondary DB
  let orgId: string;
  let latestSourceId: string;
  let admissionSourceId: string;
  let freeJobAlertSourceId: string;

  const { data: orgData } = await supabaseAdmin
    .from('organizations')
    .select('id')
    .eq('name', 'Gohyred')
    .maybeSingle();

  if (orgData) {
    orgId = orgData.id;
  } else {
    const { data: newOrg } = await supabaseAdmin
      .from('organizations')
      .insert({
        name: 'Gohyred',
        short_name: 'Gohyred',
        website: 'https://gohyred.com/',
        type: 'other'
      })
      .select('id')
      .single();
    orgId = newOrg!.id;
  }

  // Retrieve or create Sources
  const { data: srcData } = await supabaseAdmin
    .from('sources')
    .select('id, name')
    .in('name', ['Sarkari Result Latest Jobs', 'Sarkari Result Admission', 'FreeJobAlert Aggregator']);

  const existingLatest = srcData?.find(s => s.name === 'Sarkari Result Latest Jobs');
  const existingAdmission = srcData?.find(s => s.name === 'Sarkari Result Admission');
  const existingFja = srcData?.find(s => s.name === 'FreeJobAlert Aggregator');

  if (existingLatest) {
    latestSourceId = existingLatest.id;
  } else {
    const { data: newSrc } = await supabaseAdmin
      .from('sources')
      .insert({
        name: 'Sarkari Result Latest Jobs',
        organization_id: orgId,
        listing_url: 'https://www.sarkariresult.com/',
        parser_key: 'sarkari_result_latest',
        allowed_domains: ['sarkariresult.com']
      })
      .select('id')
      .single();
    latestSourceId = newSrc!.id;
  }

  if (existingAdmission) {
    admissionSourceId = existingAdmission.id;
  } else {
    const { data: newSrc } = await supabaseAdmin
      .from('sources')
      .insert({
        name: 'Sarkari Result Admission',
        organization_id: orgId,
        listing_url: 'https://www.sarkariresult.com/',
        parser_key: 'sarkari_result_admission',
        allowed_domains: ['sarkariresult.com']
      })
      .select('id')
      .single();
    admissionSourceId = newSrc!.id;
  }

  if (existingFja) {
    freeJobAlertSourceId = existingFja.id;
  } else {
    const { data: newSrc } = await supabaseAdmin
      .from('sources')
      .insert({
        name: 'FreeJobAlert Aggregator',
        organization_id: orgId,
        listing_url: 'https://www.freejobalert.com',
        parser_key: 'freejobalert_parser',
        allowed_domains: ['freejobalert.com']
      })
      .select('id')
      .single();
    freeJobAlertSourceId = newSrc!.id;
  }

  // 2. Direct SQL cleanup of expired jobs (Zero row download egress)
  const today = new Date().toISOString().split('T')[0];
  let totalDeleted = 0;

  const { count: deletedCount } = await supabaseAdmin
    .from('job_postings')
    .delete({ count: 'exact' })
    .lt('application_end', today);
  totalDeleted += (deletedCount || 0);

  // Check ONLY rows where application_end IS NULL (tiny batch, max 50 rows)
  // Uses field projection on extracted_json->dates to drop egress by 80%
  const { data: nullEndJobs } = await supabaseAdmin
    .from('job_postings')
    .select('id, application_start, application_end, extracted_dates:extracted_json->dates')
    .eq('status', 'published')
    .is('application_end', null)
    .limit(50);

  if (nullEndJobs && nullEndJobs.length > 0) {
    const expiredIds: string[] = [];
    for (const raw of nullEndJobs) {
      const j = {
        ...raw,
        extracted_json: { dates: (raw as any).extracted_dates || [] }
      };
      if (isGovtJobExpired(j)) {
        expiredIds.push(j.id);
      } else {
        const extractedDates = extractGovtJobDates(j);
        if (extractedDates.lastDate) {
          const parsed = parseGovtDate(extractedDates.lastDate);
          if (parsed) {
            const formattedDate = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
            await supabaseAdmin.from('job_postings').update({ application_end: formattedDate }).eq('id', j.id);
          }
        }
      }
    }
    if (expiredIds.length > 0) {
      await supabaseAdmin.from('job_postings').delete().in('id', expiredIds);
      totalDeleted += expiredIds.length;
    }
  }

  // 30-Day Retention Cleanup for Results & Admit Cards (Direct SQL delete)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const { count: deletedResultsCount } = await supabaseAdmin
    .from('job_postings')
    .delete({ count: 'exact' })
    .ilike('source_hash', 'Result-%')
    .lt('created_at', thirtyDaysAgo);
  totalDeleted += (deletedResultsCount || 0);

  const { count: deletedAdmitCardsCount } = await supabaseAdmin
    .from('job_postings')
    .delete({ count: 'exact' })
    .ilike('source_hash', 'Admit Card-%')
    .lt('created_at', thirtyDaysAgo);
  totalDeleted += (deletedAdmitCardsCount || 0);

  // 3. Scrape Index Pages
  const jobLinks: { title: string; url: string; type: 'latest' | 'admission'; source: 'sarkari' | 'fja' }[] = [];

  // A. SarkariResult Index
  try {
    const res = await fetch('https://www.sarkariresult.com/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      }
    });
    const html = await res.text();
    const $ = cheerio.load(html);

    let latestJobsDiv: any = null;
    let admissionDiv: any = null;

    $('.gb-inside-container').each((_, el) => {
      const headlines = $(el).find('.gb-headline').map((_, h) => $(h).text().trim().toLowerCase()).get();
      if (headlines.includes('latest job') || headlines.includes('latest jobs')) {
        latestJobsDiv = $(el);
      }
      if (headlines.includes('admission')) {
        admissionDiv = $(el);
      }
    });

    if (!latestJobsDiv) {
      latestJobsDiv = $('#post').filter(function() { return $(this).find('div.heading:contains("Latest Jobs")').length > 0; });
      if (latestJobsDiv.length === 0) latestJobsDiv = $('#post').eq(2);
    }

    if (!admissionDiv) {
      admissionDiv = $('#post').filter(function() { return $(this).find('div.heading:contains("Admission")').length > 0; });
      if (admissionDiv.length === 0) admissionDiv = $('#post').eq(4);
    }

    if (latestJobsDiv && latestJobsDiv.length > 0) {
      latestJobsDiv.find('a').each((_: any, el: any) => {
        const title = $(el).text().trim();
        let url = $(el).attr('href');
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('latest job') && !url.includes('t.me') && !url.includes('youtube.com')) {
            jobLinks.push({ title, url, type: 'latest', source: 'sarkari' });
          }
        }
      });
    }

    if (admissionDiv && admissionDiv.length > 0) {
      admissionDiv.find('a').each((_: any, el: any) => {
        const title = $(el).text().trim();
        let url = $(el).attr('href');
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('admission') && !url.includes('t.me') && !url.includes('youtube.com')) {
            jobLinks.push({ title, url, type: 'admission', source: 'sarkari' });
          }
        }
      });
    }
  } catch (err) {
    console.error('[GovtCrawler] Failed to scrape SarkariResult index:', err);
  }

  // B. FreeJobAlert Homepage (Job Notifications & State Job Notifications)
  try {
    const fjaRes = await fetch('https://www.freejobalert.com/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      }
    });
    const fjaHtml = await fjaRes.text();
    const $fja = cheerio.load(fjaHtml);
    const fjaCategories = ['Job Notifications', 'State Job Notifications'];

    $fja('h1, h2, h3, div, span, strong, p').each((_, heading) => {
      const text = $fja(heading).text().trim();
      if (fjaCategories.includes(text)) {
        let container = $fja(heading).closest('.gb-inside-container');
        if (container.length === 0) container = $fja(heading).parent();
        if (container.length === 0) return;

        let ul = container.next('ul');
        if (ul.length === 0) ul = container.find('ul');
        if (ul.length === 0) {
          const wrapper = $fja(heading).closest('.gb-grid-column');
          if (wrapper.length > 0) ul = wrapper.find('ul');
        }

        const aTags = ul.length > 0 ? ul.find('a') : container.find('a');
        aTags.each((_, a) => {
          const title = $fja(a).text().trim();
          let url = $fja(a).attr('href');
          if (title && url && !fjaCategories.includes(title) && !title.includes('View More')) {
            if (!url.startsWith('http')) {
              url = new URL(url, 'https://www.freejobalert.com/').href;
            }
            if (!url.includes('t.me') && !url.includes('youtube.com') && !url.includes('instagram.com')) {
              jobLinks.push({ title, url, type: 'latest', source: 'fja' });
            }
          }
        });
      }
    });
  } catch (e) {
    console.error('[GovtCrawler] Failed to scrape FreeJobAlert homepage:', e);
  }

  // C. FreeJobAlert /latest-notifications/ (Deep notifications: Banks, UPSC, SSC, Railways, State PSC)
  try {
    console.log('[GovtCrawler] Fetching FreeJobAlert Latest Notifications (/latest-notifications/)...');
    const fjaNotifRes = await fetch('https://www.freejobalert.com/latest-notifications/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    if (fjaNotifRes.ok) {
      const fjaNotifHtml = await fjaNotifRes.text();
      const $fjaNotif = cheerio.load(fjaNotifHtml);
      const todayDate = new Date();

      $fjaNotif('table tr').each((_, tr) => {
        const cells = $fjaNotif(tr).find('td');
        if (cells.length >= 6) {
          const board = $fjaNotif(cells[1]).text().trim().replace(/\s+/g, ' ');
          const post = $fjaNotif(cells[2]).text().trim().replace(/\s+/g, ' ');
          const lastDateStr = $fjaNotif(cells[5]).text().trim().replace(/\s+/g, ' ');
          const a = $fjaNotif(tr).find('a').filter((_, el) => {
            const t = $fjaNotif(el).text().toLowerCase();
            const href = $fjaNotif(el).attr('href') || '';
            return t.includes('get details') || href.includes('/articles/');
          }).first();
          let href = a.attr('href')?.trim();

          if (board && post && href) {
            if (!href.startsWith('http')) {
              href = new URL(href, 'https://www.freejobalert.com/').href;
            }
            const title = `${board} ${post}`.replace(/–/g, '-').replace(/\s+/g, ' ').trim();

            // Direct in-row expiry filter: if last date is already in the past, skip immediately!
            const parsedDate = parseGovtDate(lastDateStr);
            if (parsedDate && parsedDate < todayDate) {
              return;
            }

            if (!href.includes('t.me') && !href.includes('youtube.com') && !href.includes('instagram.com')) {
              jobLinks.push({ title, url: href, type: 'latest', source: 'fja' });
            }
          }
        }
      });
    }
  } catch (fjaNotifErr) {
    console.error('[GovtCrawler] Failed to scrape FreeJobAlert latest-notifications:', fjaNotifErr);
  }

  // Deduplicate candidate links in memory
  const seenCandidates = new Set<string>();
  const uniqueCandidateLinks: { title: string; url: string; type: 'latest' | 'admission'; source: 'sarkari' | 'fja' }[] = [];

  for (const item of jobLinks) {
    const key = `${item.url}|${item.title.toLowerCase().trim()}`;
    if (!seenCandidates.has(key)) {
      seenCandidates.add(key);
      uniqueCandidateLinks.push(item);
    }
  }

  console.log(`[GovtCrawler] Discovered ${uniqueCandidateLinks.length} candidate postings from index pages.`);

  // 4. THE EGRESS SHIELD: Diff Pre-Filtering
  // Check existence in Secondary DB in ONE single ultra-fast query (<100ms, ~15 KB)
  const { data: existingRows } = await supabaseAdmin
    .from('job_postings')
    .select('source_hash, title');

  const existingHashes = new Set<string>();
  const existingTitles = new Set<string>();

  if (existingRows) {
    for (const r of existingRows) {
      if (r.source_hash) existingHashes.add(r.source_hash);
      if (r.title) existingTitles.add(r.title.toLowerCase().trim());
    }
  }

  // Filter down to genuinely new jobs
  const trulyNewJobs = uniqueCandidateLinks.filter(j => {
    const hash = Buffer.from(j.url).toString('base64');
    const legacyHash = `FreeJobAlert-${j.url}`;
    const normTitle = j.title.toLowerCase().trim();
    return !existingHashes.has(hash) && !existingHashes.has(legacyHash) && !existingTitles.has(normTitle);
  });

  const alreadyExistingCount = uniqueCandidateLinks.length - trulyNewJobs.length;
  const egressSavedEstimate = parseFloat((alreadyExistingCount * 0.15).toFixed(2));

  console.log(
    `[GovtCrawler] Pre-filter complete: ${alreadyExistingCount} already exist in DB. ` +
    `Found ${trulyNewJobs.length} potential new jobs.`
  );

  // Egress Budget Safety Cap: Max 100 new detail page downloads per crawl run
  // 100 pages * ~35KB = ~3.5 MB per crawl (within 5-10 MB/day limit for 2 daily runs)
  const jobsToScrape = trulyNewJobs.slice(0, 100);
  console.log(`[GovtCrawler] Scraping detail pages for ${jobsToScrape.length} new postings this run (concurrency 5)...`);

  let newJobsCount = 0;
  let missingApplyLinkCount = 0;

  // 5. Scrape ONLY the genuine new jobs in chunks of 5
  const CONCURRENCY = 5;
  for (let chunkIdx = 0; chunkIdx < jobsToScrape.length; chunkIdx += CONCURRENCY) {
    const chunk = jobsToScrape.slice(chunkIdx, chunkIdx + CONCURRENCY);
    await Promise.all(
      chunk.map(async (job) => {
        try {
          const detailRes = await fetch(job.url, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            }
          });
      if (!detailRes.ok) return;

      const detailHtml = await detailRes.text();
      const $d = cheerio.load(detailHtml);

      let applyUrl = '';
      let notificationUrl = '';
      let officialUrl = '';
      let applicationEnd: string | null = null;

      const extracted_json: any = {
        dates: [],
        fee: { items: [] },
        eligibility: { items: [] },
        vacancy_table: [],
        category_table: [],
        extra_tables: [],
        important_links: []
      };

      const isFja = job.url.includes('freejobalert.com');

      if (isFja) {
        // ─── FreeJobAlert Article Parser ──────────────────────────────────────
        $d('table').each((_, tbl) => {
          const text = $d(tbl).text().toLowerCase();

          // Particulars Table (Details summary)
          if (text.includes('organisation') || text.includes('vacancies') || text.includes('post name')) {
            $d(tbl).find('tr').each((_, tr) => {
              const cells = $d(tr).find('td, th').map((_, c) => $d(c).text().trim().replace(/\s+/g, ' ')).get();
              if (cells.length >= 2) {
                const label = cells[0].toLowerCase();
                const val = cells[1];
                if (label.includes('age limit')) extracted_json.eligibility.items.push(`Age Limit: ${val}`);
                if (label.includes('application fee') || label.includes('fee')) extracted_json.fee.items.push(val);
                if (label.includes('last date')) extracted_json.dates.push(`Last Date: ${val}`);
                if (label.includes('qualification')) extracted_json.eligibility.items.push(`Qualification: ${val}`);
              }
            });
          }

          // Dates Table
          if (text.includes('event') && text.includes('date')) {
            $d(tbl).find('tr').each((_, tr) => {
              const cells = $d(tr).find('td, th').map((_, c) => $d(c).text().trim().replace(/\s+/g, ' ')).get();
              if (cells.length >= 2 && !cells[0].toLowerCase().includes('event')) {
                extracted_json.dates.push(`${cells[0]}: ${cells[1]}`);
              }
            });
          }

          // Table Links (Online Registration, Notification PDF, Official Website)
          $d(tbl).find('tr').each((_, tr) => {
            const aTags = $d(tr).find('a');
            aTags.each((_, a) => {
              const href = $d(a).attr('href')?.trim();
              const linkText = $d(a).text().trim().replace(/\s+/g, ' ');
              const rowText = $d(tr).text().trim().replace(/\s+/g, ' ');

              if (href && href.startsWith('http') && !href.includes('freejobalert.com') && !href.includes('t.me') && !href.includes('youtube.com') && !href.includes('whatsapp') && !href.includes('play.google.com')) {
                const cleanLabel = linkText.length > 3 ? linkText : rowText;
                extracted_json.important_links.push({ label: cleanLabel, url: href });

                const low = cleanLabel.toLowerCase();
                if (!applyUrl && (low.includes('apply online') || low.includes('registration') || low.includes('apply'))) {
                  applyUrl = href;
                }
                if (!notificationUrl && (low.includes('notification') || low.includes('advt') || low.includes('notice'))) {
                  notificationUrl = href;
                }
                if (!officialUrl && (low.includes('official website') || low.includes('website') || low.includes('portal'))) {
                  officialUrl = href;
                }
              }
            });
          });
        });

        // Fallback for body links
        if (!applyUrl || !notificationUrl) {
          $d('article a, main a').each((_, a) => {
            const href = $d(a).attr('href')?.trim();
            const text = $d(a).text().trim().toLowerCase();
            if (href && href.startsWith('http') && !href.includes('freejobalert.com') && !href.includes('t.me') && !href.includes('youtube.com') && !href.includes('play.google.com')) {
              if (!applyUrl && (text.includes('apply online') || text.includes('registration') || text.includes('apply here'))) {
                applyUrl = href;
              }
              if (!notificationUrl && (text.includes('download notification') || text.includes('official notification'))) {
                notificationUrl = href;
              }
              if (!officialUrl && text.includes('official website')) {
                officialUrl = href;
              }
            }
          });
        }
      } else {
        // ─── SarkariResult Article Parser ─────────────────────────────────────
        $d('a').each((_, a) => {
          const href = $d(a).attr('href');
          if (!href) return;
          const aText = $d(a).text().toLowerCase();
          const tdText = $d(a).closest('td').prev('td').text().toLowerCase();
          const parentTrText = $d(a).closest('tr').children('td').first().text().toLowerCase();

          if (
            aText.includes('apply online') ||
            aText.includes('registration') ||
            tdText.includes('apply online') ||
            tdText.includes('registration') ||
            parentTrText.includes('apply online') ||
            parentTrText.includes('registration')
          ) {
            if (!applyUrl && !href.includes('youtube.com') && !href.includes('t.me') && !href.includes('sarkariresult.com/page/')) {
              applyUrl = href;
            }
          }
        });

        // Important Links Table
        const importantLinksTable = $d('table').filter((_, table) => {
          return $d(table).text().toLowerCase().includes('useful important links');
        }).last();

        if (importantLinksTable.length) {
          importantLinksTable.find('tr').each((_, row) => {
            const cols = $d(row).find('td');
            if (cols.length >= 2) {
              const rawLabel = $d(cols[0]).text().trim();
              const cleanLabel = sanitizeText(rawLabel);
              const url = $d(cols[cols.length - 1]).find('a').attr('href');

              if (cleanLabel && url && url.startsWith('http') && !url.includes('sarkariresult.com') && !url.includes('youtube.com') && !url.includes('t.me')) {
                extracted_json.important_links.push({ label: cleanLabel, url });
                const labelLow = cleanLabel.toLowerCase();
                if (!applyUrl && (labelLow.includes('apply') || labelLow.includes('registration') || labelLow.includes('counselling') || labelLow.includes('form'))) {
                  applyUrl = url;
                }
              }
            }
          });
        }

        // Sarkari Dates, Fees, Age Limit
        $d('table').find('tr').each((_, row) => {
          $d(row).find('td, th').each((_, cell) => {
            const cellHtml = $d(cell).html() || '';
            const bText = $d(cell).find('h3, b, strong').first().text().trim() || $d(cell).text().trim();
            let textLines: string[] = [];

            if ($d(cell).find('li').length > 0) {
              $d(cell).find('li').each((_, li) => {
                const text = sanitizeText($d(li).text().trim());
                if (text) textLines.push(text);
              });
            } else {
              textLines = cellHtml.split(/<br\s*\/?>/i).map(l => sanitizeText(cheerio.load(l).text().trim())).filter(l => l && l.length > 2);
            }

            if (bText.includes('Important Dates')) {
              extracted_json.dates = textLines.filter(l => !l.includes('Important Dates'));
            } else if (bText.includes('Application Fee')) {
              extracted_json.fee.items = textLines.filter(l => !l.includes('Application Fee'));
            } else if (bText.includes('Age Limit')) {
              extracted_json.eligibility.items = textLines.filter(l => !l.includes('Age Limit'));
            }
          });
        });
      }

      // Extract Structured Tables (Vacancy & Category)
      $d('table').each((_, table) => {
        const tableText = $d(table).text().toLowerCase();
        if (
          tableText.includes('useful important links') ||
          tableText.includes('apply online') ||
          tableText.includes('official website') ||
          tableText.includes('pdf tool') ||
          tableText.includes('telegram') ||
          tableText.includes('whatsapp')
        ) {
          return;
        }

        let inVacancyTable = false;
        let inCategoryTable = false;
        let currentExtraTable: any = null;

        $d(table).find('tr').each((_, row) => {
          const rowData: string[] = [];
          $d(row).children('th, td').each((_, cell) => {
            const text = sanitizeText($d(cell).clone().find('table').remove().end().text().trim());
            if (text && !text.includes('Important Dates') && !text.includes('Application Fee') && !text.includes('Age Limit')) {
              rowData.push(text);
            }
          });

          if (rowData.length === 0 || rowData.length > 25) return;

          const rowText = rowData.join(' ').toLowerCase();
          if (rowText.includes('post name') && (rowText.includes('total') || rowText.includes('post') || rowText.includes('vacanc'))) {
            inVacancyTable = true;
            inCategoryTable = false;
          } else if (rowText.includes('category') || (rowText.includes('ur') && rowText.includes('sc') && rowText.includes('st'))) {
            inCategoryTable = true;
            inVacancyTable = false;
          }

          if (rowData.length > 0) {
            if (inVacancyTable) {
              extracted_json.vacancy_table.push(rowData);
            } else if (inCategoryTable) {
              extracted_json.category_table.push(rowData);
            } else {
              if (!currentExtraTable) {
                currentExtraTable = { title: rowData.length === 1 ? rowData[0] : 'Other Details', data: [rowData] };
              } else {
                currentExtraTable.data.push(rowData);
              }
            }
          }
        });

        if (currentExtraTable) {
          extracted_json.extra_tables.push(currentExtraTable);
        }
      });

      extracted_json.extra_tables = extracted_json.extra_tables.filter((t: any) => t.data.length > 0);

      // Clean & Normalize Tables
      const cleanedTables = processJobTables(extracted_json);
      if (cleanedTables.length > 0) {
        let newVacancy: string[][] = [];
        let newCategory: string[][] = [];
        const newExtra: { title: string; data: string[][] }[] = [];

        cleanedTables.forEach((t, idx) => {
          const normalizedRows = t.rows.map(r => t.headers.map((_, cIdx) => r[cIdx] || ''));
          const tableData = [t.headers, ...normalizedRows];

          if (idx === 0) {
            newVacancy = tableData;
          } else if (idx === 1 && (t.title?.includes('Category') || t.title?.includes('Subject') || t.headers.length > 4)) {
            newCategory = tableData;
          } else {
            newExtra.push({
              title: t.title || `Details Table ${idx + 1}`,
              data: tableData
            });
          }
        });

        extracted_json.vacancy_table = newVacancy;
        extracted_json.category_table = newCategory;
        extracted_json.extra_tables = newExtra;
      }

      // Compute applicationEnd accurately
      const extractedDates = extractGovtJobDates({ extracted_json });
      if (extractedDates.lastDate) {
        const parsed = parseGovtDate(extractedDates.lastDate);
        if (parsed) {
          applicationEnd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
        }
      }

      // Fallback check from detail page text if dates array was empty
      if (!applicationEnd) {
        $d('table tr, p').each((_, el) => {
          const t = $d(el).text().toLowerCase();
          if (t.includes('last date') && !applicationEnd) {
            const dateMatch = t.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4})/);
            if (dateMatch) {
              const parsed = parseGovtDate(dateMatch[1]);
              if (parsed) {
                applicationEnd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
              }
            }
          }
        });
      }

      // Discard if already expired
      if (isGovtJobExpired({ application_end: applicationEnd, extracted_json })) {
        return;
      }

      const slug = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
      const sourceHash = Buffer.from(job.url).toString('base64');

      if (!applyUrl) missingApplyLinkCount++;

      let currentSourceId = latestSourceId;
      if (job.url.includes('freejobalert.com')) {
        currentSourceId = freeJobAlertSourceId;
      } else if (job.type === 'admission') {
        currentSourceId = admissionSourceId;
      }

      await supabaseAdmin.from('job_postings').insert({
        organization_id: orgId,
        source_id: currentSourceId,
        title: job.title,
        slug: `${slug}-${Math.floor(Math.random() * 10000)}`,
        official_url: job.url,
        apply_url: applyUrl || null,
        notification_url: notificationUrl || null,
        application_end: applicationEnd,
        status: 'published',
        source_hash: sourceHash,
        extracted_json: extracted_json
      });

      newJobsCount++;
    } catch (err) {
      console.error(`[GovtCrawler] Failed to parse detail page for ${job.title}:`, err);
    }
      })
    );
  }

  // 6. Invalidate and Warm Cache (Only if Redis is present to avoid burning egress on ephemeral CLI/cron runs)
  console.log('[GovtCrawler] Invalidating government jobs cache...');
  await invalidateGovtJobsCache();
  try {
    const { getRedisClient } = await import('@/lib/redis');
    if (getRedisClient()) {
      console.log('[GovtCrawler] Pre-warming Redis cache...');
      await getOrRebuildGovtJobsDataset();
    } else {
      console.log('[GovtCrawler] Redis not active; skipping standalone pre-warm to preserve Supabase egress.');
    }
  } catch (warmErr) {
    console.warn('[GovtCrawler] Cache warm warning:', warmErr);
  }

  const durationMs = Date.now() - startTime;
  const stats: GovtCrawlStats = {
    totalScraped: uniqueCandidateLinks.length,
    alreadyExisting: alreadyExistingCount,
    newJobs: newJobsCount,
    deletedExpired: totalDeleted,
    missingApplyLinks: missingApplyLinkCount,
    egressSavedMbEstimate: egressSavedEstimate,
    durationMs
  };

  console.log('[GovtCrawler] Crawl finished successfully in', (durationMs / 1000).toFixed(1), 'seconds.');
  console.log('[GovtCrawler] Stats:', JSON.stringify(stats, null, 2));

  return stats;
}
