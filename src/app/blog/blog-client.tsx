'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Calendar,
  Clock,
  Link2,
  Check,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  BookOpen,
  Search,
  Share2,
  Sparkles,
  Zap,
  Target,
  FileText,
  BarChart3,
  SlidersHorizontal,
  Layers,
  HelpCircle,
  TrendingUp,
  Bookmark,
  CheckCircle2,
} from 'lucide-react';
import { BLOG_POSTS, getBlogPost, BlogPost, DELHI_STARTUP_MAP_FAQS } from '@/lib/blog-data';

const LinkedinIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
    <rect width="4" height="12" x="2" y="9" />
    <circle cx="4" cy="4" r="2" />
  </svg>
);

const TwitterIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M22 4s-.7 2.1-2 3.4c1.6 10-9.4 17.3-18 11.6 2.2.1 4.4-.6 6-2C3 15.5.5 9.6 3 5c2.2 2.6 5.6 4.1 9 4-.9-4.2 4-6.6 7-3.8 1.1 0 3-1.2 3-1.2z" />
  </svg>
);

interface BlogClientProps {
  initialPostId?: string;
}

export default function BlogClient({ initialPostId }: BlogClientProps) {
  const { isSignedIn } = useAuth();
  const [selectedPostId, setSelectedPostId] = useState<string | null>(initialPostId || null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Keep selectedPostId in sync when initialPostId prop changes
  useEffect(() => {
    if (initialPostId) {
      setSelectedPostId(initialPostId);
    }
  }, [initialPostId]);

  // Checklist State for Getting Started
  const [checklist, setChecklist] = useState([
    { id: 1, text: "Upload your resume and let AI generate your profile baseline.", checked: false },
    { id: 2, text: 'Review top compatibility matches and inspect missing skill gaps.', checked: false },
    { id: 3, text: 'Save high-priority roles to your pipeline before applying.', checked: false },
    { id: 4, text: 'Run the ATS keyword optimizer before submitting tailored applications.', checked: false },
    { id: 5, text: 'Review weekly search trends on your dashboard to optimize role targeting.', checked: false },
  ]);

  const toggleCheck = (id: number) => {
    setChecklist(
      checklist.map((item) =>
        item.id === id ? { ...item, checked: !item.checked } : item
      )
    );
  };

  // Scroll Progress Tracker (Only when article is open)
  useEffect(() => {
    if (!selectedPostId) {
      setScrollProgress(0);
      return;
    }
    const handleScroll = () => {
      const totalScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (totalScroll > 0) {
        setScrollProgress((window.scrollY / totalScroll) * 100);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [selectedPostId]);

  // Copy Link Handler
  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const currentPost = selectedPostId ? getBlogPost(selectedPostId) : undefined;

  // Filter blog posts on listing page
  const categories = ['All', 'Pricing & Plans', 'Career Strategy', 'Product'];
  const filteredPosts = BLOG_POSTS.filter((post) => {
    const matchesCategory = selectedCategory === 'All' || post.category === selectedCategory;
    const matchesSearch =
      searchQuery.trim() === '' ||
      post.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.excerpt.toLowerCase().includes(searchQuery.toLowerCase()) ||
      post.category.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  // ──────────────────────────────────────────────────────────
  // RENDER POST ARTICLE VIEW
  // ──────────────────────────────────────────────────────────
  if (selectedPostId && currentPost) {
    const isPricingPost = selectedPostId === 'free-vs-pro-pricing-guide';
    const isComparisonPost = selectedPostId === 'gohyred-vs-linkedin-naukri-indeed-internshala';
    const isRadarPost = selectedPostId === 'delhi-startup-map';
    const isTopJobPortalsPost = selectedPostId === 'top-5-best-job-portals-in-india-2026';
    const isGovtJobsPost = selectedPostId === 'government-jobs-2026-complete-guide';

    return (
      <div className="min-h-screen pt-12 pb-24 bg-background relative selection:bg-primary/20">
        {/* Scroll Progress Bar */}
        <div
          className="fixed top-0 left-0 h-1 bg-gradient-to-r from-primary to-purple-500 z-50 transition-all duration-100 ease-out"
          style={{ width: `${scrollProgress}%` }}
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Top Breadcrumbs & Back Navigation */}
          <nav aria-label="Breadcrumb" className="mb-8 flex items-center justify-between">
            <Link
              href="/blog"
              onClick={(e) => {
                if (!initialPostId) {
                  e.preventDefault();
                  setSelectedPostId(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors group cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 rotate-180 group-hover:-translate-x-1 transition-transform" />
              <span>Back to all articles</span>
            </Link>

            <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
              <span>{isTopJobPortalsPost ? 'Updated' : 'Published'} {currentPost.date}</span>
              <span>•</span>
              <span>{currentPost.readTime}</span>
            </div>
          </nav>

          {/* ARTICLE HEADER */}
          <header className="mb-10 max-w-4xl pb-8 border-b border-border">
            <div className="flex flex-wrap items-center gap-3 mb-4">
              <Badge variant="pill" className="px-3.5 py-1 text-xs font-semibold uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
                {currentPost.category}
              </Badge>
              <span className="text-xs text-muted-foreground flex items-center gap-1 sm:hidden">
                <Clock className="w-3.5 h-3.5" />
                {currentPost.readTime}
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground leading-[1.15] mb-5">
              {currentPost.title}
            </h1>

            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              {currentPost.subtitle}
            </p>
          </header>

          {/* TWO COLUMN GRID ON DESKTOP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Article Body (takes 8 cols) */}
            <article className="lg:col-span-8 space-y-8 text-foreground/90 text-base sm:text-[17px] leading-relaxed">
              {isPricingPost ? (
                <>
                  {/* INTRODUCTION */}
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      Every job seeker approaches their search with different goals, timelines, and daily application habits. A student or fresher looking for an entry-level opening might only check listings a couple of times a week. Conversely, an active candidate submitting applications daily needs maximum view limits and AI tools like <strong className="text-foreground">Resume Analysis</strong> and <strong className="text-foreground">ATS Score</strong> evaluations to stay competitive.
                    </p>
                    <p>
                      At Gohyred, we designed our subscription tiers to align with these varying intensity levels. Whether you are comfortably exploring opportunities at zero cost or want unlimited job searches and advanced AI capabilities, there is a plan built for your needs.
                    </p>
                    <p>
                      In this guide, we break down the exact features, quotas, and limits across <strong className="text-foreground">Free</strong>, <strong className="text-foreground">Pro Monthly</strong>, and <strong className="text-foreground">Pro Yearly</strong> so you can make an informed decision and pick the best plan for your job search.
                    </p>
                  </div>

                  {/* QUICK PLAN COMPARISON SECTION */}
                  <section className="pt-8 border-t border-border space-y-5">
                    <div className="space-y-2">
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Quick Plan Comparison
                      </h2>
                      <p className="text-muted-foreground text-sm sm:text-base">
                        Here is a clean, side-by-side overview of feature limits across all three Gohyred plans:
                      </p>
                    </div>

                    {/* Comparison Table */}
                    <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm my-6">
                      <div className="overflow-x-auto scrollbar-thin">
                        <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[540px]">
                          <thead>
                            <tr className="border-b border-border bg-muted/50 text-foreground font-bold uppercase text-[11px] tracking-wider">
                              <th className="py-3 px-4 font-extrabold">Feature</th>
                              <th className="py-3 px-4 font-extrabold">Free (₹0)</th>
                              <th className="py-3 px-4 font-extrabold text-primary">Pro Monthly (₹99/mo)</th>
                              <th className="py-3 px-4 font-extrabold text-primary">Pro Yearly (₹999/yr)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-muted-foreground">
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Job Openings Accessed</td>
                              <td className="py-3.5 px-4">50 per day</td>
                              <td className="py-3.5 px-4 text-primary font-bold">200 per day</td>
                              <td className="py-3.5 px-4 text-primary font-bold">250 per day</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Job Searches</td>
                              <td className="py-3.5 px-4">2 per day</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Match My Skills</td>
                              <td className="py-3.5 px-4">2 per day</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Resume Uploads</td>
                              <td className="py-3.5 px-4">2 per day</td>
                              <td className="py-3.5 px-4">5 per day</td>
                              <td className="py-3.5 px-4 text-primary font-bold">7 per day</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Resume Analysis</td>
                              <td className="py-3.5 px-4 text-muted-foreground/60">— Not included</td>
                              <td className="py-3.5 px-4 text-foreground font-semibold">3 per week</td>
                              <td className="py-3.5 px-4 text-primary font-bold">5 per week</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">ATS Score</td>
                              <td className="py-3.5 px-4 text-muted-foreground/60">— Not included</td>
                              <td className="py-3.5 px-4 text-foreground font-semibold">3 per week</td>
                              <td className="py-3.5 px-4 text-primary font-bold">5 per week</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Saved Jobs</td>
                              <td className="py-3.5 px-4">20 total</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                              <td className="py-3.5 px-4 text-emerald-600 dark:text-emerald-400 font-bold">Unlimited</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE FREE */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Who Should Choose the Free Plan?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      The <strong className="text-foreground">Free</strong> plan is suitable for users who are exploring Gohyred or searching for jobs occasionally. If you are passively checking new openings or only applying to a few positions per month, Free gives you full access to core search features with zero financial obligation.
                    </p>

                    <div className="p-5 sm:p-6 rounded-2xl border border-border bg-card shadow-sm space-y-3">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs font-bold uppercase tracking-wider">
                          Free Plan Overview (₹0 forever)
                        </Badge>
                      </div>
                      <ul className="space-y-2.5 text-sm text-foreground/85 pt-1">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">50 Job Openings accessed per day</strong> to browse newly aggregated postings.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">2 Job Searches per day</strong> to run targeted keyword queries.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">2 Match My Skills uses per day</strong> to test job compatibility.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">2 Resume Uploads per day</strong> &amp; up to <strong className="text-foreground">20 Saved Jobs</strong> in your pipeline.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE PRO MONTHLY */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Who Should Choose Pro Monthly?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      The <strong className="text-foreground">Pro Monthly</strong> plan (₹99/month + additional charges) is built for active job seekers who want higher daily limits, unlimited searches, unlimited Match My Skills, enhanced view quotas, and AI features. If you are currently submitting applications regularly, Pro Monthly gives you the bandwidth and tools to move fast without long-term contracts.
                    </p>

                    <div className="p-5 sm:p-6 rounded-2xl border border-primary/30 bg-primary/[0.03] dark:bg-primary/[0.06] shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="pill" className="text-xs font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
                          Pro Monthly Overview (₹99/month + charges)
                        </Badge>
                      </div>
                      <ul className="space-y-2.5 text-sm text-foreground/85 pt-1">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">200 Job Openings accessed per day</strong> for broad market coverage.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Unlimited Job Searches</strong> &amp; <strong className="text-foreground">Unlimited Match My Skills</strong>.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">3 Resume Analysis reports per week</strong> with AI skill extraction.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">3 ATS Score evaluations per week</strong> to optimize resume keywords.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">5 Resume Uploads per day</strong> &amp; <strong className="text-foreground">Unlimited Saved Jobs</strong>.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE PRO YEARLY */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Who Should Choose Pro Yearly?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      The <strong className="text-foreground">Pro Yearly</strong> plan (₹999/year + additional charges) is the <strong className="text-foreground">best-value option</strong> for candidates who expect to use Gohyred consistently over a longer period. If you are continuously tracking high-growth roles, looking for contract projects, or advancing your career throughout the year, Pro Yearly delivers the highest available quotas and maximum annual savings.
                    </p>

                    <div className="p-5 sm:p-6 rounded-2xl border border-primary/40 bg-gradient-to-br from-primary/[0.08] via-card to-card dark:from-primary/[0.12] dark:via-card dark:to-card shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <Badge variant="pill" className="text-xs font-bold uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
                          Pro Yearly Overview (₹999/year + charges)
                        </Badge>
                        <span className="text-[11px] font-extrabold uppercase text-emerald-600 dark:text-emerald-400 tracking-wider">
                          Best Value
                        </span>
                      </div>
                      <ul className="space-y-2.5 text-sm text-foreground/85 pt-1">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">250 Job Openings accessed per day</strong> for maximum market visibility.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Unlimited Job Searches</strong> &amp; <strong className="text-foreground">Unlimited Match My Skills</strong>.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">5 Resume Analysis reports per week</strong> &amp; <strong className="text-foreground">5 ATS Scores per week</strong>.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">7 Resume Uploads per day</strong> &amp; <strong className="text-foreground">Unlimited Saved Jobs</strong>.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* FREE VS PRO: WHAT CHANGES */}
                  <section className="pt-8 border-t border-border space-y-5">
                    <div className="space-y-2">
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Free vs Pro: What Changes?
                      </h2>
                      <p className="text-muted-foreground leading-relaxed">
                        When you upgrade from Free to Pro, you unlock major enhancements across seven primary feature areas:
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">1. Expanded Job Openings Access</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Free caps daily viewing at 50 postings. Pro Monthly expands access to 200 per day, and Pro Yearly expands it to 250 per day so you never miss fresh listings.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <Search className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">2. Unlimited Job Searches</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Remove the 2 per day search limit on Free. Run unlimited queries across titles, locations, and skills as often as needed.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">3. Unlimited Match My Skills</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Free limits skill matching to 2 per day. Pro offers unlimited compatibility evaluations against any job posting in real time.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">4. Higher Resume Upload Limits</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Increase daily resume uploads from 2/day on Free to 5/day on Pro Monthly and 7/day on Pro Yearly for multi-version tailoring.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <Zap className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">5. In-Depth Resume Analysis</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Not included on Free. Pro Monthly includes 3 Resume Analysis reports per week, and Pro Yearly includes 5 per week.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors">
                        <div className="flex items-center gap-2">
                          <BarChart3 className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">6. Real-Time ATS Score</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Not included on Free. Pro Monthly includes 3 ATS Score evaluations per week, and Pro Yearly includes 5 per week to optimize resume keywords.
                        </p>
                      </div>

                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs space-y-1.5 hover:border-border/80 transition-colors sm:col-span-2">
                        <div className="flex items-center gap-2">
                          <Bookmark className="w-4 h-4 text-primary shrink-0" />
                          <h3 className="font-bold text-foreground text-sm sm:text-base">7. Unlimited Saved Jobs &amp; Organization</h3>
                        </div>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                          Free limits saved roles to 20 total. Pro provides unlimited saved jobs so you can organize your full pipeline from discovery to application.
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* RECOMMENDATION SUMMARY */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Which Gohyred Plan Should You Choose?
                    </h2>
                    <div className="space-y-3 text-sm sm:text-base text-muted-foreground leading-relaxed">
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <p>
                          <strong className="text-foreground">• Choose Free</strong> if you are exploring Gohyred or have occasional job-search needs with low application volume.
                        </p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <p>
                          <strong className="text-foreground">• Choose Pro Monthly</strong> if you are actively searching and want more flexibility, higher daily limits, and AI tools on a month-to-month basis.
                        </p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <p>
                          <strong className="text-foreground">• Choose Pro Yearly</strong> if you expect to use Gohyred consistently over a longer period and want the highest available limits at the best annual value.
                        </p>
                      </div>
                    </div>
                  </section>
                </>
              ) : isComparisonPost ? (
                <>
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      If you're job hunting right now, chances are your browser looks something like this: a LinkedIn tab, a Naukri tab, an Indeed tab, maybe Internshala or Glassdoor for good measure — and five versions of the same resume saved across your desktop, each tweaked "just a little" for a different application.
                    </p>
                    <p>
                      It works. Sort of. But it's slow, repetitive, and built for a job market that doesn't really exist anymore — one where you had time to manually scan a hundred listings a week and guess which ones you actually stood a chance at.
                    </p>
                    <p>
                      This post breaks down how the major job portals actually compare on the things that matter — discovery, matching, resume optimization, and tracking — and where an AI-first aggregator like Gohyred fits into that picture.
                    </p>
                  </div>

                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      The Job Search Stack, Honestly Assessed
                    </h2>
                    <div className="space-y-3 text-muted-foreground leading-relaxed">
                      <p>
                        <strong className="text-foreground">LinkedIn</strong> is unmatched for networking, company research, and visibility to recruiters — but its job search itself is a firehose. You get relevance based loosely on your profile and search history, not a real compatibility score, and there's no structured way to track what you've already looked at.
                      </p>
                      <p>
                        <strong className="text-foreground">Naukri</strong> remains one of India's largest listing databases, especially strong for mid-level and enterprise roles, but its interface leans heavily on keyword search rather than intelligent matching — you're still the one deciding whether a role is worth your time.
                      </p>
                      <p>
                        <strong className="text-foreground">Indeed</strong> wins on sheer volume and its aggregator model, pulling listings from company sites and boards. The tradeoff is signal-to-noise: duplicate postings, expired listings, and a search experience that doesn't get smarter the more you use it.
                      </p>
                      <p>
                        <strong className="text-foreground">Internshala</strong> and <strong className="text-foreground">Wellfound</strong> are genuinely great for their niches — internships and early-career roles, and startup jobs, respectively — but neither is built to be your single source of truth across the whole market.
                      </p>
                      <p>
                        <strong className="text-foreground">Glassdoor</strong> adds a valuable layer of company reviews and salary transparency, but as a job search tool, it's secondary to the others.
                      </p>
                      <p>
                        The pattern across almost all of them: they're built as listing engines, not matching engines. They show you what's out there. They don't tell you what fits, and they definitely don't optimize your resume for the specific role you're eyeing.
                      </p>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Where Gohyred Does Something Different
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Gohyred isn't trying to replace LinkedIn's network or Naukri's database — it aggregates from across all of them (LinkedIn, Indeed, Internshala, Wellfound, Naukri, Foundit, Glassdoor and direct company career pages) into a single, continuously syncing feed. But aggregation alone isn't the differentiator; plenty of tools pull listings together. What changes the experience is what happens after the listings land in front of you.
                    </p>
                    <div className="space-y-5 pt-2">
                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
                        <h3 className="font-bold text-foreground text-sm sm:text-base mb-1.5">1. Your Resume Becomes Your Search Query</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          Instead of typing keywords and scrolling, you upload your resume once. Gohyred's AI parser extracts your skills, experience, and projects and builds a structured profile automatically — the same profile then powers every match, search, and score going forward. On most other portals, your resume is just a file attached to an application. Here, it's the engine.
                        </p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
                        <h3 className="font-bold text-foreground text-sm sm:text-base mb-1.5">2. A Real Compatibility Score, Not a Guess</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          This is arguably the biggest gap between Gohyred and the traditional portals. Its AI Skill Match Engine compares your actual extracted skills against each job's requirements and returns a precise compatibility score — so you know before you spend twenty minutes tailoring a resume whether a role is genuinely worth the effort. LinkedIn and Naukri can tell you a job exists. Neither tells you, with any real precision, whether you are a strong fit for it.
                        </p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
                        <h3 className="font-bold text-foreground text-sm sm:text-base mb-1.5">3. ATS Optimization, Built In</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          Most applicants don't realize their resume is filtered by an Applicant Tracking System before a human ever sees it. Gohyred's ATS optimizer scores and rewrites your resume against the specific listing's language, closing the gap between "qualified" and "actually gets through the filter." This is a feature you'd otherwise pay for separately through a standalone resume tool — here it's part of the same workflow as your job search.
                        </p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card shadow-xs">
                        <h3 className="font-bold text-foreground text-sm sm:text-base mb-1.5">4. Your Search Has a Memory</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">
                          Visited Jobs Tracking and Dashboard Analytics turn your job hunt from a blur of open tabs into something you can actually manage — what you've viewed, what you've saved, how your application activity trends over the last seven days. Traditional portals treat every session like your first one. Gohyred treats your search as an ongoing pipeline.
                        </p>
                      </div>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-5">
                    <div className="space-y-2">
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Side-by-Side: What Each Platform Is Actually Best At
                      </h2>
                    </div>
                    <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm my-6">
                      <div className="overflow-x-auto scrollbar-thin">
                        <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[540px]">
                          <thead>
                            <tr className="border-b border-border bg-muted/50 text-foreground font-bold uppercase text-[11px] tracking-wider">
                              <th className="py-3 px-4 font-extrabold">What you need</th>
                              <th className="py-3 px-4 font-extrabold">Best fit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-muted-foreground">
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Professional networking & recruiter visibility</td>
                              <td className="py-3.5 px-4">LinkedIn</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Largest raw database of Indian listings</td>
                              <td className="py-3.5 px-4">Naukri</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Sheer volume, fast keyword search</td>
                              <td className="py-3.5 px-4">Indeed</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Internships & early-career roles</td>
                              <td className="py-3.5 px-4">Internshala</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Startup and early-stage company roles</td>
                              <td className="py-3.5 px-4">Wellfound</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Company reviews & salary transparency</td>
                              <td className="py-3.5 px-4">Glassdoor</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">One unified search, AI-matched, resume-optimized, and tracked in one dashboard</td>
                              <td className="py-3.5 px-4 text-primary font-bold">Gohyred</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                    <p className="text-muted-foreground leading-relaxed mt-4">
                      The honest takeaway: these tools aren't mutually exclusive. LinkedIn still matters for your network. But for the actual mechanics of finding, evaluating, and optimizing for a role — the part that eats the most time — an AI-matching aggregator does a job none of the single-source portals were designed to do.
                    </p>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Pricing: Where It Gets Interesting
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      This is where the comparison tilts further. Gohyred's free tier already includes resume parsing, basic matching, and up to 20 saved jobs — no card required. Pro unlocks 200–250 job accesses a day, unlimited searches and skill matching, and weekly resume analysis plus ATS scoring, starting at ₹117/month or ₹1,179/year. For context, that's less than the cost of a single resume-review service most job seekers pay for separately — bundled here with the search and matching layer most portals don't offer at all.
                    </p>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      The Bottom Line
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      If your job search still looks like ten browser tabs and a folder full of resume versions, the problem usually isn't a lack of listings — it's that no single platform is telling you which listings are worth your time, or helping your resume actually clear the first filter. LinkedIn, Naukri, Indeed, and the rest are still valuable for what they each do best. But if what you want is one place that finds the roles, scores your fit, sharpens your resume, and keeps track of it all — that's a different category of tool, and it's the one Gohyred was built to be.
                    </p>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Quick-Start Checklist
                    </h2>
                    <ul className="space-y-3 text-muted-foreground leading-relaxed list-disc list-inside">
                      <li>Upload your resume once and let AI build your baseline profile</li>
                      <li>Check your compatibility score before deciding where to apply</li>
                      <li>Run the ATS optimizer on any role you're serious about</li>
                      <li>Save high-priority roles to your pipeline instead of applying ad hoc</li>
                      <li>Review your weekly dashboard trends to refine what you're targeting</li>
                    </ul>
                  </section>
                </>
              ) : isRadarPost ? (
                /* DELHI STARTUP MAP ARTICLE */
                <>
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      Think about how most job searches start. A job title typed into a search box. A company name. A location filter. Then scroll: scan listings, open a few tabs, apply, and repeat tomorrow. It's a workflow built around listings — and it works, up to a point. But it has a blind spot most of us never question: it assumes you already know what to look for.
                    </p>
                    <p>
                      What if you don't? What if the honest version of your search is more like: <em>"I know startups are being built around me. I have no idea which ones, where they are, or whether any of them is hiring someone like me."</em>
                    </p>
                    <p>
                      That's the gap the <strong className="text-foreground">Delhi Startup Map</strong> — our name for the map experience inside <Link href="/startup-radar" className="text-primary font-semibold hover:underline">Gohyred Startup Radar</Link> — is designed to close. Sometimes the best way to find your next opportunity isn't to search harder. It's to explore differently.
                    </p>
                  </div>

                  {/* WHAT IS THE DELHI STARTUP MAP */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      What Is the Delhi Startup Map?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Strip away the tooling and the idea is simple: take the startups across Delhi NCR, put each one on a map at its actual location, and let people explore the ecosystem the way they'd explore a city — visually, by area, at their own pace. That's the Delhi Startup Map. On Gohyred it isn't a static infographic or a list pretending to be a map; it's the interactive view inside Startup Radar, covering Delhi, Gurugram, Noida, Ghaziabad, and Faridabad.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      The mental shift is subtle but real. A conventional search answers <em>"which companies have a job matching this title?"</em> The map answers a different question: <em>"what does the startup ecosystem around me actually look like?"</em> Which neighbourhoods have startup density. Which areas are quiet. Who's hiring right now, and who isn't. Both questions matter — they just lead to different kinds of discovery.
                    </p>
                  </section>

                  {/* WHAT IS STARTUP RADAR */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      What Is Gohyred Startup Radar?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Startup Radar is Gohyred's interactive way to discover startups across Delhi NCR. Open it and you get two complementary views: a <strong className="text-foreground">live map</strong> where every startup appears as a marker at its real location, and a <strong className="text-foreground">grid view</strong> when you'd rather browse startups as cards. Both stay in sync with your filters, and the whole dataset loads up front so moving between areas, searches, and filters is instant.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Each startup carries the context you'd want before deciding to care: where it's located, what sector it works in, its funding stage, team size, and — importantly — whether it's hiring right now. A "Hiring Now" filter isolates startups with active openings, and every profile links directly to those open positions, which come from the same aggregated feed that powers Gohyred's wider job search.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">Interactive Delhi NCR map</span>
                        <span className="text-muted-foreground">Startups plotted at their actual locations, explorable by area.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">Map + grid views</span>
                        <span className="text-muted-foreground">Explore visually or browse startups as cards — same data, same filters.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">Filters that help you think</span>
                        <span className="text-muted-foreground">Filter by area (Delhi, Gurugram, Noida, Ghaziabad, Faridabad) or by hiring status.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">Connected to real jobs</span>
                        <span className="text-muted-foreground">Open positions on every profile, drawn from Gohyred's aggregated feed.</span>
                      </div>
                    </div>
                  </section>

                  {/* WHY WE BUILT IT */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Why We Built Startup Radar
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Here's an honest observation from building a job platform: job boards have gotten very good at answering a question most people eventually outgrow. "Show me openings for this title in this city" is useful — but it quietly assumes you already know the landscape. It can't answer the question almost everyone actually has first: <em>what's even out there around me?</em>
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      We kept running into the same scenario. Someone in Noida searching "developer jobs" sees listings from every pin code with a Noida address — and never learns that three startups a metro ride away are quietly building interesting things. Someone curious about the local ecosystem finds essays <em>about</em> it, but nothing they can actually point at, click, and explore.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      We didn't want to build another place to scroll. The questions we wanted Gohyred to answer are the ones people actually ask out loud: <em>What's around me? Which startups are here? Who's hiring? What opportunities exist nearby?</em> Those are geographic, exploratory questions — so we built a geographic, exploratory tool. That's the whole idea behind Startup Radar and the Delhi Startup Map.
                    </p>
                  </section>

                  {/* HOW IT WORKS */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      How the Delhi Startup Map Works
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      The flow from "open the page" to "reading about a real opening" is deliberately short:
                    </p>
                    <ol className="space-y-3 text-muted-foreground leading-relaxed list-decimal list-inside">
                      <li><strong className="text-foreground">Open Startup Radar.</strong> The map loads centered on Delhi NCR with the full startup dataset, so everything after this step is instant.</li>
                      <li><strong className="text-foreground">Explore the map.</strong> Pan and zoom freely, or jump straight to a specific area. Prefer browsing? Switch to the grid view.</li>
                      <li><strong className="text-foreground">Filter and search.</strong> Narrow to Delhi, Gurugram, Noida, Ghaziabad, or Faridabad; flip on "Hiring Now"; or search by name or sector.</li>
                      <li><strong className="text-foreground">Open a startup.</strong> Select a marker or card to see its profile — location, sector, funding stage, team size, and current openings.</li>
                      <li><strong className="text-foreground">Review its open positions.</strong> Each role shows its type (full-time, internship, part-time, contract, freelance), its source platform, and when it was posted.</li>
                      <li><strong className="text-foreground">Act on it.</strong> Apply through the original listing, or save the startup to keep an eye on its hiring activity.</li>
                    </ol>
                    <p className="text-muted-foreground leading-relaxed">
                      Notice what never happened in that sequence: nobody typed a job title into a search box.
                    </p>
                  </section>

                  {/* STARTUP JOBS IN DELHI NCR */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Exploring Startup Jobs in Delhi NCR
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      For anyone looking for startup jobs in Delhi NCR — whether that's a first job, an internship, or a next move — the map changes what you're actually looking <em>at</em>. Instead of one long undifferentiated list of openings, you're looking at companies: who they are, where they are, and what they need. The openings arrive through Gohyred's aggregated feed, so a single startup's profile can carry full-time roles, internships, part-time, contract, and freelance positions side by side, each tagged with its source platform.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      A practical habit worth adopting: turn on <strong className="text-foreground">"Hiring Now"</strong> before you start browsing. It filters out every startup without active openings and turns the map into a live picture of who's growing in your city this week. Found a company you like that isn't hiring? Save it. Startups' needs change fast, and a company you save today is often the one posting your kind of role next quarter.
                    </p>
                    <div className="p-4 rounded-xl border-l-4 border-l-primary border border-border bg-card shadow-xs">
                      <p className="text-sm italic text-foreground font-medium">
                        &ldquo;Start with the map, not the search box. Find companies worth caring about first — the roles follow.&rdquo;
                      </p>
                    </div>
                  </section>

                  {/* WHY A MAP CHANGES DISCOVERY */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Why a Map Can Change the Way You Discover Jobs
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Most discovery tools — job boards included — inherit the same shape: a search box at the top, a list below. That shape is great when you know what you want. It's poor at surfacing what you didn't know to want. A map has a different shape: space, position, and proximity do the sorting instead of an algorithm's best guess at your query.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-4 rounded-xl border border-border bg-card space-y-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">Traditional flow</span>
                        <p className="text-sm text-foreground font-medium">Job title &rarr; Search &rarr; Filter &rarr; Scroll &rarr; Apply</p>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">Efficient when you know the role and company type. Every result is pre-shaped by the words you typed.</p>
                      </div>
                      <div className="p-4 rounded-xl border border-primary/30 bg-primary/[0.03] dark:bg-primary/[0.06] space-y-1.5">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-primary block">Exploratory flow</span>
                        <p className="text-sm text-foreground font-medium">Location &rarr; Startup &rarr; Company &rarr; Opportunities &rarr; Apply</p>
                        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">You browse the ecosystem first, then drill into the companies that catch your interest — discovery isn't bounded by your search vocabulary.</p>
                      </div>
                    </div>
                    <p className="text-muted-foreground leading-relaxed">
                      To be clear: the map isn't a replacement for search, and we wouldn't claim it's universally better. It's a complementary discovery method — a different door into the same room. When you're new to a city, changing fields, or simply curious about the ecosystem you live inside, exploring first and searching second tends to surface opportunities that pure keyword search structurally cannot.
                    </p>
                  </section>

                  {/* WHO CAN USE IT */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Who Can Use Gohyred Startup Radar?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Anyone curious about the Delhi NCR startup ecosystem will find the map useful, but a few groups get outsized value from it:
                    </p>
                    <ul className="space-y-2.5 text-muted-foreground leading-relaxed list-disc list-inside">
                      <li><strong className="text-foreground">Students and freshers</strong> building their first picture of which companies exist around them — and where.</li>
                      <li><strong className="text-foreground">Internship seekers</strong> looking for startups offering internships among their open positions.</li>
                      <li><strong className="text-foreground">Engineers, designers, and product candidates</strong> researching the startup landscape before deciding where to aim next.</li>
                      <li><strong className="text-foreground">Anyone considering a startup career</strong> who wants to understand the ecosystem before committing to applications.</li>
                      <li><strong className="text-foreground">The passively curious</strong> — happily employed, but keen to know what's being built in their city.</li>
                    </ul>
                  </section>

                  {/* BEYOND THE MAP */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Beyond the Delhi Startup Map
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Startup Radar is one layer of a bigger picture. Gohyred brings job opportunities from multiple platforms and direct company career pages into one unified job discovery experience — search, AI-assisted matching, and application tracking live in the same place. The Radar extends that idea spatially: the same openings that power Gohyred's <Link href="/jobs" className="text-primary font-semibold hover:underline">job search</Link> also appear on the startup profiles you explore on the map.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Discover a startup through the map, save it, and when openings appear they surface in the same feed you already use — so exploration and job hunting stay connected instead of living in separate tools.
                    </p>
                  </section>

                  {/* HOW TO EXPLORE */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      How to Explore the Delhi Startup Map on Gohyred
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Getting started takes about a minute:
                    </p>
                    <ul className="space-y-2.5 text-muted-foreground leading-relaxed list-disc list-inside">
                      <li>Open <Link href="/startup-radar" className="text-primary font-semibold hover:underline">Gohyred Startup Radar</Link> — the Delhi NCR map loads immediately.</li>
                      <li>Filter to your area — Delhi, Gurugram, Noida, Ghaziabad, or Faridabad — or turn on "Hiring Now" to see only startups with active openings.</li>
                      <li>Open a startup that interests you, review its profile and open positions, and apply through the original listing.</li>
                      <li>While you're there, <Link href="/jobs" className="text-primary font-semibold hover:underline">browse jobs on Gohyred</Link> to see the same aggregated feed across the wider market.</li>
                    </ul>
                    <p className="text-muted-foreground leading-relaxed">
                      No app install, no paywall to peek at the map — just go to the site and start exploring. Signing in comes into play when you apply or save.
                    </p>
                  </section>

                  {/* FAQ */}
                  <section className="pt-8 border-t border-border space-y-5">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Frequently Asked Questions
                    </h2>
                    <div className="space-y-3">
                      {DELHI_STARTUP_MAP_FAQS.map((faq) => (
                        <details
                          key={faq.question}
                          className="group rounded-xl border border-border bg-card overflow-hidden"
                        >
                          <summary className="flex items-center justify-between gap-3 px-4 py-3.5 cursor-pointer select-none text-sm font-bold text-foreground hover:bg-muted/40 transition-colors">
                            {faq.question}
                            <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 group-open:rotate-180" />
                          </summary>
                          <div className="px-4 pb-4 text-sm text-muted-foreground leading-relaxed">
                            {faq.answer}
                          </div>
                        </details>
                      ))}
                    </div>
                  </section>
                </>
              ) : isTopJobPortalsPost ? (
                <>
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      Finding the right job today isn't about sending your resume everywhere. It's about applying on the right platform. With hundreds of job sites out there, job seekers often waste weeks on portals that don't match their skills, location, or career goals.
                    </p>
                    <p>
                      To save you time, we've shortlisted the top 5 job portals worth your attention, based on ease of use, job quality, employer trust, and how quickly they connect candidates with real opportunities.
                    </p>
                  </div>
                  
                  <div className="p-4 rounded-xl border border-border bg-muted/30 text-sm text-muted-foreground italic my-6">
                    <strong className="text-foreground font-semibold">Disclosure:</strong> Gohyred is our own platform. We've ranked all five portals on the same criteria and included honest pros and cons for each.
                  </div>
                  
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      What Makes a Job Portal "The Best"?
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Before the list, here's what we looked at:
                    </p>
                    <ul className="space-y-2.5 text-muted-foreground leading-relaxed">
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Genuine, relevant job listings from trusted sources</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Easy application process that doesn't waste your time</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Fresh opportunities across freshers, experienced professionals, and different industries</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Smart search and filters for role, salary, location, and experience</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>Easy discovery of relevant jobs</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>A clean, mobile-friendly experience</span>
                      </li>
                    </ul>
                  </section>
                  
                  {/* #1 GOHYRED */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl bg-primary text-primary-foreground font-bold flex items-center justify-center text-lg">1</div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Gohyred: Our #1 Pick
                      </h2>
                    </div>
                    <p className="text-sm font-semibold text-primary uppercase tracking-wide">
                      Best for: Job seekers who want to search multiple job sources in one place with AI-powered matching
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Topping our list is Gohyred, an AI-powered job aggregation platform that brings openings from multiple job boards and company career pages into one search, so you don't have to check five different websites every day.
                    </p>
                    <div className="p-5 sm:p-6 rounded-2xl border border-primary/30 bg-primary/[0.03] shadow-sm space-y-4 mt-4">
                      <h3 className="font-bold text-lg text-foreground">Why Gohyred stands out:</h3>
                      <ul className="space-y-3 text-sm text-foreground/85">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">One search, many sources:</strong> Discover jobs gathered from top job boards and company career pages in one place.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">AI Skill Match:</strong> Upload your resume and see how well your skills match each job.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">ATS resume optimization:</strong> Improve your resume to match job requirements and boost your chances of passing applicant tracking systems.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground"><Link href="/startup-radar" className="text-primary hover:underline font-medium">Startup Radar</Link>:</strong> Explore 350+ verified startups across Delhi NCR on an interactive map and see which ones are hiring.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Government Jobs:</strong> Browse the latest <Link href="/govt-jobs" className="text-primary hover:underline font-medium">sarkari naukri notifications</Link> with official apply links.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Opportunities across fields:</strong> Strong in tech roles, and also covers finance, marketing, design, healthcare and more.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Mobile-friendly:</strong> Search and track jobs from your phone.</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span><strong className="text-foreground">Free to start:</strong> The free plan includes job search, resume upload and saving up to 20 jobs, with Pro plans for advanced features.</span>
                        </li>
                      </ul>
                      <div className="pt-3 border-t border-primary/10">
                        <p className="text-sm font-medium text-muted-foreground"><strong className="text-foreground">Pros:</strong> Single search across multiple sources, AI matching, ATS resume tools, Startup Radar, Govt Jobs section.</p>
                        <p className="text-sm font-medium text-muted-foreground mt-1"><strong className="text-foreground">Cons:</strong> Applications are completed on the original job site or company page, and some advanced features need a Pro plan.</p>
                      </div>
                      <Link href="/jobs" className="inline-block mt-4">
                        <Button size="sm" className="rounded-lg font-bold px-5">Start Your Job Search on Gohyred</Button>
                      </Link>
                    </div>
                  </section>
                  
                  {/* #2 NAUKRI */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl border border-border bg-card text-foreground font-bold flex items-center justify-center text-lg">2</div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Naukri.com
                      </h2>
                    </div>
                    <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      Best for: Experienced professionals and mid-to-senior-level roles
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Naukri is one of India's best-known job portals, with a huge database of employers across almost every industry. Its resume visibility tools and detailed filters make it a go-to for working professionals.
                    </p>
                    <div className="pt-2">
                      <p className="text-sm font-medium text-muted-foreground"><strong className="text-foreground">Pros:</strong> Massive job volume, strong recruiter presence, good for corporate roles</p>
                      <p className="text-sm font-medium text-muted-foreground mt-1"><strong className="text-foreground">Cons:</strong> Can feel overwhelming, and some premium services are paid</p>
                    </div>
                  </section>
                  
                  {/* #3 LINKEDIN */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl border border-border bg-card text-foreground font-bold flex items-center justify-center text-lg">3</div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        LinkedIn
                      </h2>
                    </div>
                    <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      Best for: Networking, professional branding, and corporate opportunities
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      LinkedIn is more than a job board. It's a professional network where you can connect with recruiters, follow companies, and get discovered. It's especially strong for IT, consulting, and multinational roles.
                    </p>
                    <div className="pt-2">
                      <p className="text-sm font-medium text-muted-foreground"><strong className="text-foreground">Pros:</strong> Networking power, direct recruiter contact, global opportunities</p>
                      <p className="text-sm font-medium text-muted-foreground mt-1"><strong className="text-foreground">Cons:</strong> Competitive, and some features need a premium subscription</p>
                    </div>
                  </section>
                  
                  {/* #4 INDEED */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl border border-border bg-card text-foreground font-bold flex items-center justify-center text-lg">4</div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Indeed
                      </h2>
                    </div>
                    <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      Best for: Wide job variety and quick applications
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Indeed gathers listings from company websites and other job boards, making it a convenient one-stop search engine. You'll find everything from entry-level jobs to specialised roles, along with company reviews and salary insights.
                    </p>
                    <div className="pt-2">
                      <p className="text-sm font-medium text-muted-foreground"><strong className="text-foreground">Pros:</strong> Huge variety, simple search, company reviews</p>
                      <p className="text-sm font-medium text-muted-foreground mt-1"><strong className="text-foreground">Cons:</strong> Listings can sometimes be duplicated or outdated</p>
                    </div>
                  </section>
                  
                  {/* #5 APNA */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl border border-border bg-card text-foreground font-bold flex items-center justify-center text-lg">5</div>
                      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                        Apna
                      </h2>
                    </div>
                    <p className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                      Best for: Freshers, blue-collar, and entry-level jobs
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Apna is popular among job seekers looking for roles in sales, delivery, customer support, and other entry-level fields. Its mobile-first approach makes applying quick and easy.
                    </p>
                    <div className="pt-2">
                      <p className="text-sm font-medium text-muted-foreground"><strong className="text-foreground">Pros:</strong> Great for freshers and local jobs, simple mobile experience</p>
                      <p className="text-sm font-medium text-muted-foreground mt-1"><strong className="text-foreground">Cons:</strong> Less suited to senior or highly specialised roles</p>
                    </div>
                  </section>
                  
                  {/* QUICK COMPARISON */}
                  <section className="pt-8 border-t border-border space-y-5">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Quick Comparison
                    </h2>
                    <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm my-6">
                      <div className="overflow-x-auto scrollbar-thin">
                        <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[540px]">
                          <thead>
                            <tr className="border-b border-border bg-muted/50 text-foreground font-bold uppercase text-[11px] tracking-wider">
                              <th className="py-3 px-4 font-extrabold">Job Portal</th>
                              <th className="py-3 px-4 font-extrabold">Best For</th>
                              <th className="py-3 px-4 font-extrabold">Our Rating</th>
                              <th className="py-3 px-4 font-extrabold">Ideal Audience</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border text-muted-foreground">
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Gohyred</td>
                              <td className="py-3.5 px-4">Multi-source search + AI matching</td>
                              <td className="py-3.5 px-4">⭐⭐⭐⭐⭐</td>
                              <td className="py-3.5 px-4">All job seekers</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Naukri</td>
                              <td className="py-3.5 px-4">Experienced roles</td>
                              <td className="py-3.5 px-4">⭐⭐⭐⭐</td>
                              <td className="py-3.5 px-4">Working professionals</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">LinkedIn</td>
                              <td className="py-3.5 px-4">Networking</td>
                              <td className="py-3.5 px-4">⭐⭐⭐⭐</td>
                              <td className="py-3.5 px-4">Corporate and IT</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Indeed</td>
                              <td className="py-3.5 px-4">Job variety</td>
                              <td className="py-3.5 px-4">⭐⭐⭐⭐</td>
                              <td className="py-3.5 px-4">General job seekers</td>
                            </tr>
                            <tr className="hover:bg-muted/30 transition-colors">
                              <td className="py-3.5 px-4 font-semibold text-foreground">Apna</td>
                              <td className="py-3.5 px-4">Entry-level jobs</td>
                              <td className="py-3.5 px-4">⭐⭐⭐⭐</td>
                              <td className="py-3.5 px-4">Freshers and local jobs</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </section>
                  
                  {/* TIPS TO GET HIRED FASTER */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Tips to Get Hired Faster on Any Job Portal
                    </h2>
                    <ul className="space-y-2.5 text-muted-foreground leading-relaxed">
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Complete your profile 100%.</strong> Profiles with full details get noticed more.</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Keep your resume updated</strong> and tailored to the role.</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Use the right keywords</strong> that recruiters search for (or use Gohyred's ATS optimizer).</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Apply early.</strong> Fresh listings get more attention.</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Set job alerts</strong> so you never miss a relevant opening.</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <span><strong>Be careful with scams.</strong> Never pay money to get a job.</span>
                      </li>
                    </ul>
                  </section>
                  
                  {/* FINAL VERDICT */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Final Verdict
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Every platform has its strengths, but the best one is the one that gets you results without wasting your time. If you want a fast, simple, and genuine job search experience, <strong className="text-foreground">Gohyred</strong> is the place to begin. Pair it with platforms like Naukri, LinkedIn, Indeed, or Apna to widen your reach.
                    </p>
                    <p className="font-bold text-foreground text-base sm:text-lg">
                      Your next career move could be one click away.
                    </p>
                    <div className="pt-4">
                      <Link href="/jobs">
                        <Button size="lg" className="rounded-xl font-bold px-8 shadow-md">
                          Start Your Job Search on Gohyred Today
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                      </Link>
                    </div>
                  </section>
                  
                  {/* FAQs */}
                  <section className="pt-8 border-t border-border space-y-5">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Frequently Asked Questions
                    </h2>
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <h3 className="font-bold text-foreground mb-1">Which is the best job portal in India?</h3>
                        <p className="text-sm text-muted-foreground">It depends on your profile, but Gohyred, Naukri, LinkedIn, Indeed and Apna are among the top choices in 2026. Gohyred stands out for combining multiple job sources, AI skill matching and Startup Radar in one place.</p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <h3 className="font-bold text-foreground mb-1">Is Gohyred free for job seekers?</h3>
                        <p className="text-sm text-muted-foreground">Yes, you can get started for free with job search, resume upload and saving jobs. Advanced features like higher limits and detailed resume analysis are available on Pro plans.</p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <h3 className="font-bold text-foreground mb-1">Which job portal is best for freshers?</h3>
                        <p className="text-sm text-muted-foreground">Gohyred and Apna are good starting points. Gohyred helps freshers see which jobs match their skills, while Apna focuses on entry-level and local roles.</p>
                      </div>
                      <div className="p-4 rounded-xl border border-border bg-card">
                        <h3 className="font-bold text-foreground mb-1">How can I avoid fake job offers?</h3>
                        <p className="text-sm text-muted-foreground">Never pay for a job, verify the company on its official website, and be careful with offers that ask for money or personal documents upfront.</p>
                      </div>
                    </div>
                  </section>
                </>
              ) : isGovtJobsPost ? (
                <>
                  <p className="text-sm font-medium text-muted-foreground mb-6">
                    Last updated: October 2026
                  </p>
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      A government job is still one of the most trusted career choices in India. Job security, steady growth, a good work-life balance, pension or retirement benefits, and social respect are the reasons lakhs of candidates apply every year.
                    </p>
                    <p>
                      But the process can feel confusing. Notifications are scattered across dozens of websites, eligibility rules differ, and one missed last date can cost you a whole year.
                    </p>
                    <p>
                      This guide explains everything in simple language: the types of government jobs, who can apply, how to apply step by step, how to prepare, and how to avoid common mistakes.
                    </p>
                  </div>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Why Choose a Government Job?
                    </h2>
                    <ul className="space-y-3 text-muted-foreground list-disc pl-5">
                      <li><strong>Job security:</strong> Permanent posts are far more stable than most private jobs</li>
                      <li><strong>Regular pay and increments:</strong> Salary structures, allowances, and periodic revisions are clearly defined</li>
                      <li><strong>Benefits:</strong> Leave, medical benefits, and retirement benefits (they vary by post and department)</li>
                      <li><strong>Work-life balance:</strong> Fixed working hours in most departments</li>
                      <li><strong>Career growth:</strong> Defined promotion paths and departmental exams</li>
                      <li><strong>Respect and stability:</strong> Especially valued in families and communities</li>
                    </ul>
                    <p className="text-muted-foreground text-sm italic mt-4">
                      Benefits depend on the department, post, and current government rules, so always check the official notification.
                    </p>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Types of Government Jobs in India
                    </h2>
                    
                    <div className="space-y-6 mt-6">
                      <div className="p-5 rounded-2xl border border-border bg-muted/20">
                        <h3 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm">1</span>
                          <Link href="/govt-jobs/category/central-government" className="hover:text-primary transition-colors">Central Government Jobs</Link>
                        </h3>
                        <p className="text-muted-foreground mb-3 text-sm">Recruited through national bodies and apply across India.</p>
                        <ul className="space-y-1.5 text-muted-foreground text-sm list-disc pl-5">
                          <li><strong>SSC (Staff Selection Commission):</strong> CGL, CHSL, MTS, GD Constable, Stenographer, and more</li>
                          <li><strong>UPSC:</strong> Civil Services, NDA, CDS, Engineering Services, and others</li>
                          <li><strong>Railways (RRB/RRC):</strong> NTPC, Group D, ALP, Technician, Apprentice</li>
                          <li><strong>PSUs and organisations:</strong> CSIR, ONGC, and other public sector bodies and central organisations</li>
                        </ul>
                      </div>

                      <div className="p-5 rounded-2xl border border-border bg-muted/20">
                        <h3 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm">2</span>
                          <Link href="/govt-jobs/category/bank" className="hover:text-primary transition-colors">Banking Jobs</Link>
                        </h3>
                        <ul className="space-y-1.5 text-muted-foreground text-sm list-disc pl-5">
                          <li><strong>IBPS:</strong> PO, Clerk, SO, RRB posts</li>
                          <li><strong>SBI:</strong> PO, Clerk, and specialist posts</li>
                          <li><strong>RBI and other banks:</strong> Grade B, Assistant, and more</li>
                        </ul>
                      </div>

                      <div className="p-5 rounded-2xl border border-border bg-muted/20">
                        <h3 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm">3</span>
                          <Link href="/govt-jobs/category/state-government" className="hover:text-primary transition-colors">State Government Jobs</Link>
                        </h3>
                        <ul className="space-y-1.5 text-muted-foreground text-sm list-disc pl-5">
                          <li>State PSC exams for senior administrative posts</li>
                          <li>Subordinate Service Commissions such as UPSSSC and DSSSB for clerical, technical, and support posts</li>
                          <li>State police, teaching, health, and other departments</li>
                        </ul>
                      </div>

                      <div className="p-5 rounded-2xl border border-border bg-muted/20">
                        <h3 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm">4</span>
                          <Link href="/govt-jobs/category/defence-police" className="hover:text-primary transition-colors">Defence and Police Jobs</Link>
                        </h3>
                        <p className="text-muted-foreground text-sm">Army, Navy, Air Force, CRPF, BSF, CISF, state police, and other forces. Many also have sports quota vacancies.</p>
                      </div>

                      <div className="p-5 rounded-2xl border border-border bg-muted/20">
                        <h3 className="text-xl font-bold text-foreground mb-2 flex items-center gap-2">
                          <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm">5</span>
                          <Link href="/govt-jobs/category/teaching" className="hover:text-primary transition-colors">Teaching Jobs</Link>
                        </h3>
                        <p className="text-muted-foreground text-sm">Primary teacher, TGT, PGT, TET and Super TET-based recruitments, KVS, NVS, and university posts.</p>
                      </div>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Who Can Apply? (Basic Eligibility)
                    </h2>
                    <p className="text-muted-foreground">Requirements change from post to post, but most recruitments look at these things.</p>
                    
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-muted/50 border-b border-border">
                          <tr>
                            <th className="p-4 font-bold text-foreground">Factor</th>
                            <th className="p-4 font-bold text-foreground">General Rule</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          <tr>
                            <td className="p-4 text-muted-foreground font-medium border-b border-border">Nationality</td>
                            <td className="p-4 text-muted-foreground border-b border-border">Indian citizen for most posts</td>
                          </tr>
                          <tr>
                            <td className="p-4 text-muted-foreground font-medium border-b border-border">Education</td>
                            <td className="p-4 text-muted-foreground border-b border-border">10th, 12th, graduation, diploma, or a specific degree depending on the post</td>
                          </tr>
                          <tr>
                            <td className="p-4 text-muted-foreground font-medium border-b border-border">Age limit</td>
                            <td className="p-4 text-muted-foreground border-b border-border">Usually between 18 and 40 years, depending on the post</td>
                          </tr>
                          <tr>
                            <td className="p-4 text-muted-foreground font-medium border-b border-border">Age relaxation</td>
                            <td className="p-4 text-muted-foreground border-b border-border">Typically available for SC/ST/OBC, PwBD, ex-servicemen and other categories as per government rules</td>
                          </tr>
                          <tr>
                            <td className="p-4 text-muted-foreground font-medium">Other requirements</td>
                            <td className="p-4 text-muted-foreground">Physical standards for defence/police posts, language or typing tests for some clerical posts</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <p className="text-muted-foreground text-sm italic mt-2">
                      Always check the official notification for the exact criteria. A single wrong assumption can get your form rejected.
                    </p>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      How to Apply for a Government Job: Step by Step
                    </h2>
                    <div className="space-y-4 mt-6">
                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">1</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 1: Find the right notification.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Look for vacancies that match your qualification and age. On <a href="https://www.gohyred.com/govt-jobs" className="text-primary hover:underline font-medium">Gohyred's Government Jobs page</a>, you can search by exam, department, or state, filter by last date, and see the latest recruitment notifications in one place.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">2</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 2: Read the official notification carefully.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Check eligibility, number of vacancies, application fee, important dates, exam pattern, and selection process.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">3</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 3: Keep your documents ready.</h3>
                          <p className="text-muted-foreground text-sm mt-1 mb-2">Most online forms need:</p>
                          <ul className="text-muted-foreground text-sm list-disc pl-5 space-y-1">
                            <li>Aadhaar card and a valid mobile number and email ID</li>
                            <li>Recent passport-size photo and scanned signature (in the specified size and format)</li>
                            <li>Educational certificates and marksheets</li>
                            <li>Category, PwBD, or domicile certificate if applicable</li>
                          </ul>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">4</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 4: Register on the official website.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Use the Apply link that goes to the department's official recruitment portal.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">5</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 5: Fill in the form and upload documents.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Double-check your name, date of birth, category, and qualification. Mistakes are hard to correct later.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">6</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 6: Pay the fee (if applicable).</h3>
                          <p className="text-muted-foreground text-sm mt-1">Pay only through the official portal. Save the payment receipt.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">7</div>
                          <div className="w-0.5 h-full bg-border mt-2"></div>
                        </div>
                        <div className="pb-6">
                          <h3 className="text-lg font-bold text-foreground">Step 7: Submit and download the confirmation.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Keep a PDF and a printout of your submitted form for future use.</p>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <div className="flex flex-col items-center">
                          <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold text-sm shrink-0">8</div>
                        </div>
                        <div className="pb-2">
                          <h3 className="text-lg font-bold text-foreground">Step 8: Track the next updates.</h3>
                          <p className="text-muted-foreground text-sm mt-1">Watch for admit card, exam date, answer key, result, and document verification notices.</p>
                        </div>
                      </div>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Typical Selection Process
                    </h2>
                    <p className="text-muted-foreground">Most government recruitments follow some combination of these stages.</p>
                    <ul className="space-y-3 text-muted-foreground list-disc pl-5">
                      <li><strong>Written exam (CBT or OMR):</strong> Usually tests reasoning, quantitative aptitude, English or Hindi, and general awareness</li>
                      <li><strong>Skill test or typing test:</strong> For clerical and data entry posts</li>
                      <li><strong>Physical test (PET/PST):</strong> For defence, police, and some forest and railway posts</li>
                      <li><strong>Interview or personality test:</strong> For certain higher posts</li>
                      <li><strong>Document verification and medical examination:</strong> The final step before joining</li>
                    </ul>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      How to Prepare Smartly
                    </h2>
                    <ul className="space-y-3 text-muted-foreground list-disc pl-5">
                      <li><strong>Know the exam pattern and syllabus first.</strong> Download it from the official notification.</li>
                      <li><strong>Solve previous year papers.</strong> They show question trends and difficulty level.</li>
                      <li><strong>Make a realistic timetable.</strong> Study every day, including topic-wise revision.</li>
                      <li><strong>Take mock tests regularly</strong> and analyse your mistakes.</li>
                      <li><strong>Stay updated with current affairs.</strong> Read daily news or a reliable monthly summary.</li>
                      <li><strong>Improve speed and accuracy.</strong> Most exams are time-bound.</li>
                      <li><strong>Look after your health and sleep.</strong> Burnout hurts more than missing one chapter.</li>
                    </ul>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Common Mistakes to Avoid
                    </h2>
                    <ul className="space-y-3 text-muted-foreground list-disc pl-5">
                      <li><strong>Missing the last date:</strong> Apply at least 2-3 days early because websites often slow down near the deadline.</li>
                      <li><strong>Choosing the wrong category or date of birth:</strong> It can lead to cancellation.</li>
                      <li><strong>Uploading wrongly sized photo or signature:</strong> Check the size and format guidelines.</li>
                      <li><strong>Ignoring the official notification:</strong> Don't rely only on social media or YouTube videos.</li>
                      <li><strong>Applying for posts you aren't eligible for:</strong> It wastes your fee and time.</li>
                      <li><strong>Trusting fake agents:</strong> No one can guarantee selection.</li>
                    </ul>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <div className="p-6 rounded-2xl border border-destructive/20 bg-destructive/5 space-y-3">
                      <h3 className="text-xl font-bold text-destructive flex items-center gap-2">
                        <CheckCircle2 className="w-5 h-5" />
                        Beware of Fake Job Offers
                      </h3>
                      <p className="text-foreground text-sm">Fake websites and agents often target government job aspirants. Remember:</p>
                      <ul className="space-y-1.5 text-foreground text-sm list-disc pl-5">
                        <li>Real recruitment never asks for money for "guaranteed selection" or "direct appointment"</li>
                        <li>Always verify the website domain (most official sites end with <strong>.gov.in</strong> or <strong>.nic.in</strong>)</li>
                        <li>Be careful with WhatsApp or Telegram messages promising jobs for payment</li>
                        <li>Pay fees only on the official portal, and keep the receipt</li>
                      </ul>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Official Websites to Bookmark
                    </h2>
                    <ul className="space-y-2 text-muted-foreground list-disc pl-5">
                      <li><strong>SSC:</strong> <a href="https://ssc.gov.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">ssc.gov.in</a></li>
                      <li><strong>UPSC:</strong> <a href="https://upsc.gov.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">upsc.gov.in</a></li>
                      <li><strong>IBPS:</strong> <a href="https://ibps.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">ibps.in</a></li>
                      <li><strong>Indian Railways:</strong> <a href="https://indianrailways.gov.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">indianrailways.gov.in</a></li>
                      <li><strong>Supreme Court of India:</strong> <a href="https://sci.gov.in" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">sci.gov.in</a></li>
                      <li>Respective state commission websites (UPSSSC, DSSSB, and others)</li>
                    </ul>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      How Gohyred Helps You Track Government Jobs
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Searching every department's website daily isn't practical. That's why Gohyred's Government Jobs page puts the latest notifications in one place:
                    </p>
                    <ul className="space-y-3 text-muted-foreground list-disc pl-5">
                      <li>Browse jobs by department such as SSC, UPSC, Railway, Bank, State PSC, Defence, and Teaching</li>
                      <li>Check last dates and application status</li>
                      <li>Use the Hindi and English toggle</li>
                      <li>Go directly to the official Apply link where available</li>
                      <li>Find admit card and admission updates</li>
                    </ul>
                    <div className="pt-4">
                      <Link href="https://www.gohyred.com/govt-jobs">
                        <Button className="rounded-xl px-6 py-5 text-base font-bold flex items-center gap-2 cursor-pointer shadow-md">
                          Browse Latest Government Jobs
                          <ArrowRight className="w-4 h-4" />
                        </Button>
                      </Link>
                      <p className="text-muted-foreground text-sm mt-3">👉 Never miss a last date again.</p>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-6 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Frequently Asked Questions
                    </h2>
                    <div className="space-y-5">
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">Which government job is best after 12th?</h3>
                        <p className="text-muted-foreground text-sm">Popular options include SSC CHSL, Railway Group D and other RRB posts, defence entries like NDA, police constable, and state-level clerk or assistant posts. The best choice depends on your interests, eligibility, and physical fitness.</p>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">Which government jobs can I apply for after graduation?</h3>
                        <p className="text-muted-foreground text-sm">You can apply for SSC CGL, banking exams (IBPS, SBI), UPSC Civil Services, state PSC exams, railway NTPC, teaching posts, and many PSU and department recruitments.</p>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">Can I apply for more than one government job at the same time?</h3>
                        <p className="text-muted-foreground text-sm">Yes, as long as you meet the eligibility for each and the exam dates don't clash.</p>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">Is there any application fee for government jobs?</h3>
                        <p className="text-muted-foreground text-sm">Many recruitments charge a fee, while some categories such as SC/ST, PwBD, or women candidates may get a fee waiver or concession. It depends on the notification.</p>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">How do I know if a government job notification is real?</h3>
                        <p className="text-muted-foreground text-sm">Always verify it on the official website of the recruiting department and check for .gov.in or .nic.in domains.</p>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-foreground mb-1">What if a notification says "dates to be announced"?</h3>
                        <p className="text-muted-foreground text-sm">It means the application window hasn't opened yet. Keep your documents ready and check back regularly for updates.</p>
                      </div>
                    </div>
                  </section>

                  <section className="pt-8 border-t border-border space-y-4 mt-8">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      Final Thoughts
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Cracking a government exam takes patience, planning, and consistency, but it begins with something simple: knowing which vacancies exist and applying correctly and on time. Use trusted sources, read the official notification every time, and prepare with a clear strategy.
                    </p>
                    <p className="font-bold text-foreground text-base sm:text-lg">
                      Your next sarkari naukri could be one notification away. <Link href="/govt-jobs" className="text-primary hover:underline">Start exploring now on Gohyred's Government Jobs page.</Link>
                    </p>
                    <div className="pt-6 mt-6 border-t border-border/10">
                      <p className="text-muted-foreground text-sm italic mb-4">
                        Disclaimer: Eligibility, dates, fees and vacancies change with every recruitment. Always confirm details on the official notification.
                      </p>
                      <h4 className="font-semibold text-foreground mb-2">Related Articles:</h4>
                      <Link href="/blog/top-5-best-job-portals-in-india-2026" className="text-primary hover:underline text-sm font-medium">
                        Top 5 Best Job Portals in India (2026)
                      </Link>
                    </div>
                  </section>
                </>
              ) : (
                /* ONE SEARCH EVERY OPPORTUNITY ARTICLE */
                <>
                  <div className="space-y-4 text-muted-foreground leading-relaxed">
                    <p>
                      If you've job hunted in the last few years, you already know the routine. Open LinkedIn. Search. Scroll. Open a new tab for Indeed. Search again. Scroll again. Check Wellfound. Check ZipRecruiter. Check three company career pages because you heard they're hiring. Copy-paste your resume for the fifth time today, tweaking a line here and there, hoping it slips past whatever filter stands between you and a human recruiter.
                    </p>
                    <p>
                      By the time you've done this for an hour, you've barely covered a fraction of the roles actually open to you — and you're exhausted before you've even applied to one.
                    </p>
                    <p>
                      This is the problem Gohyred was built to solve. Not by adding another job board to your rotation, but by replacing the rotation entirely. Here's how to use it to actually change the way you search — not just search a little faster.
                    </p>
                  </div>

                  {/* SECTION 1 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      1. The Real Problem Isn't a Lack of Jobs. It's Fragmentation.
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      There is no shortage of open roles right now. The real issue is that they're scattered across dozens of platforms, each with its own login, its own search logic, and its own blind spots. A role might be posted on a company's career page and never make it to LinkedIn. Another might live exclusively on a niche board like Internshala or Wellfound. If you're only searching one or two sources, you're not seeing the market — you're seeing a sliver of it.
                    </p>
                    <div className="flex flex-wrap gap-2 pt-2">
                      <span className="px-3 py-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold text-foreground">LinkedIn</span>
                      <span className="px-3 py-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold text-foreground">Indeed</span>
                      <span className="px-3 py-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold text-foreground">Wellfound</span>
                      <span className="px-3 py-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold text-foreground">ZipRecruiter</span>
                      <span className="px-3 py-1 rounded-lg border border-border bg-muted/40 text-xs font-semibold text-foreground">Internshala</span>
                      <span className="px-3 py-1 rounded-lg border border-primary/30 bg-primary/10 text-primary text-xs font-bold">Company Career Pages</span>
                    </div>
                  </section>

                  {/* SECTION 2 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      2. Let AI Do the First Pass, So You Can Focus on the Close
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Most job seekers spend the majority of their time on the least valuable part of the process: figuring out which jobs are even worth applying to. Reading through descriptions, guessing whether your background is a fit, deciding if it's worth customizing your resume for this one or moving on. That's hours of cognitive load spent before you've written a single word of an application.
                    </p>
                    <div className="p-4 rounded-xl border-l-4 border-l-primary border border-border bg-card shadow-xs">
                      <p className="text-sm italic text-foreground font-medium">
                        &ldquo;Prioritize your energy on roles where your resume fits best naturally, requiring the least translation.&rdquo;
                      </p>
                    </div>
                  </section>

                  {/* SECTION 3 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      3. Build a Profile That Reflects Your Actual Trajectory
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      AI matching is only as good as the resume it's working from. A common mistake job seekers make is uploading an outdated or generic resume and expecting the system to compensate. Garbage in, garbage out still applies, even with AI in the loop.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      This matters even more if you're pivoting industries or roles. If you're a marketer moving into product, or an engineer moving into data science, make sure your resume foregrounds the transferable skills and relevant projects — not just your most recent job title. The matching engine reads what's there, not what's implied.
                    </p>
                  </section>

                  {/* SECTION 4 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      4. Track, Don't Just Apply
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      One of the most underused habits in any job search is keeping organized track of what you've already looked at, saved, and applied to. It sounds trivial until you're three weeks into a search and can't remember if you already applied to a role, or which version of your resume you sent where.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      Use your dashboard analytics. If your metrics show you're viewing dozens of roles a week but applying to almost none, that's a signal — maybe your criteria are too restrictive, or you're browsing without committing. If you're applying broadly but not hearing back, it's time to optimize your resume rather than simply increasing search volume.
                    </p>
                  </section>

                  {/* SECTION 5 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      5. Optimize for the Machines Before the Humans
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      Here's an uncomfortable truth about modern hiring: in most companies, your resume is read by an Applicant Tracking System (ATS) before it's ever read by a person. If your resume isn't formatted and worded in a way the ATS can parse correctly, a recruiter may never see it at all — regardless of how qualified you are.
                    </p>
                    <p className="text-muted-foreground leading-relaxed">
                      A good habit: before applying to any role you're genuinely excited about, run your resume through the ATS optimizer against that specific listing. A quick keyword alignment can make the difference between your resume reaching a recruiter's desk and getting filtered out automatically.
                    </p>
                  </section>

                  {/* SECTION 6 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      6. Think in Systems, Not Applications
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      The biggest shift Gohyred enables isn't a single feature — it's a mindset change. Most people treat job searching as a series of individual, disconnected applications: see a job, apply, repeat. That approach doesn't scale, and it burns you out fast.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">1. Aggregated Discovery</span>
                        <span className="text-muted-foreground">Unified feed across multiple boards and direct career pages.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">2. AI Compatibility</span>
                        <span className="text-muted-foreground">Automated matching score based on extracted resume skills.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">3. Pipeline Tracking</span>
                        <span className="text-muted-foreground">Structured saved jobs and application lifecycle management.</span>
                      </div>
                      <div className="p-3.5 rounded-xl border border-border bg-card text-xs sm:text-sm space-y-1">
                        <span className="font-bold text-foreground block">4. ATS Optimization</span>
                        <span className="text-muted-foreground">Keyword suggestions and scoring before final submission.</span>
                      </div>
                    </div>
                  </section>

                  {/* SECTION 7 */}
                  <section className="pt-8 border-t border-border space-y-4">
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                      7. The Bottom Line
                    </h2>
                    <p className="text-muted-foreground leading-relaxed">
                      A job search doesn't have to feel like a second job. The fragmentation, the repetitive searching, and the guesswork about fit aren't necessary hurdles. Gohyred brings the market back into one place and puts AI to work on the parts of the search that used to eat your time.
                    </p>
                    <p className="font-bold text-foreground text-base sm:text-lg">
                      One search. Every opportunity. That's how modern job searching should work.
                    </p>
                  </section>
                </>
              )}
            </article>

            {/* Right Column: Sticky Sidebar */}
            <aside aria-label="Sidebar" className="lg:col-span-4 space-y-6 lg:sticky lg:top-28">
              {/* Author details box */}
              <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-3">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Author</span>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center border border-primary/20 shrink-0 text-sm">
                    {currentPost.author.avatar}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">{currentPost.author.name}</p>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">{currentPost.author.role}</p>
                  </div>
                </div>
              </div>

              {/* Share Card */}
              <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-3">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Share Article</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyLink}
                    className="flex-1 py-2 px-3 rounded-xl border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span className="text-emerald-600 dark:text-emerald-400">Link Copied!</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <a
                    href="https://twitter.com/intent/tweet"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on X (Twitter)"
                    className="p-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-primary transition-all flex items-center justify-center"
                  >
                    <TwitterIcon className="w-4 h-4" />
                  </a>
                  <a
                    href="https://www.linkedin.com/sharing/share-offsite/"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Share on LinkedIn"
                    className="p-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-primary transition-all flex items-center justify-center"
                  >
                    <LinkedinIcon className="w-4 h-4" />
                  </a>
                </div>
              </div>

              {/* Checklist Card */}
              <div className="p-5 rounded-2xl border border-border bg-card shadow-sm space-y-3">
                <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">Getting Started Checklist</span>
                <div className="space-y-2">
                  {checklist.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => toggleCheck(item.id)}
                      className={`p-2.5 rounded-xl border transition-all duration-200 flex items-start gap-2.5 cursor-pointer select-none text-xs ${
                        item.checked
                          ? 'border-emerald-500/30 bg-emerald-500/[0.04] text-muted-foreground'
                          : 'border-border bg-card hover:bg-muted/40 text-foreground'
                      }`}
                    >
                      <div className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center transition-all duration-200 shrink-0 ${
                        item.checked
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-border bg-background'
                      }`}>
                        {item.checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className={item.checked ? 'line-through opacity-75' : 'font-medium'}>
                          {item.text}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </aside>
          </div>

          {/* FOOTER CTA SECTION */}
          <section className="mt-16 pt-12 border-t border-border text-center">
            <div className="p-8 sm:p-10 md:p-12 rounded-3xl bg-gradient-to-br from-card via-card to-primary/[0.04] border border-primary/20 relative overflow-hidden shadow-lg">
              <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
              <div className="relative z-10 space-y-5 max-w-2xl mx-auto">
                <Badge variant="pill" className="px-3.5 py-1 text-xs font-semibold uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
                  Supercharge Your Job Search
                </Badge>
                <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
                  {isPricingPost ? 'Ready to Choose Your Plan?' : isRadarPost ? 'Start Exploring the Delhi Startup Map' : isGovtJobsPost ? 'Find Your Next Sarkari Naukri' : 'Start Job Hunting Smarter Today'}
                </h3>
                <p className="text-muted-foreground text-sm sm:text-base leading-relaxed">
                  {isPricingPost
                    ? 'Explore all features with Free or unlock maximum application quotas and AI resume tools with Pro.'
                    : isRadarPost
                    ? 'Discover startups across Delhi NCR on an interactive map, see who is hiring, and explore their open positions.'
                    : isGovtJobsPost
                    ? 'Track the latest government job notifications, check eligibility, and get direct application links in one place.'
                    : 'Aggregated live jobs, AI compatibility scores, automated tracking, and ATS optimization tools in one dashboard.'}
                </p>

                <div className="flex flex-col sm:flex-row gap-3 justify-center pt-3">
                  {isPricingPost ? (
                    <>
                      <Link href="/pricing" className="w-full sm:w-auto">
                        <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                          View Pricing Plans
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                      </Link>
                      <Link href="/pricing#comparison" className="w-full sm:w-auto">
                        <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                          Full Feature Matrix
                        </Button>
                      </Link>
                    </>
                  ) : isRadarPost ? (
                    <>
                      <Link href="/startup-radar" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                          Open Startup Radar
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                      </Link>
                      <Link href="/jobs" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                          Browse Jobs
                        </Button>
                      </Link>
                    </>
                  ) : isGovtJobsPost ? (
                    <>
                      <Link href="/govt-jobs" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                          Browse Government Jobs
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                      </Link>
                      <Link href="/jobs" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                          All Jobs
                        </Button>
                      </Link>
                    </>
                  ) : isSignedIn ? (
                    <Link href="/dashboard" className="w-full sm:w-auto">
                      <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                        Go to Dashboard
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    </Link>
                  ) : (
                    <>
                      <Link href="/sign-up" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                          Get Started Free
                          <ArrowRight className="w-4 h-4 ml-2" />
                        </Button>
                      </Link>
                      <Link href="/jobs" prefetch={false} className="w-full sm:w-auto">
                        <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                          Browse Jobs
                        </Button>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // ────────────────────────────────────────────────────────────────────────
  // RENDER BLOG LISTING VIEW
  // ────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen pt-12 pb-24 bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header Hero */}
        <div className="text-center max-w-3xl mx-auto mb-12 sm:mb-14">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider bg-primary/10 text-primary border-primary/20">
            GOHYRED INSIGHTS &amp; GUIDES
          </Badge>

          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground leading-[1.15] mb-5">
            Career Insights &amp; <span className="gradient-brand-text">AI Strategies</span>
          </h1>

          <p className="text-muted-foreground text-base sm:text-lg leading-relaxed">
            Expert guides on plan comparisons, resume optimization, automated job matching, and modern career navigation strategies.
          </p>
        </div>

        {/* Filter & Search Bar */}
        <div className="max-w-5xl mx-auto mb-10 space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-2 rounded-2xl border border-border bg-card shadow-xs">
            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto p-1 scrollbar-none">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                    selectedCategory === cat
                      ? 'bg-primary text-primary-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search articles..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 rounded-xl border border-border bg-background text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all"
              />
            </div>
          </div>
        </div>

        {/* Blog Post List */}
        <div className="max-w-5xl mx-auto space-y-6">
          {filteredPosts.length === 0 ? (
            <div className="text-center py-16 px-4 rounded-2xl border border-border bg-card space-y-3">
              <BookOpen className="w-10 h-10 text-muted-foreground mx-auto opacity-50" />
              <h3 className="text-lg font-bold text-foreground">No articles found</h3>
              <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                No matching posts for &ldquo;{searchQuery}&rdquo;. Try selecting a different category or clearing your search.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedCategory('All');
                  setSearchQuery('');
                }}
                className="rounded-xl mt-2 cursor-pointer"
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            filteredPosts.map((post, idx) => (
              <motion.article
                key={post.id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: idx * 0.08 }}
                className="rounded-2xl border border-border bg-card shadow-sm hover:shadow-md hover:border-primary/30 transition-all duration-300 flex flex-col md:flex-row items-stretch overflow-hidden group"
              >
                {/* Left: Article Details */}
                <div className="p-6 sm:p-8 flex flex-col justify-between flex-1 space-y-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground font-semibold mb-3">
                      <Badge variant="outline" className="text-[10px] uppercase font-bold py-0.5 px-2.5 border-border">
                        {post.category}
                      </Badge>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {post.date}
                      </span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {post.readTime}
                      </span>
                    </div>

                    <Link
                      href={`/blog/${post.slug}`}
                      onClick={(e) => {
                        if (!initialPostId) {
                          e.preventDefault();
                          setSelectedPostId(post.id);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                      }}
                      className="block group/title"
                    >
                      <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground group-hover/title:text-primary transition-colors leading-snug mb-3">
                        {post.title}
                      </h2>
                    </Link>

                    <p className="text-muted-foreground text-sm sm:text-[15px] leading-relaxed">
                      {post.excerpt}
                    </p>
                  </div>

                  {/* Author Info */}
                  <div className="flex items-center gap-3 pt-4 border-t border-border">
                    <div className="w-8 h-8 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center border border-primary/20 shrink-0">
                      {post.author.avatar}
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{post.author.name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{post.author.role}</p>
                    </div>
                  </div>
                </div>

                {/* Right: Read Article Button Box */}
                <Link
                  href={`/blog/${post.slug}`}
                  onClick={(e) => {
                    if (!initialPostId) {
                      e.preventDefault();
                      setSelectedPostId(post.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  className="md:w-[220px] border-t md:border-t-0 md:border-l border-border bg-muted/20 hover:bg-primary/[0.04] dark:hover:bg-primary/[0.08] flex flex-col items-center justify-center p-6 text-center transition-all duration-300 shrink-0 group/action"
                >
                  <div className="flex flex-col items-center gap-2.5">
                    <div className="w-12 h-12 rounded-2xl bg-card border border-border flex items-center justify-center group-hover/action:border-primary/40 group-hover/action:scale-105 transition-all shadow-xs">
                      <BookOpen className="w-5 h-5 text-primary" />
                    </div>
                    <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground group-hover/action:text-primary transition-colors">
                      Read Guide
                      <ArrowRight className="w-3.5 h-3.5 group-hover/action:translate-x-1 transition-transform" />
                    </span>
                  </div>
                </Link>
              </motion.article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
