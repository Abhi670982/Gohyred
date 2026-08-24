'use client';

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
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
  ChevronRight,
  BookOpen,
} from 'lucide-react';
import { BLOG_POSTS, getBlogPost } from '@/lib/blog-data';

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

  // Checklist State for Getting Started
  const [checklist, setChecklist] = useState([
    { id: 1, text: "Upload your resume and let the AI build your profile — make sure it's current before you do.", checked: false },
    { id: 2, text: 'Review your top matches, not just the first one that appears, and read a handful closely.', checked: false },
    { id: 3, text: 'Save the roles that genuinely interest you rather than applying to everything indiscriminately.', checked: false },
    { id: 4, text: 'Run the ATS optimizer on your resume before submitting to roles you care most about.', checked: false },
    { id: 5, text: 'Check your dashboard weekly to see what your search behavior is actually telling you.', checked: false },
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
        setScrollProgress((window.pageYOffset / totalScroll) * 100);
      }
    };
    window.addEventListener('scroll', handleScroll);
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

  // ──────────────────────────────────────────────────────────
  // RENDER POST ARTICLE VIEW
  // ──────────────────────────────────────────────────────────
  if (selectedPostId && currentPost) {
    const isPricingPost = selectedPostId === 'free-vs-pro-pricing-guide';

    return (
      <div className="min-h-screen pt-20 sm:pt-24 pb-20 bg-background relative selection:bg-primary/20">
        {/* Scroll Progress Bar */}
        <div
          className="fixed top-0 left-0 h-1 bg-primary z-50 transition-all duration-100"
          style={{ width: `${scrollProgress}%` }}
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
          {/* Back to Blog List */}
          <div className="mb-8">
            <button
              onClick={() => {
                setSelectedPostId(null);
                window.scrollTo(0, 0);
              }}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors group cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 rotate-180 group-hover:-translate-x-0.5 transition-transform" />
              Back to Blogs
            </button>
          </div>

          {/* ARTICLE HEADER */}
          <header className="mb-10 border-b border-border/40 pb-8">
            <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider">
              ✦ {currentPost.category}
            </Badge>

            <h1
              className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground leading-tight mb-5"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              {currentPost.title}
            </h1>

            <p className="text-lg text-muted-foreground leading-relaxed">
              {currentPost.subtitle}
            </p>
          </header>

          {/* TWO COLUMN GRID ON DESKTOP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Left Column: Article Body (takes 8 cols) */}
            <div className="lg:col-span-8 space-y-6 text-muted-foreground text-sm sm:text-base leading-relaxed">
              {isPricingPost ? (
                <>
                  {/* INTRODUCTION */}
                  <p>
                    Every job seeker approaches their search with different goals, timelines, and daily application habits. A student or fresher looking for an entry-level opening might only check listings a couple of times a week. Conversely, an active candidate submitting applications daily needs maximum view limits and AI tools like <strong>Resume Analysis</strong> and <strong>ATS Score</strong> evaluations to stay competitive.
                  </p>
                  <p>
                    At Gohyred, we designed our subscription tiers to align with these varying intensity levels. Whether you are comfortably exploring opportunities at zero cost or want unlimited job searches and advanced AI capabilities, there is a plan built for your needs.
                  </p>
                  <p>
                    In this guide, we break down the exact features, quotas, and limits across <strong>Free</strong>, <strong>Pro Monthly</strong>, and <strong>Pro Yearly</strong> so you can make an informed decision and pick the best plan for your job search.
                  </p>

                  {/* QUICK PLAN COMPARISON SECTION */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Quick Plan Comparison
                    </h2>
                    <p>
                      Here is a clean, side-by-side overview of feature limits across all three Gohyred plans:
                    </p>

                    {/* Comparison Card Grid */}
                    <div className="rounded-2xl border border-border/80 bg-card/60 backdrop-blur-md p-4 sm:p-6 overflow-x-auto shadow-sm my-4">
                      <table className="w-full text-left text-xs sm:text-sm border-collapse min-w-[500px]">
                        <thead>
                          <tr className="border-b border-border/60 text-foreground font-extrabold uppercase text-[11px] tracking-wider">
                            <th className="py-2.5 px-3">Feature</th>
                            <th className="py-2.5 px-3">Free (₹0)</th>
                            <th className="py-2.5 px-3">Pro Monthly (₹117/mo)</th>
                            <th className="py-2.5 px-3">Pro Yearly (₹1,179/yr)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40 text-muted-foreground">
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Job Openings Accessed</td>
                            <td className="py-2.5 px-3">50 per day</td>
                            <td className="py-2.5 px-3 text-primary font-bold">200 per day</td>
                            <td className="py-2.5 px-3 text-primary font-bold">250 per day</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Job Searches</td>
                            <td className="py-2.5 px-3">2 per day</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Match My Skills</td>
                            <td className="py-2.5 px-3">2 per day</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Premium Job Portals</td>
                            <td className="py-2.5 px-3 text-amber-500 font-medium">Gated</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Included</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Included</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Resume Uploads</td>
                            <td className="py-2.5 px-3">2 per day</td>
                            <td className="py-2.5 px-3">5 per day</td>
                            <td className="py-2.5 px-3 text-primary font-bold">7 per day</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Resume Analysis</td>
                            <td className="py-2.5 px-3 text-muted-foreground/60">— Not included</td>
                            <td className="py-2.5 px-3 text-foreground font-semibold">3 per week</td>
                            <td className="py-2.5 px-3 text-primary font-bold">5 per week</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">ATS Score</td>
                            <td className="py-2.5 px-3 text-muted-foreground/60">— Not included</td>
                            <td className="py-2.5 px-3 text-foreground font-semibold">3 per week</td>
                            <td className="py-2.5 px-3 text-primary font-bold">5 per week</td>
                          </tr>
                          <tr>
                            <td className="py-2.5 px-3 font-semibold text-foreground">Saved Jobs</td>
                            <td className="py-2.5 px-3">20 total</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                            <td className="py-2.5 px-3 text-emerald-500 font-bold">Unlimited</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE FREE */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Who Should Choose the Free Plan?
                    </h2>
                    <p>
                      The <strong>Free</strong> plan is suitable for users who are exploring Gohyred or searching for jobs occasionally. If you are passively checking new openings or only applying to a few positions per month, Free gives you full access to core search features with zero financial obligation.
                    </p>
                    <div className="card-premium p-4 sm:p-5 bg-card/50 border-border/70 space-y-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-foreground block mb-2">Free Plan Overview (₹0 forever)</span>
                      <ul className="space-y-1.5 text-xs sm:text-sm">
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>50 Job Openings accessed per day</strong> to browse newly aggregated postings.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>2 Job Searches per day</strong> to run targeted search queries.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>2 Match My Skills uses per day</strong> to test role alignment.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>2 Resume Uploads per day</strong> &amp; up to <strong>20 Saved Jobs</strong> total.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE PRO MONTHLY */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Who Should Choose Pro Monthly?
                    </h2>
                    <p>
                      The <strong>Pro Monthly</strong> plan (₹117/month + additional charges) is built for active job seekers who want higher daily limits, unlimited searches, unlimited Match My Skills, premium portal access, and AI features. If you are currently submitting applications regularly, Pro Monthly gives you the bandwidth and tools to move fast without long-term contracts.
                    </p>
                    <div className="card-premium p-4 sm:p-5 bg-card/50 border-primary/20 space-y-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider text-primary block mb-2">Pro Monthly Overview (₹117/month + charges)</span>
                      <ul className="space-y-1.5 text-xs sm:text-sm">
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>200 Job Openings accessed per day</strong> for broad market coverage.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>Unlimited Job Searches</strong> &amp; <strong>Unlimited Match My Skills</strong>.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>Premium Job Portals included</strong> for direct career page listings.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>3 Resume Analysis per week</strong> &amp; <strong>3 ATS Scores per week</strong>.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>5 Resume Uploads per day</strong> &amp; <strong>Unlimited Saved Jobs</strong>.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* WHO SHOULD CHOOSE PRO YEARLY */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Who Should Choose Pro Yearly?
                    </h2>
                    <p>
                      The <strong>Pro Yearly</strong> plan (₹1,179/year + additional charges) is the <strong>best-value option</strong> for candidates who expect to use Gohyred consistently over a longer period. If you are continuously tracking high-growth roles, looking for contract projects, or advancing your career throughout the year, Pro Yearly delivers the highest available quotas and maximum annual savings.
                    </p>
                    <div className="card-premium p-4 sm:p-5 bg-gradient-to-br from-primary/10 to-card border-primary/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold uppercase tracking-wider text-primary block">Pro Yearly Overview (₹1,179/year + charges)</span>
                        <Badge variant="pill" className="text-[10px] bg-primary text-primary-foreground font-extrabold px-2.5 py-0.5 uppercase">Best Value</Badge>
                      </div>
                      <ul className="space-y-1.5 text-xs sm:text-sm pt-1">
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>250 Job Openings accessed per day</strong> for maximum market visibility.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>Unlimited Job Searches</strong> &amp; <strong>Unlimited Match My Skills</strong>.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>5 Resume Analysis per week</strong> &amp; <strong>5 ATS Scores per week</strong>.</span>
                        </li>
                        <li className="flex items-center gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                          <span><strong>7 Resume Uploads per day</strong> &amp; <strong>Unlimited Saved Jobs</strong>.</span>
                        </li>
                      </ul>
                    </div>
                  </section>

                  {/* FREE VS PRO: WHAT CHANGES */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Free vs Pro: What Changes?
                    </h2>
                    <p>
                      When you upgrade from Free to Pro, you unlock major enhancements across eight primary feature areas:
                    </p>

                    <div className="space-y-3 pt-2">
                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">1. More Job Openings Access</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Free caps daily viewing at 50 postings. Pro Monthly expands access to 200 per day, and Pro Yearly expands it to 250 per day so you never miss fresh listings.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">2. Unlimited Job Searches</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Remove the 2 per day search limit on Free. Run unlimited queries across titles, locations, and skills as often as needed.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">3. Unlimited Match My Skills</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Free limits skill matching to 2 per day. Pro offers unlimited compatibility evaluations against any job posting.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">4. Premium Job Portals Access</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Direct career page listings and premium job portals gated on Free are fully accessible on both Pro plans.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">5. Higher Resume Upload Limits</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Increase daily resume uploads from 2/day on Free to 5/day on Pro Monthly and 7/day on Pro Yearly.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">6. Resume Analysis</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Not included on Free. Pro Monthly includes 3 Resume Analysis reports per week, and Pro Yearly includes 5 per week.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">7. ATS Score</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Not included on Free. Pro Monthly includes 3 ATS Score evaluations per week, and Pro Yearly includes 5 per week to optimize resume keywords.
                        </p>
                      </div>

                      <div className="p-3.5 rounded-xl border border-border/70 bg-card/40 space-y-1">
                        <h4 className="font-bold text-foreground text-sm sm:text-base">8. Unlimited Saved Jobs</h4>
                        <p className="text-xs sm:text-sm text-muted-foreground">
                          Free limits saved roles to 20 total. Pro provides unlimited saved jobs so you can organize your full pipeline.
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* RECOMMENDATION SUMMARY */}
                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      Which Gohyred Plan Should You Choose?
                    </h2>
                    <div className="space-y-2 text-sm sm:text-base">
                      <p>
                        <strong>• Choose Free</strong> if you are exploring Gohyred or have occasional job-search needs.
                      </p>
                      <p>
                        <strong>• Choose Pro Monthly</strong> if you are actively searching and want more flexibility, higher daily limits, and AI tools.
                      </p>
                      <p>
                        <strong>• Choose Pro Yearly</strong> if you expect to use Gohyred consistently over a longer period and want the highest available limits at the best annual value.
                      </p>
                    </div>
                  </section>
                </>
              ) : (
                /* ORIGINAL ARTICLE CONTENT */
                <>
                  <p>
                    If you've job hunted in the last few years, you already know the routine. Open LinkedIn. Search. Scroll. Open a new tab for Indeed. Search again. Scroll again. Check Wellfound. Check ZipRecruiter. Check three company career pages because you heard they're hiring. Copy-paste your resume for the fifth time today, tweaking a line here and there, hoping it slips past whatever filter stands between you and a human recruiter.
                  </p>

                  <p>
                    By the time you've done this for an hour, you've barely covered a fraction of the roles actually open to you — and you're exhausted before you've even applied to one.
                  </p>

                  <p>
                    This is the problem Gohyred was built to solve. Not by adding another job board to your rotation, but by replacing the rotation entirely. Here's how to use it to actually change the way you search — not just search a little faster.
                  </p>

                  <section className="pt-6 border-t border-border/40 space-y-4">
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                      The Real Problem Isn't a Lack of Jobs. It's Fragmentation.
                    </h2>
                    <p>
                      There is no shortage of open roles right now. The real issue is that they're scattered across dozens of platforms, each with its own login, its own search logic, and its own blind spots. Gohyred exists to close that gap by aggregating live listings from LinkedIn, Indeed, Wellfound, ZipRecruiter, Internshala, and company career pages into a single dashboard.
                    </p>
                  </section>
                </>
              )}
            </div>

            {/* Right Column: Sidebar */}
            <div className="lg:col-span-4 space-y-6">
              {/* Author details box */}
              <div className="card-premium p-6 bg-card border-border/80 shadow-sm space-y-4">
                <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block">Author</span>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center border border-primary/20 shrink-0 text-sm">
                    {currentPost.author.avatar}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate leading-none">{currentPost.author.name}</p>
                    <p className="text-xs text-muted-foreground truncate mt-1 leading-none">{currentPost.author.role}</p>
                  </div>
                </div>
              </div>

              {/* Share Card */}
              <div className="card-premium p-6 bg-card border-border/80 shadow-sm space-y-4">
                <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block">Share Article</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleCopyLink}
                    className="flex-1 py-2 px-3 rounded-xl border border-border bg-muted/40 hover:bg-muted/80 text-muted-foreground hover:text-foreground text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <a
                    href="https://twitter.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl border border-border bg-muted/40 hover:bg-muted/80 text-muted-foreground hover:text-primary transition-all flex items-center justify-center"
                  >
                    <TwitterIcon className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href="https://linkedin.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 rounded-xl border border-border bg-muted/40 hover:bg-muted/80 text-muted-foreground hover:text-primary transition-all flex items-center justify-center"
                  >
                    <LinkedinIcon className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* Checklist Card */}
              <div className="card-premium p-6 bg-card border-border/80 shadow-sm space-y-4">
                <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block">Getting Started Checklist</span>
                <div className="space-y-2">
                  {checklist.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => toggleCheck(item.id)}
                      className={`p-2.5 rounded-xl border transition-all duration-200 flex items-start gap-2.5 cursor-pointer select-none text-[11px] ${
                        item.checked
                          ? 'border-emerald-500/20 bg-emerald-500/[0.01] text-muted-foreground/70'
                          : 'border-border bg-background hover:bg-muted/30 text-foreground'
                      }`}
                    >
                      <div className={`mt-0.5 w-3 h-3 rounded border flex items-center justify-center transition-all duration-200 shrink-0 ${
                        item.checked
                          ? 'bg-emerald-500 border-emerald-500 text-white'
                          : 'border-border/80 bg-background'
                      }`}>
                        {item.checked && <Check className="w-2 h-2 stroke-[3]" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className={item.checked ? 'line-through opacity-70' : 'font-medium'}>
                          {item.text}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* FOOTER CTA SECTION */}
          <section className="mt-16 pt-12 border-t border-border/60 text-center">
            <div className="card-premium p-6 sm:p-10 md:p-12 bg-gradient-to-br from-card to-primary/[0.01] border-primary/20 relative overflow-hidden shadow-xl">
              <div className="absolute top-0 right-0 w-48 h-48 bg-primary/5 rounded-full blur-3xl" />
              <div className="relative z-10 space-y-6">
                <h3 className="text-2xl sm:text-3xl font-extrabold" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  {isPricingPost ? 'Ready to Review All Pricing Features?' : 'Start Job Hunting Smarter Today'}
                </h3>
                <p className="text-muted-foreground text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
                  {isPricingPost
                    ? 'Review the complete side-by-side feature comparison table and pick the plan that best fits your job search.'
                    : 'Aggregated live jobs, AI compatibility scores, automated tracking, and ATS optimization tools. Everything you need in one dashboard.'}
                </p>

                <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                  <Link href="/pricing#comparison" className="w-full sm:w-auto">
                    <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                      Compare All Features
                      <ArrowRight className="w-4 h-4 ml-2" />
                    </Button>
                  </Link>
                  <Link href="/pricing" className="w-full sm:w-auto">
                    <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                      View Pricing Plans
                    </Button>
                  </Link>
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
    <div className="min-h-screen pt-20 sm:pt-24 pb-20 bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto mb-12 animate-in fade-in slide-in-from-top-4 duration-300">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
            ✦ GOHYRED RESOURCES
          </Badge>

          <h1
            className="text-4xl sm:text-5xl font-extrabold mt-4 mb-6 tracking-tight text-foreground leading-tight"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            Career Insights &amp; <span className="gradient-brand-text">AI Strategies</span>
          </h1>

          <p className="text-muted-foreground text-lg leading-relaxed">
            Stay ahead of the curve with expert guides on pricing plans, resume optimization, automated job matching, and career navigation strategies.
          </p>
        </div>

        {/* Blog Post List */}
        <div className="max-w-5xl mx-auto space-y-8">
          {BLOG_POSTS.map((post, idx) => (
            <motion.div
              key={post.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: idx * 0.1 }}
              className="card-premium overflow-hidden shadow-sm flex flex-col md:flex-row items-stretch border border-border/80 dark:border-border/50 transition-all duration-300 group"
            >
              {/* Left Side: Post details */}
              <div className="p-6 sm:p-8 flex flex-col justify-between flex-1">
                <div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground/60 font-semibold mb-3">
                    <Badge variant="outline" className="text-[10px] uppercase font-bold py-0.5 px-2">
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

                  <h3
                    className="text-xl sm:text-2xl font-extrabold mb-3 uppercase text-foreground dark:text-white group-hover:text-primary transition-colors duration-300 tracking-wide leading-tight cursor-pointer font-sans"
                    onClick={() => {
                      setSelectedPostId(post.id);
                      window.scrollTo(0, 0);
                    }}
                  >
                    {post.title}
                  </h3>

                  <p className="text-muted-foreground text-sm leading-relaxed mb-4">
                    {post.excerpt}
                  </p>
                </div>

                {/* Author information */}
                <div className="flex items-center gap-2 pt-4 border-t border-border/30 mt-2">
                  <div className="w-7 h-7 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center border border-primary/20 shrink-0">
                    {post.author.avatar}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-foreground truncate leading-none">{post.author.name}</p>
                    <p className="text-[9px] text-muted-foreground truncate mt-0.5">{post.author.role}</p>
                  </div>
                </div>
              </div>

              {/* Right Side: Action Container Button */}
              <div
                onClick={() => {
                  setSelectedPostId(post.id);
                  window.scrollTo(0, 0);
                }}
                className="md:w-[260px] min-h-[160px] md:min-h-auto border-t md:border-t-0 md:border-l border-border/80 bg-transparent hover:bg-muted/30 rounded-r-none md:rounded-r-2xl flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-colors duration-300 shrink-0 group/btn"
              >
                <div className="flex flex-col items-center gap-3">
                  <BookOpen className="w-10 h-10 text-primary group-hover/btn:scale-110 transition-transform duration-300" />
                  <span className="flex items-center gap-2 text-xs font-bold uppercase text-foreground tracking-wider group-hover/btn:text-primary transition-colors">
                    READ ARTICLE
                    <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </div>
    </div>
  );
}
