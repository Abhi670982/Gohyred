import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { govPublicClient } from '@/lib/supabase-gov/public';
import { Building2, Calendar, Users, ExternalLink, ArrowLeft, ShieldCheck, Share2 } from 'lucide-react';
import { format } from 'date-fns';
import { getRedisClient } from '@/lib/redis';
import { extractGovtJobDates } from '@/lib/govt-jobs-utils';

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

interface CleanTable {
  title?: string;
  headers: string[];
  rows: string[][];
  isWide: boolean;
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
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  
  // Try Redis first for metadata
  const redis = getRedisClient();
  const cacheKey = `govt_job:meta:${slug}`;
  if (redis) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      const data = JSON.parse(cached);
      return {
        title: `${data.title} | Gohyred Govt Jobs`,
        description: `Official government job notification for ${data.title} on Gohyred.`,
      };
    }
  }

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
  const query = govPublicClient.from('job_postings').select('title');
  const { data } = isUuid 
    ? await query.eq('id', slug).maybeSingle()
    : await query.eq('slug', slug).maybeSingle();

  if (!data) return { title: 'Government Job | Gohyred' };

  if (redis) {
    await redis.set(cacheKey, JSON.stringify(data), "EX", 86400); // cache for 24h
  }

  return {
    title: `${data.title} | Gohyred Govt Jobs`,
    description: `Official government job notification for ${data.title} on Gohyred.`,
  };
}

