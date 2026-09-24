import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://owcruligtrkypwolpsgm.supabase.co';
const supabaseKey = 'sb_secret_yvz1BUj1UILeJAtHL4CLRw_dHzWoB53';

const supabase = createClient(supabaseUrl, supabaseKey);

function isJunkTable(table: any): boolean {
  if (!table || !Array.isArray(table.data) || table.data.length === 0) return true;
  const flatText = table.data
    .map((r: any) => (Array.isArray(r) ? r.join(' ') : String(r)))
    .join(' ')
    .toLowerCase();

  // Page header / short info junk
  if (
    flatText.includes('name of post') ||
    flatText.includes('post date / update') ||
    flatText.includes('short information')
  ) {
    return true;
  }

  // Links and tools tables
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

  // Very small 1-2 row tables with link-like actions
  if (table.data.length <= 2) {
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

function isJunkLink(link: any): boolean {
  if (!link || !link.url) return true;
  const label = (link.label || '').toLowerCase();
  const u = (link.url || '').toLowerCase();

  // Junk URLs
  if (
    u.includes('youtube.com') ||
    u.includes('t.me') ||
    u.includes('telegram') ||
    u.includes('whatsapp') ||
    u.includes('itunes.apple.com') ||
    u.includes('play.google.com') ||
    u.includes('sarkariresultportal.com') ||
    u.includes('sarkariresult.tools') ||
    u.includes('tools.sarkariresult.com') ||
    u.includes('sarkariresult.com/page/')
  ) {
    return true;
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
    return true;
  }

  return false;
}

function cleanLinkLabel(label: string): string {
  if (!label) return '';
  return label
    .replace(/Sarkari\s*Result®?\s*:?\s*/gi, '')
    .replace(/SarkariResult®?\s*:?\s*/gi, '')
    .replace(/Gohyred\s*:?\s*/gi, '')
    .trim();
}

async function runPurge() {
  console.log('Fetching all jobs from Supabase...');
  const { data: jobs, error } = await supabase.from('job_postings').select('*');

  if (error || !jobs) {
    console.error('Error fetching jobs:', error);
    process.exit(1);
  }

  console.log(`Analyzing ${jobs.length} jobs in Supabase...`);
  let totalJunkTablesRemoved = 0;
  let totalJunkLinksRemoved = 0;
  const updates: { id: string; title: string; extracted_json: any }[] = [];

  for (const job of jobs) {
    const ej = job.extracted_json || {};
    let modified = false;

    // 1. Clean extra_tables
    let cleanExtraTables = ej.extra_tables;
    if (Array.isArray(ej.extra_tables)) {
      const filtered = ej.extra_tables.filter((t: any) => {
        const junk = isJunkTable(t);
        if (junk) totalJunkTablesRemoved++;
        return !junk;
      });
      if (filtered.length !== ej.extra_tables.length) {
        cleanExtraTables = filtered;
        modified = true;
      }
    }

    // 2. Clean important_links
    let cleanLinks = ej.important_links;
    if (Array.isArray(ej.important_links)) {
      const filtered = ej.important_links
        .filter((l: any) => {
          const junk = isJunkLink(l);
          if (junk) totalJunkLinksRemoved++;
          return !junk;
        })
        .map((l: any) => ({
          ...l,
          label: cleanLinkLabel(l.label) || l.label
        }));

      if (filtered.length !== ej.important_links.length || JSON.stringify(filtered) !== JSON.stringify(ej.important_links)) {
        cleanLinks = filtered;
        modified = true;
      }
    }

    // 3. Clean title if any Sarkari prefix exists
    let cleanTitle = job.title;
    if (cleanTitle && (cleanTitle.toLowerCase().includes('sarkari result') || cleanTitle.toLowerCase().includes('sarkariresult'))) {
      cleanTitle = cleanTitle
        .replace(/Sarkari\s*Result®?\s*:?\s*/gi, '')
        .replace(/SarkariResult®?\s*:?\s*/gi, '')
        .trim();
      modified = true;
    }

    if (modified) {
      updates.push({
        id: job.id,
        title: cleanTitle,
        extracted_json: {
          ...ej,
          extra_tables: cleanExtraTables,
          important_links: cleanLinks
        }
      });
    }
  }

  console.log(`Found ${updates.length} jobs requiring cleaning.`);

  // Update concurrently in batches of 10
  const BATCH_SIZE = 10;
  let successCount = 0;
  for (let i = 0; i < updates.length; i += BATCH_SIZE) {
    const batch = updates.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (u) => {
        const { error: updateErr } = await supabase
          .from('job_postings')
          .update({
            title: u.title,
            extracted_json: u.extracted_json
          })
          .eq('id', u.id);

        if (updateErr) {
          console.error(`Failed to update ${u.id}:`, updateErr);
        } else {
          successCount++;
        }
      })
    );
    console.log(`Updated ${successCount}/${updates.length} jobs...`);
  }

  console.log(`\n========================================`);
  console.log(`PURGE COMPLETED SUCCESSFULLY!`);
  console.log(`Total jobs scanned: ${jobs.length}`);
  console.log(`Jobs updated: ${successCount}`);
  console.log(`Junk extra_tables removed: ${totalJunkTablesRemoved}`);
  console.log(`Junk important_links removed: ${totalJunkLinksRemoved}`);
  console.log(`========================================\n`);
}

runPurge();
