import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Landmark } from 'lucide-react';
import { isGovtJobExpired } from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';
import { getOrRebuildGovtJobsDataset } from '@/lib/govt-jobs-cache';
import Script from 'next/script';

export const revalidate = 1800;

const CATEGORY_INFO: Record<string, { name: string, introEn: string, introHi: string, keywords: string }> = {
  'ssc': { name: 'SSC', introEn: 'Staff Selection Commission (SSC) conducts national-level exams like CGL, CHSL, MTS, and GD Constable for various ministries and departments.', introHi: 'कर्मचारी चयन आयोग (SSC) विभिन्न मंत्रालयों के लिए CGL, CHSL, MTS आदि परीक्षा आयोजित करता है।', keywords: 'SSC CGL, SSC CHSL, SSC MTS' },
  'upsc': { name: 'UPSC', introEn: 'Union Public Service Commission (UPSC) is India\'s premier central recruiting agency for Civil Services, CDS, NDA, and other top-tier roles.', introHi: 'संघ लोक सेवा आयोग (UPSC) सिविल सेवा, NDA और CDS जैसे प्रतिष्ठित पदों पर भर्ती करता है।', keywords: 'UPSC IAS, UPSC NDA, UPSC CDS' },
  'railway': { name: 'Railway', introEn: 'Indian Railways offers widespread opportunities through RRB and RRC for NTPC, Group D, ALP, and Technical positions across the country.', introHi: 'भारतीय रेलवे RRB और RRC के माध्यम से NTPC, ग्रुप D, ALP जैसे पदों के लिए शानदार अवसर देता है।', keywords: 'RRB NTPC, Railway Group D, RRB ALP' },
  'bank': { name: 'Bank', introEn: 'Banking sector jobs include IBPS, SBI, and RBI recruitment for Probationary Officers (PO), Clerks, and Specialist Officers (SO).', introHi: 'बैंकिंग क्षेत्र में IBPS, SBI और RBI के तहत PO, क्लर्क और SO के पदों पर बंपर भर्तियां होती हैं।', keywords: 'Bank PO, IBPS Clerk, SBI PO' },
  'state-psc': { name: 'State PSC', introEn: 'State Public Service Commissions (PSC) conduct state-level civil services and administrative exams for various state government positions.', introHi: 'राज्य लोक सेवा आयोग (PSC) राज्य-स्तरीय प्रशासनिक और सिविल सेवा परीक्षा आयोजित करते हैं।', keywords: 'State PSC, PCS exam, State Civil Services' },
  'defence': { name: 'Defence', introEn: 'Join the Indian Army, Navy, or Air Force. Find latest defence recruitment like Agniveer, AFCAT, Coast Guard, and paramilitary forces.', introHi: 'भारतीय सेना, नौसेना या वायु सेना में शामिल हों। अग्निवीर, AFCAT और अन्य रक्षा भर्तियों की जानकारी पाएं।', keywords: 'Indian Army, Agniveer, Indian Navy, AFCAT' },
  'teaching': { name: 'Teaching', introEn: 'Latest teacher eligibility tests (TET, CTET) and recruitment for TGT, PGT, and PRT posts in state and central government schools.', introHi: 'TET, CTET और सरकारी स्कूलों में TGT, PGT, PRT शिक्षक भर्ती के नवीनतम अपडेट यहाँ देखें।', keywords: 'CTET, UPTET, TGT PGT, Teacher Jobs' },
  'admit-card': { name: 'Admit Card', introEn: 'Download the latest admit cards, hall tickets, and call letters for upcoming government job exams and recruitment tests.', introHi: 'आगामी सरकारी नौकरी परीक्षाओं और भर्ती के लिए नवीनतम एडमिट कार्ड और हॉल टिकट डाउनलोड करें।', keywords: 'Sarkari Admit Card, Hall Ticket Download' },
  'admission': { name: 'Admission', introEn: 'Get updates on entrance exams and admission forms for universities, colleges, and professional courses across India.', introHi: 'भारत भर के विश्वविद्यालयों और कॉलेजों में प्रवेश परीक्षा और एडमिशन फॉर्म के अपडेट प्राप्त करें।', keywords: 'College Admission, Entrance Exam Form' }
};

export function generateStaticParams() {
  return Object.keys(CATEGORY_INFO).map((c) => ({ category: c }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params;
  const slug = category.toLowerCase();
  const info = CATEGORY_INFO[slug];
  if (!info) return {};

  const dataset = await getOrRebuildGovtJobsDataset();
  const activeCount = (dataset.allJobs || []).filter(item => !isGovtJobExpired(item) && item.title?.toLowerCase().includes(slug)).length;

  return {
    title: `${info.name} Recruitment 2026 | Apply Online for ${info.name} Jobs | Gohyred`,
    description: info.introEn,
    keywords: `${info.name} recruitment, ${info.name} exam date, ${info.keywords}, ${info.name} jobs`,
    alternates: {
      canonical: `https://www.gohyred.com/govt-jobs/category/${slug}`,
    },
    robots: {
      index: activeCount > 0,
      follow: true
    }
  };
}

export default async function GovtCategoryJobsPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  const slug = category.toLowerCase();
  const info = CATEGORY_INFO[slug];
  
  if (!info) {
    notFound();
  }

  const lang = 'en' as GovtJobsLang;

  const dataset = await getOrRebuildGovtJobsDataset();
  
  const activeItems = (dataset.allJobs || []).filter((item) => {
    if (isGovtJobExpired(item)) return false;
    // Basic fallback matching logic based on title (or specific category tags if they existed)
    return item.title?.toLowerCase().includes(slug);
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
        "item": `https://www.gohyred.com/govt-jobs/category/${slug}`
      }
    ]
  };

  const safeJsonLdString = JSON.stringify(breadcrumbsLd).replace(/</g, '\\u003c');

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
            <div className="bg-orange-500/10 p-3.5 rounded-2xl border border-orange-500/20 shrink-0 mt-1">
              <Landmark className="w-8 h-8 text-orange-600 dark:text-orange-400" />
            </div>
            <div>
              <h1 className="text-3xl md:text-4xl font-extrabold text-foreground tracking-tight">
                {info.name} Jobs & Recruitment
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
            <Landmark className="w-12 h-12 mx-auto text-muted-foreground mb-4 opacity-50" />
            <h3 className="text-xl font-semibold text-foreground">
              {lang === 'hi' ? 'कोई सक्रिय नौकरी नहीं मिली' : `No Active ${info.name} Jobs Found`}
            </h3>
            <p className="text-sm text-muted-foreground mt-2">
              {lang === 'hi' 
                ? 'इस श्रेणी में फिलहाल कोई सक्रिय भर्ती नहीं है। कृपया अन्य श्रेणियों में जांचें।' 
                : 'There are no active recruitment notifications for this category right now. Please explore other government jobs below.'}
            </p>
          </div>
        )}

        {/* Related Categories Links at bottom */}
        <div className="mt-16 pt-8 border-t border-border">
          <h2 className="text-lg font-bold text-foreground mb-4">
            {lang === 'hi' ? 'संबंधित श्रेणियां देखें' : 'Explore Related Categories'}
          </h2>
          <div className="flex flex-wrap gap-3">
            {Object.keys(CATEGORY_INFO).filter(c => c !== slug).map((c) => (
              <Link key={c} href={`/govt-jobs/category/${c}`}>
                <span className="inline-flex items-center px-4 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 transition-colors text-sm font-medium">
                  {CATEGORY_INFO[c].name} Jobs
                </span>
              </Link>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
