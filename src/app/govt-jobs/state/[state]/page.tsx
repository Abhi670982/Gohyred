import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ArrowLeft, MapPin } from 'lucide-react';
import { isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';
import Script from 'next/script';

export const revalidate = 1800;

const STATE_INFO: Record<string, { name: string, introEn: string, introHi: string, keywords: string, searchTerms: string[] }> = {
  'uttar-pradesh': { name: 'Uttar Pradesh', introEn: 'Find the latest UP government jobs including UPPSC, UPSSSC, UP Police, and UP TET recruitment notifications and exam dates.', introHi: 'उत्तर प्रदेश सरकार की नवीनतम नौकरियां, UPPSC, UPSSSC, UP पुलिस और UP TET भर्ती की जानकारी प्राप्त करें।', keywords: 'UP Govt Jobs, UP Police Vacancy, UPPSC, UPSSSC', searchTerms: ['uttar pradesh', 'up'] },
  'up': { name: 'Uttar Pradesh', introEn: 'Find the latest UP government jobs including UPPSC, UPSSSC, UP Police, and UP TET recruitment notifications and exam dates.', introHi: 'उत्तर प्रदेश सरकार की नवीनतम नौकरियां, UPPSC, UPSSSC, UP पुलिस और UP TET भर्ती की जानकारी प्राप्त करें।', keywords: 'UP Govt Jobs, UP Police Vacancy, UPPSC, UPSSSC', searchTerms: ['uttar pradesh', 'up'] },
  'delhi': { name: 'Delhi', introEn: 'Stay updated with DSSSB, Delhi Police, and Delhi government recruitment exams. Apply online for teaching and administrative roles in Delhi.', introHi: 'DSSSB, दिल्ली पुलिस और दिल्ली सरकार की भर्ती परीक्षाओं से अपडेट रहें। शिक्षण और प्रशासनिक पदों के लिए आवेदन करें।', keywords: 'Delhi Govt Jobs, DSSSB, Delhi Police Recruitment', searchTerms: ['delhi'] },
  'bihar': { name: 'Bihar', introEn: 'Latest updates on BPSC, Bihar Police, and Bihar SSC recruitment. Apply for upcoming state government jobs and teacher vacancies in Bihar.', introHi: 'BPSC, बिहार पुलिस और बिहार SSC भर्ती पर नवीनतम अपडेट। बिहार में सरकारी नौकरी और शिक्षक रिक्तियों के लिए आवेदन करें।', keywords: 'Bihar Govt Jobs, BPSC, Bihar Police, Bihar SSC', searchTerms: ['bihar'] },
  'rajasthan': { name: 'Rajasthan', introEn: 'Rajasthan state jobs include RPSC, RSMSSB, and Rajasthan Police vacancies. Get updates on state level exams like REET and Patwari.', introHi: 'राजस्थान राज्य की नौकरियों में RPSC, RSMSSB और राजस्थान पुलिस की रिक्तियां शामिल हैं। REET और पटवारी जैसी परीक्षाओं के अपडेट पाएं।', keywords: 'Rajasthan Govt Jobs, RPSC, RSMSSB, Rajasthan Police', searchTerms: ['rajasthan'] },
  'madhya-pradesh': { name: 'Madhya Pradesh', introEn: 'Find MPPSC, MP PEB (Vyapam), and MP Police job alerts. Apply online for the latest government vacancies across Madhya Pradesh.', introHi: 'MPPSC, MP PEB (व्यापम) और MP पुलिस नौकरी अलर्ट पाएं। मध्य प्रदेश भर में नवीनतम सरकारी रिक्तियों के लिए ऑनलाइन आवेदन करें।', keywords: 'MP Govt Jobs, MPPSC, MP PEB, MP Police', searchTerms: ['madhya pradesh', 'mp'] },
  'mp': { name: 'Madhya Pradesh', introEn: 'Find MPPSC, MP PEB (Vyapam), and MP Police job alerts. Apply online for the latest government vacancies across Madhya Pradesh.', introHi: 'MPPSC, MP PEB (व्यापम) और MP पुलिस नौकरी अलर्ट पाएं। मध्य प्रदेश भर में नवीनतम सरकारी रिक्तियों के लिए ऑनलाइन आवेदन करें।', keywords: 'MP Govt Jobs, MPPSC, MP PEB, MP Police', searchTerms: ['madhya pradesh', 'mp'] },
  'haryana': { name: 'Haryana', introEn: 'Get HSSC, HPSC, and Haryana Police job notifications. Apply for official government opportunities in Haryana state departments.', introHi: 'HSSC, HPSC और हरियाणा पुलिस नौकरी की सूचनाएं प्राप्त करें। हरियाणा राज्य के विभागों में सरकारी अवसरों के लिए आवेदन करें।', keywords: 'Haryana Govt Jobs, HSSC, HPSC, Haryana Police', searchTerms: ['haryana'] },
  'maharashtra': { name: 'Maharashtra', introEn: 'Latest Maharashtra government job updates including MPSC, Maha Police, and Zilla Parishad recruitment. Stay updated with state level exams.', introHi: 'MPSC, महा पुलिस और जिला परिषद भर्ती सहित नवीनतम महाराष्ट्र सरकारी नौकरी अपडेट। राज्य स्तरीय परीक्षाओं से अपडेट रहें।', keywords: 'Maharashtra Govt Jobs, MPSC, Maha Police', searchTerms: ['maharashtra'] },
  'uttarakhand': { name: 'Uttarakhand', introEn: 'Find UKPSC, UKSSSC, and Uttarakhand Police job updates. Apply for official government vacancies across Uttarakhand state.', introHi: 'UKPSC, UKSSSC और उत्तराखंड पुलिस नौकरी अपडेट पाएं। उत्तराखंड में आधिकारिक सरकारी रिक्तियों के लिए आवेदन करें।', keywords: 'Uttarakhand Govt Jobs, UKPSC, UKSSSC', searchTerms: ['uttarakhand', 'uk'] },
  'jharkhand': { name: 'Jharkhand', introEn: 'Latest updates on JPSC and JSSC recruitment. Find state government job notifications and exam updates for Jharkhand.', introHi: 'JPSC और JSSC भर्ती पर नवीनतम अपडेट। झारखंड के लिए राज्य सरकार की नौकरी की सूचनाएं और परीक्षा अपडेट पाएं।', keywords: 'Jharkhand Govt Jobs, JPSC, JSSC', searchTerms: ['jharkhand'] },
  'punjab': { name: 'Punjab', introEn: 'Get PPSC, PSSSB, and Punjab Police job alerts. Apply online for government opportunities in Punjab state departments.', introHi: 'PPSC, PSSSB और पंजाब पुलिस नौकरी अलर्ट पाएं। पंजाब राज्य के विभागों में सरकारी अवसरों के लिए ऑनलाइन आवेदन करें।', keywords: 'Punjab Govt Jobs, PPSC, PSSSB, Punjab Police', searchTerms: ['punjab'] },
  'gujarat': { name: 'Gujarat', introEn: 'Find GPSC, GSSSB, and Gujarat Police job updates. Stay informed about the latest state government recruitment in Gujarat.', introHi: 'GPSC, GSSSB और गुजरात पुलिस नौकरी अपडेट पाएं। गुजरात में नवीनतम राज्य सरकार की भर्ती के बारे में सूचित रहें।', keywords: 'Gujarat Govt Jobs, GPSC, GSSSB', searchTerms: ['gujarat'] },
};

export function generateStaticParams() {
  return Object.keys(STATE_INFO).map((s) => ({ state: s }));
}

export async function generateMetadata({ params }: { params: Promise<{ state: string }> }): Promise<Metadata> {
  const { state } = await params;
  const slug = state.toLowerCase();
  const info = STATE_INFO[slug];
  if (!info) return {};

  const dataset = await getOrRebuildGovtJobsDataset();
  const activeCount = (dataset.allJobs || []).filter(item => {
    if (isGovtJobExpired(item)) return false;
    const itemTitle = item.title?.toLowerCase() || '';
    return info.searchTerms.some(term => itemTitle.includes(term));
  }).length;

  return {
    title: `${info.name} Government Jobs 2026 | Sarkari Naukri in ${info.name} | Gohyred`,
    description: info.introEn,
    keywords: info.keywords,
    alternates: {
      canonical: `https://www.gohyred.com/govt-jobs/state/${slug}`,
    },
    robots: {
      index: activeCount > 0,
      follow: true
    }
  };
}

export default async function GovtStateJobsPage({ params }: { params: Promise<{ state: string }> }) {
  const { state } = await params;
  const slug = state.toLowerCase();
  const info = STATE_INFO[slug];
  
  if (!info) {
    notFound();
  }

  const lang = 'en' as GovtJobsLang;

  const dataset = await getOrRebuildGovtJobsDataset();
  
  const activeItems = (dataset.allJobs || []).filter((item) => {
    if (isGovtJobExpired(item)) return false;
    const itemTitle = item.title?.toLowerCase() || '';
    return info.searchTerms.some(term => itemTitle.includes(term));
  });

  const breadcrumbsLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://www.gohyred.com"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Govt Jobs",
        "item": "https://www.gohyred.com/govt-jobs"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": `${info.name} Jobs`,
        "item": `https://www.gohyred.com/govt-jobs/state/${slug}`
      }
    ]
  };

  const safeJsonLdString = JSON.stringify(breadcrumbsLd).replace(/</g, '\\u003c');

  // Filter out redundant slugs for the "Explore Related" section
  const relatedSlugs = Object.keys(STATE_INFO).filter(s => s !== slug && !['up', 'mp'].includes(s));

  return (
    <div className="min-h-screen bg-background pb-20">
      <Script
        id="breadcrumb-jsonld"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLdString }}
      />
      <div className="bg-primary/5 py-10 md:py-12 border-b border-border/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          {/* Breadcrumbs visually */}
          <nav className="flex text-sm text-muted-foreground mb-4 space-x-2" aria-label="Breadcrumb">
            <Link href="/" className="hover:text-primary">Home</Link>
            <span>›</span>
            <Link href="/govt-jobs" className="hover:text-primary">Govt Jobs</Link>
            <span>›</span>
            <span className="text-foreground font-medium">{info.name}</span>
          </nav>

          <Link href="/govt-jobs">
            <Button variant="ghost" className="mb-4 -ml-3 text-muted-foreground hover:text-foreground cursor-pointer">
              <ArrowLeft className="w-4 h-4 mr-2" />
              {lang === 'hi' ? 'मुख्य पृष्ठ पर वापस जाएँ' : 'Back to Govt Jobs'}
            </Button>
          </Link>
          <div className="flex items-start gap-4">
            <div className="bg-emerald-500/10 p-3.5 rounded-2xl border border-emerald-500/20 shrink-0 mt-1">
              <MapPin className="w-8 h-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight">
                {info.name} Government Jobs
              </h1>
              <p className="text-sm md:text-base text-muted-foreground mt-3 leading-relaxed max-w-3xl">
                {lang === 'hi' ? info.introHi : info.introEn}
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center justify-between mb-6">
          <p className="text-sm font-medium text-muted-foreground">
            {lang === 'hi' 
              ? `कुल ${activeItems.length} सक्रिय नौकरियाँ उपलब्ध हैं` 
              : `Showing ${activeItems.length} active opportunities`}
          </p>
        </div>

        {activeItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {activeItems.map((job) => (
              <GovtJobCard 
                key={job.id} 
                job={job} 
                jobType="job"
                layout="grid"
                lang={lang}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-16 bg-card border border-border rounded-2xl p-8 max-w-2xl mx-auto">
            <MapPin className="w-12 h-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <h3 className="text-xl font-semibold text-foreground">
              {lang === 'hi' ? 'कोई सक्रिय नौकरी नहीं मिली' : `No Active Jobs Found in ${info.name}`}
            </h3>
            <p className="text-sm text-muted-foreground mt-2">
              {lang === 'hi' 
                ? 'इस राज्य में फिलहाल कोई सक्रिय भर्ती नहीं है। कृपया अन्य राज्यों में जांचें।' 
                : 'There are no active recruitment notifications for this state right now. Please explore other government jobs below.'}
            </p>
          </div>
        )}

        {/* Related States Links at bottom */}
        <div className="mt-16 pt-8 border-t border-border">
          <h2 className="text-lg font-bold text-foreground mb-4">
            {lang === 'hi' ? 'अन्य राज्यों की नौकरियां देखें' : 'Explore Jobs in Other States'}
          </h2>
          <div className="flex flex-wrap gap-3">
            {relatedSlugs.map((s) => (
              <Link key={s} href={`/govt-jobs/state/${s}`}>
                <span className="inline-flex items-center px-4 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors text-sm font-medium">
                  {STATE_INFO[s].name}
                </span>
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
