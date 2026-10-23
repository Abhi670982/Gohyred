export interface BlogPost {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  category: string;
  readTime: string;
  date: string;
  author: {
    name: string;
    role: string;
    avatar: string;
  };
  metaTitle: string;
  metaDescription: string;
}

export const BLOG_POSTS: BlogPost[] = [
  {
    id: 'free-vs-pro-pricing-guide',
    slug: 'free-vs-pro-pricing-guide',
    title: 'Gohyred Free vs Pro: Which Plan Is Right for Your Job Search?',
    subtitle: 'A comprehensive side-by-side guide comparing Gohyred Free, Pro Monthly, and Pro Yearly to help you choose the best plan for your career goals.',
    excerpt: 'Discover whether Gohyred Free, Pro Monthly, or Pro Yearly fits your job hunt. Compare daily Job Openings, unlimited Job Searches, Match My Skills, ATS Score, and Resume Analysis limits.',
    category: 'Pricing & Plans',
    readTime: '5 min read',
    date: 'August 24, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Product & Pricing Strategy',
      avatar: 'GT',
    },
    metaTitle: 'Gohyred Free vs Pro: Which Plan Is Right for Your Job Search?',
    metaDescription: 'Compare Gohyred Free, Pro Monthly, and Pro Yearly plans. Find the best plan for your job search based on daily Job Openings, Match My Skills, Resume Analysis, and ATS Score limits.',
  },
  {
    id: 'one-search-every-opportunity',
    slug: 'one-search-every-opportunity',
    title: 'One Search, Every Opportunity: The Smarter Way to Job Hunt with Gohyred',
    subtitle: 'Replacing the exhausting multi-tab rotation with an integrated AI-powered system.',
    excerpt: "Discover why job seekers are abandoning traditional multi-tab browsing for Gohyred's unified search engine, featuring automated resume parsing, live compatibility scoring, and direct pipeline analytics.",
    category: 'Career Strategy',
    readTime: '6 min read',
    date: 'June 8, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Product & Engineering',
      avatar: 'GT',
    },
    metaTitle: 'One Search, Every Opportunity | Gohyred Blog',
    metaDescription: 'Learn how Gohyred unifies job searches from LinkedIn, Indeed, Wellfound, ZipRecruiter, and company career pages with AI resume parsing.',
  },
  {
    id: 'gohyred-vs-linkedin-naukri-indeed-internshala',
    slug: 'gohyred-vs-linkedin-naukri-indeed-internshala',
    title: 'Gohyred vs. LinkedIn, Naukri, Indeed & Internshala: Which One Actually Gets You Hired?',
    subtitle: 'A practical, no-fluff comparison of India\'s most-used job platforms — and why "one search" is starting to beat "ten tabs."',
    excerpt: 'This post breaks down how the major job portals actually compare on discovery, matching, resume optimization, and tracking — and where Gohyred fits into that picture.',
    category: 'Career Strategy',
    readTime: '7 min read',
    date: 'September 1, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Product & Engineering',
      avatar: 'GT',
    },
    metaTitle: 'Gohyred vs. LinkedIn, Naukri, Indeed & Internshala',
    metaDescription: 'A practical comparison of major job portals in India and how Gohyred\'s AI-first aggregator model works.',
  },
  {
    id: 'delhi-startup-map',
    slug: 'delhi-startup-map',
    title: 'Delhi Startup Map: Explore Startups, Jobs & Opportunities with Gohyred Startup Radar',
    subtitle: 'A geographic way to discover Delhi NCR startups — and the opportunities behind them — without endless job-list scrolling.',
    excerpt: "Explore the Delhi Startup Map with Gohyred Startup Radar. Discover startups across Delhi NCR, see who is hiring, and find startup jobs and internships in a new way.",
    category: 'Product',
    readTime: '7 min read',
    date: 'September 12, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Product & Engineering',
      avatar: 'GT',
    },
    // Rendered title becomes `${metaTitle} | Gohyred` via the [slug] metadata template.
    metaTitle: 'Delhi Startup Map | Explore Startups & Jobs',
    metaDescription: 'Explore the Delhi Startup Map with Gohyred Startup Radar. Discover startups across Delhi NCR and find startup jobs and internships in a new way.',
  },
  {
    id: 'top-5-best-job-portals-in-india-2026',
    slug: 'top-5-best-job-portals-in-india-2026',
    title: 'Top 5 Best Job Portals in India (2026): Find Your Dream Job Faster',
    subtitle: 'Discover the top 5 best job portals in India for 2026. See why Gohyred ranks #1 and how to land your dream job faster.',
    excerpt: 'Finding the right job today isn\'t about sending your resume everywhere. It\'s about applying on the right platform. We short-listed the top 5 job portals worth your attention.',
    category: 'Career Strategy',
    readTime: '6 min read',
    date: 'October 5, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Career Insights',
      avatar: 'GT',
    },
    metaTitle: 'Top 5 Best Job Portals in India (2026) | Gohyred',
    metaDescription: 'Looking for a job? Discover the top 5 best job portals in India for 2026. See why Gohyred ranks #1 and how to land your dream job faster.',
  },
  {
    id: 'government-jobs-2026-complete-guide',
    slug: 'government-jobs-2026-complete-guide',
    title: 'Government Jobs 2026: How to Find, Apply and Get Selected (Complete Guide)',
    subtitle: 'A complete guide to navigating government jobs in India — from types of jobs and eligibility to step-by-step applications and smart preparation strategies.',
    excerpt: 'Everything you need to know about getting a government job in 2026. Discover the types of Sarkari Naukri, how to apply correctly, avoid common mistakes, and track latest notifications on Gohyred.',
    category: 'Career Strategy',
    readTime: '8 min read',
    date: 'October 5, 2026',
    author: {
      name: 'Gohyred Team',
      role: 'Career Insights',
      avatar: 'GT',
    },
    metaTitle: 'Government Jobs 2026: Complete Guide to Apply & Get Selected | Gohyred',
    metaDescription: 'Looking for a sarkari naukri? Learn types of government jobs, eligibility, how to apply step by step, preparation tips and latest notifications on Gohyred.',
  },
];

