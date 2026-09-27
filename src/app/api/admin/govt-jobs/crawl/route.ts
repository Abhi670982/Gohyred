import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import * as cheerio from 'cheerio';
import { verifyAdmin } from '@/lib/admin-auth';
import { getRedisClient } from '@/lib/redis';
import { extractGovtJobDates, parseGovtDate, isGovtJobExpired } from '@/lib/govt-jobs-utils';

const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || '';
const supabaseServiceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || '';

const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

interface CleanTable {
  title?: string;
  headers: string[];
  rows: string[][];
  isWide: boolean;
}

function isJunkTable(rows: string[][]): boolean {
  if (!rows || rows.length === 0) return true;
  const flatText = rows.map(r => r.join(' ')).join(' ').toLowerCase();
  if (flatText.includes('name of post') && flatText.includes('post date')) return true;
  if (rows.length <= 2 && (flatText.includes('apply online') || flatText.includes('official website') || flatText.includes('click here') || flatText.includes('useful important links') || flatText.includes('how to fill') || flatText.includes('telegram') || flatText.includes('whatsapp') || flatText.includes('download mobile app'))) return true;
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

export async function POST(request: Request) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    // 1. Setup Organization and Sources
    let orgId: string;
    let latestSourceId: string;
    let admissionSourceId: string;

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

    const { data: srcData } = await supabaseAdmin
      .from('sources')
      .select('id, name')
      .in('name', ['Sarkari Result Latest Jobs', 'Sarkari Result Admission']);

    const existingLatest = srcData?.find(s => s.name === 'Sarkari Result Latest Jobs');
    const existingAdmission = srcData?.find(s => s.name === 'Sarkari Result Admission');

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

    // 2. Delete Expired Jobs (where application_end < current date or lastDate in extracted_json < today)
    const today = new Date().toISOString().split('T')[0];
    let totalDeleted = 0;
    const { count: deletedCount } = await supabaseAdmin
      .from('job_postings')
      .delete({ count: 'exact' })
      .lt('application_end', today);
    totalDeleted += (deletedCount || 0);

    // Also find any remaining published jobs whose extracted lastDate has expired
    const { data: currentJobs } = await supabaseAdmin
      .from('job_postings')
      .select('id, application_start, application_end, extracted_json')
      .eq('status', 'published');

    if (currentJobs && currentJobs.length > 0) {
      const expiredIds = currentJobs
        .filter(j => isGovtJobExpired(j))
        .map(j => j.id);

      if (expiredIds.length > 0) {
        // Delete in batches of 100
        for (let i = 0; i < expiredIds.length; i += 100) {
          const batch = expiredIds.slice(i, i + 100);
          await supabaseAdmin.from('job_postings').delete().in('id', batch);
          totalDeleted += batch.length;
        }
      }
    }

    // 2b. Automatically Delete Results & Admit Cards older than 30 days (Strict 30-day retention)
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

    // 3. Crawl Sarkari Result
    const res = await fetch('https://www.sarkariresult.com/', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
      }
    });
    const html = await res.text();
    const $ = cheerio.load(html);

    // Find the "Latest Jobs" box and "Admission" box using the new SarkariResult structure (GenerateBlocks)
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

    // Fallbacks to old structure
    if (!latestJobsDiv) {
      latestJobsDiv = $('#post').filter(function() { return $(this).find('div.heading:contains("Latest Jobs")').length > 0; });
      if (latestJobsDiv.length === 0) latestJobsDiv = $('#post').eq(2); 
    }

    if (!admissionDiv) {
      admissionDiv = $('#post').filter(function() { return $(this).find('div.heading:contains("Admission")').length > 0; });
      if (admissionDiv.length === 0) admissionDiv = $('#post').eq(4);
    }

    const jobLinks: { title: string, url: string, type: 'latest' | 'admission' }[] = [];
    
    // Extract Latest Jobs
    if (latestJobsDiv && latestJobsDiv.length > 0) {
      latestJobsDiv.find('a').each((_: any, el: any) => {
        let title = $(el).text().trim();
        let url = $(el).attr('href');
        
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('latest job') && !url.includes('t.me') && !url.includes('youtube.com')) {
              jobLinks.push({ title, url, type: 'latest' });
          }
        }
      });
    }

    // Extract Admissions
    if (admissionDiv && admissionDiv.length > 0) {
      admissionDiv.find('a').each((_: any, el: any) => {
        let title = $(el).text().trim();
        let url = $(el).attr('href');
        
        if (title && url) {
          if (!url.startsWith('http')) {
            url = new URL(url, 'https://www.sarkariresult.com/').href;
          }
          const t = title.toLowerCase();
          if (!t.includes('view more') && !t.includes('admission') && !url.includes('t.me') && !url.includes('youtube.com')) {
              jobLinks.push({ title, url, type: 'admission' });
          }
        }
      });
    }

    // 3.5 Crawl FreeJobAlert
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
                  let title = $fja(a).text().trim();
                  let url = $fja(a).attr('href');
                  if (title && url && !fjaCategories.includes(title) && !title.includes('View More')) {
                      if (!url.startsWith('http')) {
                          url = new URL(url, 'https://www.freejobalert.com/').href;
                      }
                      if (!url.includes('t.me') && !url.includes('youtube.com') && !url.includes('instagram.com')) {
                          jobLinks.push({ title, url, type: 'latest' });
                      }
                  }
              });
          }
      });
    } catch (e) {
      console.error('Failed to crawl FreeJobAlert index', e);
    }

    // Take top 50 from each to ensure we don't miss jobs
    const latestToCrawl = jobLinks.filter(j => j.type === 'latest').slice(0, 50);
    const admissionToCrawl = jobLinks.filter(j => j.type === 'admission').slice(0, 50);
    const jobsToCrawl = [...latestToCrawl, ...admissionToCrawl];
    
    let newJobsCount = 0;
    let missingApplyLinkCount = 0;

    for (const job of jobsToCrawl) {
      try {
        // Fetch detail page
        const detailRes = await fetch(job.url, {
           headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36',
          }
        });
        const detailHtml = await detailRes.text();
        const $d = cheerio.load(detailHtml);

        let applyUrl = '';
        let applicationEnd = null;

        // Try to find the apply link more robustly
        $d('a').each((_, a) => {
          const href = $d(a).attr('href');
          if (!href) return;
          
          const aText = $d(a).text().toLowerCase();
          const tdText = $d(a).closest('td').prev('td').text().toLowerCase();
          const parentTrText = $d(a).closest('tr').children('td').first().text().toLowerCase();
          
          // Match if link text says apply/registration, or if the row's first column says it
          if (aText.includes('apply online') || aText.includes('registration') || tdText.includes('apply online') || tdText.includes('registration') || parentTrText.includes('apply online') || parentTrText.includes('registration')) {
              // Ignore social/video links
              if (!applyUrl && !href.includes('youtube.com') && !href.includes('t.me') && !href.includes('sarkariresult.com/page/')) {
                  applyUrl = href;
              }
          }
        });

        // Try to find last date
        $d('table tr').each((_, row) => {
          const text = $d(row).text().toLowerCase();
          if (text.includes('last date')) {
              // basic extraction attempt for last date
              const dateMatch = text.match(/(\d{1,2}\/\d{1,2}\/\d{4})/);
              if (dateMatch) {
                  const parts = dateMatch[1].split('/');
                  if (parts.length === 3) {
                      // assume DD/MM/YYYY
                      applicationEnd = `${parts[2]}-${parts[1]}-${parts[0]}`;
                  }
              }
          }
        });

        // Generate slug from title
        const slug = job.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '');
        const sourceHash = Buffer.from(job.url).toString('base64');
        
        // Extract basic JSON
        const extracted_json: any = {
            dates: [],
            fee: { items: [] },
            eligibility: { items: [] },
            vacancy_table: [],
            category_table: [],
            extra_tables: [],
            important_links: []
        };
        
        function sanitizeText(s: string): string {
            if (!s) return s;
            s = s.replace(/For the latest updates on.*?\(Since 2012\)\.?/gi, '');
            s = s.replace(/For the latest updates.*?visit sarkariresult.*?official website/gi, '');
            s = s.replace(/Sarkari\s*Result®?\s*:?\s*/gi, '');
            s = s.replace(/SarkariResult®?\s*:?\s*/gi, '');
            s = s.replace(/SarkariResult\.com/gi, '');
            return s.trim();
        }

        // 1. Extract Important Links from the bottom
        let importantLinksTable = $d('table').filter((_, table) => {
            return $d(table).text().toLowerCase().includes('useful important links');
        }).last();

        if (importantLinksTable.length) {
            importantLinksTable.find('tr').each((_, row) => {
                const cols = $d(row).find('td');
                if (cols.length >= 2) {
                    const rawLabel = $d(cols[0]).text().trim();
                    const cleanLabel = sanitizeText(rawLabel);
                    let url = $d(cols[cols.length-1]).find('a').attr('href');
                    
                    if (cleanLabel && url) {
                        const labelLow = cleanLabel.toLowerCase();
                        const urlLow = url.toLowerCase();

                        // Block all tools, app stores, social media, and spam
                        const isJunk = 
                            urlLow.includes('youtube.com') ||
                            urlLow.includes('t.me') ||
                            urlLow.includes('telegram') ||
                            urlLow.includes('whatsapp') ||
                            urlLow.includes('itunes.apple.com') ||
                            urlLow.includes('play.google.com') ||
                            urlLow.includes('sarkariresultportal.com') ||
                            urlLow.includes('sarkariresult.tools') ||
                            urlLow.includes('tools.sarkariresult.com') ||
                            urlLow.includes('sarkariresult.com/page/') ||
                            urlLow.includes('sarkariresult.com') ||
                            labelLow.includes('pdf tool') ||
                            labelLow.includes('remove background') ||
                            labelLow.includes('resizer') ||
                            labelLow.includes('photo') ||
                            labelLow.includes('video') ||
                            labelLow.includes('android app') ||
                            labelLow.includes('apple') ||
                            labelLow.includes('ios app') ||
                            labelLow.includes('how to fill') ||
                            labelLow.includes('join sarkari') ||
                            labelLow.includes('telegram') ||
                            labelLow.includes('whatsapp') ||
                            labelLow.includes('mobile app') ||
                            labelLow.includes('tool portal');

                        if (!isJunk) {
                            extracted_json.important_links.push({ label: cleanLabel, url });
                            
                            if (!applyUrl && (labelLow.includes('apply') || labelLow.includes('registration') || labelLow.includes('counselling') || labelLow.includes('form'))) {
                                applyUrl = url;
                            }
                        }
                    }
                }
            });
        }

        // 2. Find main sections based on strong tags - check ALL tables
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

        // 3. Extract strict tables (Vacancy, Category, and all extra informative tables)
        $d('table').each((_, table) => {
            const tableText = $d(table).text().toLowerCase();
            // Skip page boilerplate, links tables, tool tables, or dates/fees summary tables
            if (
                tableText.includes('useful important links') ||
                tableText.includes('apply online') ||
                tableText.includes('download notification') ||
                tableText.includes('official website') ||
                tableText.includes('name of post') ||
                tableText.includes('post date / update') ||
                tableText.includes('short information') ||
                tableText.includes('pdf tool') ||
                tableText.includes('remove background') ||
                tableText.includes('resizer') ||
                tableText.includes('how to fill') ||
                tableText.includes('telegram') ||
                tableText.includes('whatsapp') ||
                tableText.includes('android app') ||
                tableText.includes('apple ios app')
            ) {
                return;
            }

            let inVacancyTable = false;
            let inCategoryTable = false;
            let currentExtraTable: any = null;

            $d(table).find('tr').each((_, row) => {
                const rowText = $d(row).text().trim().toLowerCase();
                
                // If we see typical layout text, break out of table mode
                if (rowText.includes('useful important links') || rowText.includes('sarkari result android app') || rowText.includes('click here') || rowText.includes('telegram') || rowText.includes('resizer') || rowText.includes('how to fill') || rowText.includes('video') || rowText.includes('interested candidates can read') || rowText.includes('apple ios app') || rowText.includes('important information') || rowText.includes('before filling')) {
                    inVacancyTable = false;
                    inCategoryTable = false;
                    if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                    currentExtraTable = null;
                    return;
                }

                const rowData: string[] = [];
                $d(row).children('th, td').each((_, cell) => {
                    const text = sanitizeText($d(cell).clone().find('table').remove().end().text().trim());
                    if (text && !text.includes('Important Dates') && !text.includes('Application Fee') && !text.includes('Age Limit')) {
                        rowData.push(text);
                    }
                });

                if (rowData.length === 0 || rowData.length > 25) return;

                if ($d(row).find('h3, b, strong').text().includes('Important Dates')) return;

                // Detect headers
                if (rowData.length === 1 && rowData[0].length > 15) {
                    const headerText = rowData[0];
                    if (headerText.toLowerCase().includes('vacancy details') || headerText.toLowerCase().includes('post details')) {
                        inVacancyTable = true;
                        inCategoryTable = false;
                        if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                        currentExtraTable = null;
                    } else if (headerText.toLowerCase().includes('category wise vacancy')) {
                        inCategoryTable = true;
                        inVacancyTable = false;
                        if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                        currentExtraTable = null;
                    } else if (!headerText.includes('Gohyred') && !headerText.includes('Sarkari Result')) {
                        inVacancyTable = false;
                        inCategoryTable = false;
                        if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                        currentExtraTable = { title: headerText, data: [] };
                    }
                    return;
                }

                if (rowText.includes('post name') && (rowText.includes('total') || rowText.includes('eligibility') || rowText.includes('post'))) {
                    inVacancyTable = true;
                    inCategoryTable = false;
                    if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                    currentExtraTable = null;
                } else if (rowText.includes('category wise vacancy') || (rowText.includes('ur') && rowText.includes('obc') && rowText.includes('sc'))) {
                    inCategoryTable = true;
                    inVacancyTable = false;
                    if (currentExtraTable) extracted_json.extra_tables.push(currentExtraTable);
                    currentExtraTable = null;
                }

                if (rowData.length === 1 && rowData[0].length > 50 && (rowData[0].includes('Sarkari Result') || rowData[0].includes('Gohyred'))) {
                    return; // skip junk rows
                }

                if (rowData.length > 0) {
                    if (inVacancyTable) {
                        extracted_json.vacancy_table.push(rowData);
                    } else if (inCategoryTable) {
                        extracted_json.category_table.push(rowData);
                    } else {
                        if (!currentExtraTable) {
                            let title = 'Other Details';
                            if (rowData.length === 1) {
                                title = rowData[0];
                                currentExtraTable = { title, data: [] };
                            } else if ($d(row).find('th').length > 0) {
                                currentExtraTable = { title, data: [rowData] };
                            } else {
                                currentExtraTable = { title, data: [rowData] };
                            }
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

        // Sanitize and normalize tables before persisting to database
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

        // Check if job exists by source_hash
        const { data: existingJobByHash } = await supabaseAdmin
          .from('job_postings')
          .select('id')
          .eq('source_hash', sourceHash)
          .maybeSingle();

        // Check if job exists by exact title
        const { data: existingJobByTitle } = await supabaseAdmin
          .from('job_postings')
          .select('id')
          .eq('title', job.title)
          .maybeSingle();

        // Accurately compute applicationEnd from extracted_json
        const extractedDates = extractGovtJobDates({ extracted_json });
        if (extractedDates.lastDate) {
          const parsed = parseGovtDate(extractedDates.lastDate);
          if (parsed) {
            applicationEnd = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
          }
        }

        // Skip insertion if job/admission is already expired
        if (isGovtJobExpired({ application_end: applicationEnd, extracted_json })) {
          continue;
        }

        if (!existingJobByHash && !existingJobByTitle) {
          // If no apply URL, it used to go to needs_review. 
          // Now we default to published so it always shows on the UI even if apply link is missing.
          const status = 'published';
          
          if (!applyUrl) missingApplyLinkCount++;
          
          const currentSourceId = job.type === 'latest' ? latestSourceId : admissionSourceId;

          await supabaseAdmin
            .from('job_postings')
            .insert({
              organization_id: orgId,
              source_id: currentSourceId,
              title: job.title,
              slug: `${slug}-${Math.floor(Math.random() * 10000)}`,
              official_url: job.url,
              apply_url: applyUrl || null,
              application_end: applicationEnd,
              status: status,
              source_hash: sourceHash,
              extracted_json: extracted_json
            });
          newJobsCount++;
        }
      } catch (err) {
        console.error(`Failed to scrape detail page for ${job.title}`, err);
      }
    }

    // 4. Invalidate Redis Cache
    const redis = getRedisClient();
    if (redis) {
        try {
            // Delete the default empty search cache
            await redis.del('govt_jobs:public:search:');
            await redis.del('govt_jobs:public:v6:ssr_initial_jobs');
            
            // To be thorough, we can try to delete all keys matching the pattern
            // but for safety in serverless environments, deleting the main key is usually enough
            // if we want to delete all, we can use scan or keys
            const keys = await redis.keys('govt_jobs:public:search:*');
            if (keys && keys.length > 0) {
                await redis.del(...keys);
            }
        } catch (e) {
            console.error('Failed to invalidate Redis cache', e);
        }
    }

    return NextResponse.json({ 
      success: true, 
      stats: {
        totalScraped: jobsToCrawl.length,
        newJobs: newJobsCount,
        deletedExpired: totalDeleted,
        missingApplyLinks: missingApplyLinkCount
      }
    });

  } catch (error: any) {
    console.error('Crawler API Error:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
