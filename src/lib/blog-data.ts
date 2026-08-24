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
];

export function getBlogPost(slug: string): BlogPost | undefined {
  return BLOG_POSTS.find((post) => post.slug === slug || post.id === slug);
}