/**
 * FAQ content for the Delhi Startup Map article.
 * Single source of truth: rendered visibly inside the article AND used to
 * generate FAQPage JSON-LD, so the schema always matches the visible content.
 */
export const DELHI_STARTUP_MAP_FAQS: { question: string; answer: string }[] = [
  {
    question: 'What is the Delhi Startup Map?',
    answer: "The Delhi Startup Map is how we describe the geographic view inside Gohyred Startup Radar — an interactive map of Delhi NCR where startups are plotted at their actual locations, so you can explore the local startup ecosystem visually instead of scrolling through job listings.",
  },
  {
    question: 'What is Gohyred Startup Radar?',
    answer: "Startup Radar is Gohyred's interactive way to discover startups across Delhi NCR. You can explore startups on a map or in a grid, filter by area, search by name or sector, open a startup's profile, and browse its open positions alongside details like sector, funding stage, and team size.",
  },
  {
    question: 'Can I find startup jobs in Delhi NCR?',
    answer: "Yes. Startups on the Radar show their current open positions, which are drawn from Gohyred's aggregated job feed. When a startup has no active openings, its profile still helps you learn about the company for future opportunities.",
  },
  {
    question: 'Can I explore startups near me?',
    answer: "Startup Radar covers Delhi NCR — Delhi, Gurugram, Noida, Ghaziabad, and Faridabad. It doesn't auto-detect your location; you explore the map yourself, zoom into the parts of the city you care about, and use the area filter to focus on a specific part of the region.",
  },
  {
    question: 'How does Startup Radar help job seekers?',
    answer: "Instead of starting from a job title, you start from companies and locations. You see which startups exist around you, which ones are hiring right now, and what kind of roles they offer — a wider view of the ecosystem that keyword search alone can't give you.",
  },
  {
    question: 'What types of opportunities can I discover on Gohyred?',
    answer: "Gohyred aggregates job openings from multiple platforms and direct company career pages into one feed. On Startup Radar, those openings appear on startup profiles as full-time roles, internships, part-time, contract, and freelance positions, each showing its source so you know where it came from.",
  },
  {
    question: 'Is Gohyred only for technology jobs?',
    answer: "No. Many startups on the Radar work in technology-adjacent spaces like AI, SaaS, FinTech, EdTech, and HealthTech, but the jobs they post span technical and non-technical functions. Gohyred's wider job search isn't restricted to any single industry either.",
  },
  {
    question: 'How can I access Gohyred Startup Radar?',
    answer: "Open gohyred.com and choose Startup Radar from the navigation, or go directly to gohyred.com/startup-radar. You can explore the map and startup profiles right away, and sign in when you want to apply to a role or save a startup to follow its hiring activity.",
  },
];

export function getBlogPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug || post.id === slug);
}