export default async function GovtJobDetailPage({ params }: Props) {
  const { slug } = await params;
  
  const redis = getRedisClient();
  const cacheKey = `govt_job:full:${slug}`;
  let job: any = null;

  if (redis) {
    const cached = await redis.get(cacheKey);
    if (cached) {
      job = JSON.parse(cached);
    }
  }

  if (!job) {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug);
    const query = govPublicClient.from('job_postings').select('*');
    const { data, error } = isUuid 
      ? await query.eq('id', slug).maybeSingle()
      : await query.eq('slug', slug).maybeSingle();

    if (error || !data) {
      notFound();
    }
    
    job = data;
    if (redis) {
      await redis.set(cacheKey, JSON.stringify(job), "EX", 86400); // 24h
    }
  }

  // Sanitize all data to remove competitor brand names before rendering
  const safeJob = sanitizeGovData(job);
  const cleanTables = processJobTables(safeJob);
  const dates = extractGovtJobDates(safeJob);
  const displayStart = dates.startDate || (safeJob.application_start ? format(new Date(safeJob.application_start), 'MMM d, yyyy') : null);
  const displayEnd = dates.lastDate || (safeJob.application_end ? format(new Date(safeJob.application_end), 'MMM d, yyyy') : null);

  return (
    <div className="min-h-screen bg-background">
      <main className="w-full max-w-[96%] 2xl:max-w-[1600px] mx-auto px-2 sm:px-6 lg:px-8 py-8">
        
        {/* Back navigation */}
        <Link 
          href="/govt-jobs" 
          className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground mb-8 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Government Jobs
        </Link>

        <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden">
          {/* Header Banner */}
          <div className="bg-primary/5 border-b border-border/40 p-8 sm:p-10 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
              <Building2 className="w-48 h-48" />
            </div>
            
            <div className="relative z-10">

              
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground leading-tight mb-6">
                {safeJob.title}
              </h1>

              <div className="flex flex-wrap gap-4 text-sm font-medium text-muted-foreground">
                {safeJob.vacancies && (
                  <div className="flex items-center bg-background/60 backdrop-blur-sm px-3 py-1.5 rounded-full ring-1 ring-border shadow-sm">
                    <Users className="w-4 h-4 mr-2 text-emerald-500" />
                    <span className="text-foreground font-semibold mr-1">{safeJob.vacancies}</span> Vacancies
                  </div>
                )}
                {displayStart && (
                  <div className="flex items-center bg-background/60 backdrop-blur-sm px-3 py-1.5 rounded-full ring-1 ring-border shadow-sm">
                    <Calendar className="w-4 h-4 mr-2 text-primary" />
                    Starts: <span className="text-foreground font-semibold ml-1">{displayStart}</span>
                  </div>
                )}
                {displayEnd && (
                  <div className="flex items-center bg-background/60 backdrop-blur-sm px-3 py-1.5 rounded-full ring-1 ring-border shadow-sm">
                    <Calendar className="w-4 h-4 mr-2 text-rose-500" />
                    Ends: <span className="text-foreground font-semibold ml-1">{displayEnd}</span>
                    {dates.isExtended && <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold ml-1.5">(Extended)</span>}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Content Body */}
          <div className="p-8 sm:p-10">
            <div className="prose dark:prose-invert max-w-none">
              <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl p-6 mb-8 flex gap-4">
                <ShieldCheck className="w-6 h-6 text-amber-600 dark:text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-amber-900 dark:text-amber-400 font-bold m-0 mb-1">Official Source Verification</h3>
                  <p className="text-amber-800 dark:text-amber-300/80 m-0 text-sm">
                    This information was collected automatically from official government sources. Before applying or paying any fees, you must strictly verify all eligibility criteria directly on the official notification document.
                  </p>
                </div>
              </div>

              {safeJob.extracted_json && (safeJob.extracted_json as any).short_info && (
                <div className="mb-8">
                  <h3 className="text-lg font-bold mb-2">Short Information</h3>
                  <p className="text-muted-foreground leading-relaxed">{(safeJob.extracted_json as any).short_info}</p>
                </div>
              )}
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
                {((safeJob.fee as any)?.items?.length > 0 || (safeJob.fee as any)?.details) && (
                  <div className="bg-card border rounded-2xl p-6 shadow-sm">
                    <h3 className="m-0 mb-4 text-lg font-bold flex items-center">
                      <span className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center mr-3">₹</span>
                      Application Fee
                    </h3>
                    <ul className="space-y-3 m-0 list-none p-0">
                      {Array.isArray((safeJob.fee as any)?.items) 
                        ? (safeJob.fee as any).items.map((item: string, i: number) => (
                            <li key={i} className="flex text-sm text-muted-foreground items-start">
                              <span className="mr-2 text-primary mt-0.5">•</span>
                              <span>{item}</span>
                            </li>
                          ))
                        : (safeJob.fee as any)?.details && (
                            <li className="flex text-sm text-muted-foreground items-start">
                              <span className="mr-2 text-primary mt-0.5">•</span>
                              <span>{(safeJob.fee as any).details}</span>
                            </li>
                          )}
                    </ul>
                  </div>
                )}
                
                {safeJob.extracted_json && Array.isArray((safeJob.extracted_json as any).dates) && ((safeJob.extracted_json as any).dates.length > 0) && (
                  <div className="bg-card border rounded-2xl p-6 shadow-sm">
                    <h3 className="m-0 mb-4 text-lg font-bold flex items-center">
                      <Calendar className="w-5 h-5 text-primary mr-3" />
                      Important Dates
                    </h3>
                    <ul className="space-y-3 m-0 list-none p-0">
                      {((safeJob.extracted_json as any).dates).map((item: string, i: number) => {
                        const parts = item.split(':');
                        return (
                          <li key={i} className="flex flex-col text-sm text-muted-foreground border-b border-border/50 pb-2 last:border-0 last:pb-0">
                            <span className="font-semibold text-foreground">{parts[0]}</span>
                            {parts.length > 1 && <span>{parts.slice(1).join(':')}</span>}
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </div>
              
              {((safeJob.eligibility as any)?.items?.length > 0 || (safeJob.eligibility as any)?.details) && (
                <div className="mb-8 bg-card border rounded-2xl p-6 shadow-sm">
                  <h3 className="m-0 mb-4 text-lg font-bold">Age Limit</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {Array.isArray((safeJob.eligibility as any)?.items)
                      ? (safeJob.eligibility as any).items.map((item: string, i: number) => (
                          <div key={i} className="bg-muted/30 p-4 rounded-xl border border-border/50">
                            <p className="text-sm m-0 font-medium text-foreground">{item}</p>
                          </div>
                        ))
                      : (safeJob.eligibility as any)?.details && (
                          <div className="bg-muted/30 p-4 rounded-xl border border-border/50">
                            <p className="text-sm m-0 font-medium text-foreground">{(safeJob.eligibility as any).details}</p>
                          </div>
                        )}
                  </div>
                </div>
              )}

              {cleanTables.map((tbl, tblIdx) => {
                const isCompact = tbl.headers.length <= 4;
                return (
                  <div key={tblIdx} className="mb-8 bg-card border rounded-2xl p-4 sm:p-6 shadow-sm overflow-hidden">
                    {tbl.title && (
                      <h3 className="m-0 mb-4 text-lg font-bold text-foreground flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-primary inline-block"></span>
                        {tbl.title}
                      </h3>
                    )}
                    <div className="w-full overflow-x-auto pb-2">
                      <table className="w-full text-sm border-collapse border border-border/60 table-auto">
                        <thead className="bg-primary/10 text-primary font-bold">
                          <tr>
                            {tbl.headers.map((col, cIdx) => {
                              const headerLower = col.toLowerCase().trim();
                              const isEligibility = headerLower.includes('eligibility') || headerLower.includes('qualification') || headerLower.includes('criteria');
                              const isPost = cIdx === 0 || headerLower.includes('post') || headerLower.includes('subject');

                              let headerAlign = "text-center";
                              let headerWidth = "";
                              let headerWrap = "whitespace-nowrap";

                              if (isEligibility) {
                                headerAlign = "text-left";
                                headerWrap = "whitespace-normal";
                                headerWidth = isCompact ? "w-auto sm:w-[55%]" : "min-w-[240px]";
                              } else if (isPost) {
                                headerAlign = "text-left";
                                headerWrap = "whitespace-normal";
                                headerWidth = isCompact ? "w-auto sm:w-[30%]" : "min-w-[160px]";
                              } else if (cIdx === 1 && tbl.headers.length === 3) {
                                headerWidth = "w-auto sm:w-[15%]";
                              }

                              return (
                                <th
                                  key={cIdx}
                                  className={`px-3 py-2.5 sm:px-4 sm:py-3 font-bold border border-border/60 align-middle text-xs sm:text-sm tracking-wide ${headerAlign} ${headerWidth} ${headerWrap}`}
                                >
                                  {col}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {tbl.rows.map((rawRow, rIdx) => {
                            const row = tbl.headers.map((_, cIdx) => rawRow[cIdx] || '');
                            return (
                              <tr key={rIdx} className="even:bg-muted/15 hover:bg-muted/30 transition-colors">
                              {row.map((cell, cIdx) => {
                                const headerName = tbl.headers[cIdx]?.toLowerCase().trim() || '';
                                const isEligibilityCol = headerName.includes('eligibility') || headerName.includes('qualification') || headerName.includes('criteria') || headerName.includes('requirement');
                                const isTotalCol = !isEligibilityCol && (headerName === 'total' || headerName === 'total post' || (headerName.includes('total') && !headerName.includes('detail')));
                                const isPostCol = cIdx === 0 || headerName.includes('post') || headerName.includes('subject') || headerName.includes('district');

                                let cellAlign = "text-center";
                                let cellClass = "text-muted-foreground";

                                if (isEligibilityCol) {
                                  cellAlign = "text-left";
                                  cellClass = "whitespace-pre-line leading-relaxed text-muted-foreground break-words";
                                } else if (isTotalCol) {
                                  cellAlign = "text-center";
                                  cellClass = "font-bold text-primary bg-primary/5 whitespace-nowrap";
                                } else if (isPostCol) {
                                  cellAlign = "text-left";
                                  cellClass = "font-semibold text-foreground leading-snug";
                                } else {
                                  cellAlign = "text-center";
                                  cellClass = "whitespace-nowrap font-mono text-xs sm:text-sm text-foreground";
                                }

                                return (
                                  <td
                                    key={cIdx}
                                    className={`px-3 py-2.5 sm:px-4 sm:py-3 border border-border/60 align-middle ${cellAlign} ${cellClass}`}
                                  >
                                    {cell}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}

              <h3 className="mb-4">Important Links</h3>
              <p className="text-muted-foreground text-sm">To proceed with your application or to read the detailed PDF notification, please use the verified links below.</p>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row flex-wrap gap-4">
              {(() => {
                const rawLinks = safeJob.extracted_json && Array.isArray((safeJob.extracted_json as any).important_links)
                  ? (safeJob.extracted_json as any).important_links
                  : [];
                const verifiedLinks = rawLinks.filter(isGenuineGovLink);

                if (verifiedLinks.length > 0) {
                  return verifiedLinks.map((link: any, i: number) => {
                    const labelLow = link.label.toLowerCase();
                    const isPrimary = labelLow.includes('apply') || labelLow.includes('registration');
                    const isAdmit = labelLow.includes('admit');
                    const isResult = labelLow.includes('result');
                    
                    let btnClass = 'w-full rounded-xl font-semibold shadow-md';
                    let btnVariant: any = isPrimary ? 'default' : 'secondary';
                    
                    if (isAdmit) {
                      btnVariant = 'default';
                      btnClass += ' bg-blue-600 hover:bg-blue-700 text-white border-0';
                    } else if (isResult) {
                      btnVariant = 'default';
                      btnClass += ' bg-emerald-600 hover:bg-emerald-700 text-white border-0';
                    }

                    return (
                      <a key={i} href={link.url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                        <Button size="lg" variant={btnVariant} className={btnClass}>
                          {link.label}
                          <ExternalLink className="w-4 h-4 ml-2" />
                        </Button>
                      </a>
                    );
                  });
                }

                return null;
              })() || (
                <>
                  {safeJob.apply_url ? (
                    <a href={safeJob.apply_url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                      <Button size="lg" className="w-full rounded-xl font-semibold shadow-md">
                        Apply Now
                        <ExternalLink className="w-4 h-4 ml-2" />
                      </Button>
                    </a>
                  ) : safeJob.official_url && (
                    <a href={safeJob.official_url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                      <Button size="lg" className="w-full rounded-xl font-semibold shadow-md">
                        Apply Now
                        <ExternalLink className="w-4 h-4 ml-2" />
                      </Button>
                    </a>
                  )}
                  {safeJob.notification_url && (
                    <a href={safeJob.notification_url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                      <Button size="lg" variant="secondary" className="w-full rounded-xl font-semibold shadow-md">
                        Download Notification
                        <ExternalLink className="w-4 h-4 ml-2" />
                      </Button>
                    </a>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
