import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(
  process.env.NEXT_PUBLIC_GOV_SUPABASE_URL || 'https://owcruligtrkypwolpsgm.supabase.co',
  process.env.GOV_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_GOV_SUPABASE_ANON_KEY!
);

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

async function runClean() {
  const { data, error } = await supabase.from('job_postings').select('*');
  if (error || !data) {
    console.error('Error fetching jobs:', error);
    return;
  }

  console.log(`Processing ${data.length} jobs in Supabase...`);
  let updatedCount = 0;

  for (const job of data) {
    const ej = job.extracted_json || {};
    const tables = processJobTables(job);

    if (tables.length > 0) {
      // Primary table is vacancy_table
      let newVacancy: string[][] = [];
      let newCategory: string[][] = [];
      const newExtra: { title: string; data: string[][] }[] = [];

      tables.forEach((t, idx) => {
        // Normalize rows to match headers length
        const normalizedRows = t.rows.map(r => {
          return t.headers.map((_, cIdx) => r[cIdx] || '');
        });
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

      const updatedEj = {
        ...ej,
        vacancy_table: newVacancy,
        category_table: newCategory,
        extra_tables: newExtra
      };

      const { error: updateError } = await supabase
        .from('job_postings')
        .update({ extracted_json: updatedEj })
        .eq('id', job.id);

      if (updateError) {
        console.error(`Failed to update job ${job.id}:`, updateError);
      } else {
        updatedCount++;
      }
    }
  }

  console.log(`Successfully cleaned and sanitized tables for ${updatedCount} jobs in Supabase!`);
}

runClean();
