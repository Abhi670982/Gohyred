import StartupRadarClient from './startup-radar-client';
import { getPublicStartupsDataset } from '@/lib/startup-radar/service';

export const revalidate = 3600; // Cache the page for 1 hour

const FAQS = [
  {
    question: 'What is Delhi NCR Startup Radar?',
    answer: 'Delhi NCR Startup Radar is Gohyred’s interactive geospatial intelligence directory. It plots fast-growing, verified technology startups across Delhi, Gurugram, Noida, and Faridabad on an interactive map and grid, displaying live open positions, funding tiers, and direct career links.',
  },
  {
    question: 'Which companies are currently hiring in Delhi NCR?',
    answer: 'Startup Radar tracks verified startups actively recruiting for engineering, product, marketing, operations, and sales roles across DLF Cyber City, Sector 62 Noida, Okhla, and surrounding tech corridors. Toggle the "Hiring Now" filter to inspect companies with live vacancies.',
  },
  {
    question: 'How do I apply for jobs on Startup Radar?',
    answer: 'Click on any startup marker or card to view their profile, company background, headquarters coordinates, and live openings. All job openings link directly to the company’s official careers portal, allowing you to bypass third-party recruiters and apply straight to internal hiring teams.',
  },
  {
    question: 'How can founders list their startup on Delhi NCR Startup Radar?',
    answer: 'Founders and team members can submit their company via the "Submit Startup" button in the top navigation. Our editorial team verifies physical office presence, website domains, and career portals before publishing new startup pins on the map.',
  },
  {
    question: 'Is Delhi NCR Startup Radar free for job seekers?',
    answer: 'Yes, Delhi NCR Startup Radar is 100% free and open to all job seekers, engineers, founders, and tech professionals. You can browse the map, inspect company details, and apply for open roles without any subscription or paywall.',
  },
  {
    question: 'Are other cities like Bengaluru and Mumbai coming to Startup Radar?',
    answer: 'Yes! We are actively expanding Startup Radar to Bengaluru (Indiranagar, Koramangala, Whitefield), Mumbai, Hyderabad, and Pune. You can vote for your city using the "Suggest City" button on the map.',
  },
];

interface StartupRadarPageProps {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

export default async function StartupRadarPage({ searchParams }: StartupRadarPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const viewParam = typeof resolvedSearchParams.view === 'string' ? resolvedSearchParams.view : undefined;
  const initialViewMode = viewParam === 'grid' ? 'grid' : 'map';
  const startups = await getPublicStartupsDataset();

  // Structured Data (Schema.org ItemList + FAQPage)
  const itemListJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Delhi NCR Tech Startups Directory',
    description: 'Comprehensive directory of fast-growing technology startups across Gurugram, Noida, Delhi, and Faridabad.',
    numberOfItems: startups.length,
    itemListElement: startups.slice(0, 100).map((s, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: s.name,
      url: `https://www.gohyred.com/startup-radar/${s.slug}`,
      description: s.description || `${s.name} technology startup in ${s.city || s.area || 'Delhi NCR'}.`,
    })),
  };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(itemListJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      {/* Accessible Crawlable Index for Search Engines & Screen Readers (0px visual footprint) */}
      <div className="sr-only" aria-hidden="false">
        <h2>Delhi NCR Tech Startups Directory</h2>
        <p>Explore verified startups hiring across Delhi NCR, Gurugram, and Noida.</p>
        <nav aria-label="Startups Directory Links">
          <ul>
            {startups.map((s) => (
              <li key={s.id}>
                <a href={`/startup-radar/${s.slug}`}>
                  {s.name} - {s.city || s.area || 'Delhi NCR'}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {/* ─── Client Interactive Full-Screen Map & Grid Application ─────── */}
      <StartupRadarClient initialStartups={startups} initialViewMode={initialViewMode} />
    </>
  );
}
