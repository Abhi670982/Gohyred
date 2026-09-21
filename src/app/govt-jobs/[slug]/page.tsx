import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { govPublicClient } from '@/lib/supabase-gov/public';
import { Building2, Calendar, Users, ExternalLink, ArrowLeft, ShieldCheck, Share2 } from 'lucide-react';
import { format } from 'date-fns';
import { getRedisClient } from '@/lib/redis';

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
    // Replace remaining references
    s = s.replace(/SarkariResult\.com/gi, 'Gohyred.com');
    s = s.replace(/Sarkari Result/gi, 'Gohyred');
    s = s.replace(/SarkariResult/gi, 'Gohyred');
    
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
      const safeOrgName = data.organization_name === 'Sarkari Result' ? 'Gohyred' : data.organization_name;
      return {
        title: `${data.title} | ${safeOrgName} | Gohyred Govt Jobs`,
        description: `Official government job notification for ${data.title} at ${safeOrgName}.`,
      };
    }
  }

  const { data } = await govPublicClient
    .from('job_postings')
    .select('title, organization_name')
    .eq('id', slug)
    .single();

  if (!data) return { title: 'Job Not Found | Gohyred' };

  const safeOrgName = data.organization_name === 'Sarkari Result' ? 'Gohyred' : data.organization_name;

  if (redis) {
    await redis.set(cacheKey, JSON.stringify(data), "EX", 86400); // cache for 24h
  }

  return {
    title: `${data.title} | ${safeOrgName} | Gohyred Govt Jobs`,
    description: `Official government job notification for ${data.title} at ${safeOrgName}.`,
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
    const { data, error } = await govPublicClient
      .from('job_postings')
      .select('*')
      .eq('id', slug)
      .single();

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
                {safeJob.application_start && (
                  <div className="flex items-center bg-background/60 backdrop-blur-sm px-3 py-1.5 rounded-full ring-1 ring-border shadow-sm">
                    <Calendar className="w-4 h-4 mr-2 text-primary" />
                    Starts: <span className="text-foreground font-semibold ml-1">{format(new Date(safeJob.application_start), 'MMM d, yyyy')}</span>
                  </div>
                )}
                {safeJob.application_end && (
                  <div className="flex items-center bg-background/60 backdrop-blur-sm px-3 py-1.5 rounded-full ring-1 ring-border shadow-sm">
                    <Calendar className="w-4 h-4 mr-2 text-destructive" />
                    Ends: <span className="text-foreground font-semibold ml-1">{format(new Date(safeJob.application_end), 'MMM d, yyyy')}</span>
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

              {safeJob.extracted_json && (safeJob.extracted_json as any).vacancy_table && (safeJob.extracted_json as any).vacancy_table.length > 0 && (
                <div className="mb-8 bg-card border rounded-2xl p-6 shadow-sm overflow-x-auto">
                  <h3 className="m-0 mb-4 text-lg font-bold">Vacancy Details</h3>
                  <div className="w-full overflow-x-auto pb-4">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-primary/5 text-primary whitespace-nowrap">
                        <tr>
                          {((safeJob.extracted_json as any).vacancy_table[0] as string[]).map((col: string, i: number) => (
                            <th key={i} className="px-4 py-3 font-semibold rounded-t-lg">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {((safeJob.extracted_json as any).vacancy_table as string[][]).slice(1).map((row, i) => (
                          <tr key={i} className="hover:bg-muted/30 transition-colors">
                            {row.map((cell, j) => (
                              <td key={j} className="px-4 py-3 min-w-[200px] align-top leading-relaxed">{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {safeJob.extracted_json && (safeJob.extracted_json as any).category_table && (safeJob.extracted_json as any).category_table.length > 0 && (
                <div className="mb-8 bg-card border rounded-2xl p-6 shadow-sm overflow-x-auto">
                  <h3 className="m-0 mb-4 text-lg font-bold">Category Wise Vacancy Details</h3>
                  <div className="w-full overflow-x-auto pb-4">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-primary/5 text-primary whitespace-nowrap">
                        <tr>
                          {((safeJob.extracted_json as any).category_table[0] as string[]).map((col: string, i: number) => (
                            <th key={i} className="px-4 py-3 font-semibold rounded-t-lg">{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {((safeJob.extracted_json as any).category_table as string[][]).slice(1).map((row, i) => (
                          <tr key={i} className="hover:bg-muted/30 transition-colors">
                            {row.map((cell, j) => (
                              <td key={j} className="px-4 py-3 min-w-[200px] align-top leading-relaxed">{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {safeJob.extracted_json && Array.isArray((safeJob.extracted_json as any).extra_tables) && ((safeJob.extracted_json as any).extra_tables).map((tableData: any, index: number) => (
                <div key={index} className="mb-8 bg-card border rounded-2xl p-6 shadow-sm overflow-x-auto">
                  {tableData.title && <h3 className="m-0 mb-4 text-lg font-bold text-primary">{tableData.title}</h3>}
                  <div className="w-full overflow-x-auto pb-4">
                    <table className="w-full text-sm text-left">
                      <tbody className="divide-y divide-border/50">
                        {tableData.data.map((row: string[], i: number) => (
                          <tr key={i} className={`${i === 0 ? 'bg-primary/5 font-semibold text-primary' : 'hover:bg-muted/30'} transition-colors`}>
                            {row.map((cell: string, j: number) => (
                              <td key={j} className="px-4 py-3 min-w-[200px] align-top leading-relaxed whitespace-pre-wrap">{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              <h3 className="mb-4">Important Links</h3>
              <p className="text-muted-foreground text-sm">To proceed with your application or to read the detailed PDF notification, please use the verified links below.</p>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row flex-wrap gap-4">
              {safeJob.extracted_json && Array.isArray((safeJob.extracted_json as any).important_links) && (safeJob.extracted_json as any).important_links.length > 0 ? (
                ((safeJob.extracted_json as any).important_links).map((link: any, i: number) => {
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
                  )
                })
              ) : (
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
