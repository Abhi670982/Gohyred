'use client';

// Force Turbopack Cache Rebuild - August 24, 2026
import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Calendar,
  Clock,
  Share2,
  Twitter,
  Link2,
  Check,
  Search,
  Sparkles,
  Cpu,
  FileText,
  BarChart3,
  CheckCircle2,
  ArrowRight,
  ChevronRight,
  AlertCircle,
  BookOpen
} from 'lucide-react';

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

// Real Post Content
const REAL_POST = {
  id: 'one-search-every-opportunity',
  title: 'One Search, Every Opportunity: The Smarter Way to Job Hunt with Gohyred',
  subtitle: 'Replacing the exhausting multi-tab rotation with an integrated AI-powered system.',
  excerpt: 'Discover why job seekers are abandoning traditional multi-tab browsing for Gohyred\'s unified search engine, featuring automated resume parsing, live compatibility scoring, and direct pipeline analytics.',
  category: 'Career Strategy',
  readTime: '6 min read',
  date: 'June 8, 2026',
  author: {
    name: 'Gohyred Team',
    role: 'Product & Engineering',
    avatar: 'GT'
  }
};

export default function BlogClient() {
  const { isSignedIn } = useAuth();
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [copied, setCopied] = useState(false);
  
  // Checklist State for Getting Started
  const [checklist, setChecklist] = useState([
    { id: 1, text: 'Upload your resume and let the AI build your profile — make sure it\'s current before you do.', checked: false },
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

  // ──────────────────────────────────────────────────────────
  if (selectedPostId === REAL_POST.id) {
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
            <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
              ✦ PRODUCT OVERVIEW
            </Badge>
            
            <h1 
              className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight text-foreground leading-tight mb-5"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              {REAL_POST.title}
            </h1>
            
            <p className="text-lg text-muted-foreground leading-relaxed">
              {REAL_POST.subtitle}
            </p>
          </header>

          {/* TWO COLUMN GRID ON DESKTOP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            
            {/* Left Column: Article Body (takes 8 cols) */}
            <div className="lg:col-span-8 space-y-6 text-muted-foreground text-sm sm:text-base leading-relaxed">
              <p>
                If you've job hunted in the last few years, you already know the routine. Open LinkedIn. Search. Scroll. Open a new tab for Indeed. Search again. Scroll again. Check Wellfound. Check ZipRecruiter. Check three company career pages because you heard they're hiring. Copy-paste your resume for the fifth time today, tweaking a line here and there, hoping it slips past whatever filter stands between you and a human recruiter.
              </p>

              <p>
                By the time you've done this for an hour, you've barely covered a fraction of the roles actually open to you — and you're exhausted before you've even applied to one.
              </p>

              <p>
                This is the problem Gohyred was built to solve. Not by adding another job board to your rotation, but by replacing the rotation entirely. Here's how to use it to actually change the way you search — not just search a little faster.
              </p>

              {/* SECTION 1: FRAGMENTATION */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  The Real Problem Isn't a Lack of Jobs. It's Fragmentation.
                </h2>
                <p>
                  There is no shortage of open roles right now. The real issue is that they're scattered across dozens of platforms, each with its own login, its own search logic, and its own blind spots. A role might be posted on a company's career page and never make it to LinkedIn. Another might live exclusively on a niche board like Internshala or Wellfound. If you're only searching one or two sources, you're not seeing the market — you're seeing a sliver of it.
                </p>
                <p>
                  Gohyred exists to close that gap. It aggregates real-time listings from LinkedIn, Indeed, Wellfound, ZipRecruiter, Internshala, and hundreds of company career pages into a single, unified search. Instead of ten tabs, you get one dashboard. Instead of ten separate searches, you run one — and it covers ground you'd never have gotten to on your own.
                </p>
                <p>
                  That alone changes the math of a job search. But the bigger shift comes from what happens after the search.
                </p>

                {/* Aggregated Sources Visual */}
                <div className="card-premium p-5 bg-card/40 backdrop-blur-sm border-border/60">
                  <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block mb-3">Unified Stream Aggregation</span>
                  <div className="flex flex-wrap gap-2">
                    <span className="px-2.5 py-1 rounded-lg border border-border bg-[#0A66C2]/5 text-[#0A66C2] text-xs font-semibold">LinkedIn</span>
                    <span className="px-2.5 py-1 rounded-lg border border-border bg-[#2164F3]/5 text-[#2164F3] text-xs font-semibold">Indeed</span>
                    <span className="px-2.5 py-1 rounded-lg border border-border bg-foreground/5 text-foreground text-xs font-semibold">Wellfound</span>
                    <span className="px-2.5 py-1 rounded-lg border border-border bg-[#00B000]/5 text-[#00B000] text-xs font-semibold">ZipRecruiter</span>
                    <span className="px-2.5 py-1 rounded-lg border border-border bg-[#1295C9]/5 text-[#1295C9] text-xs font-semibold">Internshala</span>
                    <span className="px-2.5 py-1 rounded-lg border border-primary/20 bg-primary/5 text-primary text-xs font-bold animate-pulse">Career Pages</span>
                  </div>
                </div>
              </section>

              {/* SECTION 2: AI PASS */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Let AI Do the First Pass, So You Can Focus on the Close
                </h2>
                <p>
                  Most job seekers spend the majority of their time on the least valuable part of the process: figuring out which jobs are even worth applying to. Reading through descriptions, guessing whether your background is a fit, deciding if it's worth customizing your resume for this one or moving on. That's hours of cognitive load spent before you've written a single word of an application.
                </p>
                <p>
                  Gohyred flips this. The moment you upload your resume, our AI parses it — extracting your skills, your experience, your project history — and builds a structured profile automatically. From there, our matching engine compares that profile against thousands of live job listings and generates a compatibility score for each one. You're not guessing whether a role fits. You're seeing it, ranked, before you invest a minute in the application.
                </p>
                <p>
                  This is the single biggest time-saver in the platform, and it's worth using deliberately. Don't just glance at the top match and move on — actually read a handful of your highest-scoring roles closely. These are the ones where your resume is doing the least translation work, which typically means you're a genuinely strong candidate, not just a technically-qualified one. Prioritize your energy there.
                </p>

                {/* AI compatibility card mockup */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center my-4">
                  <div className="sm:col-span-7">
                    <div className="card-premium p-4 sm:p-5 bg-gradient-to-br from-card to-primary/[0.01] border-border/80 shadow-sm space-y-3">
                      <div className="flex justify-between items-start">
                        <div>
                          <h4 className="font-bold text-xs sm:text-sm text-foreground">Lead Product Designer</h4>
                          <p className="text-[10px] sm:text-xs text-muted-foreground">StellarTech Corp • Remote</p>
                        </div>
                        <div className="flex items-center justify-center w-9 h-9 rounded-full border border-primary/30 bg-primary/5 text-primary font-bold text-xs shrink-0">
                          94%
                        </div>
                      </div>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between font-semibold text-muted-foreground">
                          <span>AI Compatibility</span>
                          <span className="text-emerald-500 font-bold">Strong Candidate</span>
                        </div>
                        <p className="text-muted-foreground leading-normal">
                          Matches experience vector, user research portfolio, and primary keyword checks.
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="sm:col-span-5 text-xs text-muted-foreground/80 leading-relaxed italic border-l-2 border-border/40 pl-3">
                    "Prioritize your energy on roles where your resume fits best naturally, requiring the least translation."
                  </div>
                </div>
              </section>

              {/* SECTION 3: RESUME TRAJECTORY */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Build a Profile That Reflects Your Actual Trajectory
                </h2>
                <p>
                  AI matching is only as good as the resume it's working from. A common mistake job seekers make — on any platform, not just Gohyred — is uploading an outdated or generic resume and expecting the system to compensate. It can't fully. Garbage in, garbage out still applies, even with AI in the loop.
                </p>
                <p>
                  Before you lean on Gohyred's matching engine, take twenty minutes to make sure your resume actually reflects where you are now: your most recent role, your strongest and most relevant skills, and the projects that best demonstrate what you can do — not what you did five years ago. The AI Resume Parser will pick up whatever you give it, so the more current and specific your resume is, the sharper your matches will be.
                </p>
                <p>
                  This matters even more if you're pivoting industries or roles. If you're a marketer moving into product, or an engineer moving into data science, make sure your resume foregrounds the transferable skills and relevant projects — not just your most recent job title. The matching engine reads what's there, not what's implied.
                </p>
              </section>

              {/* SECTION 4: VISITED & ANALYTICS */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Track, Don't Just Apply
                </h2>
                <p>
                  One of the most underused features in any job search — on any platform — is simply keeping track of what you've already looked at and applied to. It sounds trivial until you're three weeks into a search and can't remember if you already applied to a role, or which version of your resume you sent where.
                </p>
                <p>
                  Gohyred's Visited Jobs Tracking automatically logs the roles you've viewed or clicked on, building a private history you can revisit anytime. Pair that with the Dashboard Analytics, which visualizes your search activity, application volume, and visit trends over the last seven days, and you get something most job seekers never have: an actual picture of their own search behavior.
                </p>
                
                {/* Dashboard Analytics snippet mock */}
                <div className="card-premium p-4 sm:p-5 bg-card border-border/80 shadow-sm space-y-3 w-full">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-bold text-muted-foreground/80 uppercase">Telemetry diagnostics</span>
                    <Badge variant="secondary" className="text-[9px] py-0">Dashboard Feed</Badge>
                  </div>
                  <div className="bg-amber-500/[0.02] border border-amber-500/15 rounded-xl p-3 text-xs text-amber-600 dark:text-amber-400">
                    <strong className="font-semibold block mb-0.5">Telemetry Diagnostic:</strong> If you're viewing dozens of roles a week but applying to almost none, your criteria might be too strict. If you're applying broadly but not hearing back, it's time to optimize your resume rather than your search volume.
                  </div>
                </div>

                <p>
                  Use this data. If your dashboard shows you're viewing dozens of roles a week but applying to almost none, that's a signal — maybe your bar for "worth applying to" is too high, or maybe you're spending more time browsing than committing. If you're applying broadly but not hearing back, it might be time to revisit your resume rather than your search volume. The analytics aren't just a vanity chart. They're a diagnostic tool for your own process.
                </p>
              </section>

              {/* SECTION 5: ATS OPTIMIZATION */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Optimize for the Machines Before the Humans
                </h2>
                <p>
                  Here's an uncomfortable truth about modern hiring: in most companies, your resume is read by an Applicant Tracking System (ATS) before it's ever read by a person. If your resume isn't formatted and worded in a way the ATS can parse correctly, a recruiter may never see it at all — regardless of how qualified you are.
                </p>
                <p>
                  Gohyred's ATS Resume Optimization tool exists specifically for this. It analyzes your resume against the language and requirements of specific job postings and helps you adjust it to pass ATS screening more reliably. This isn't about gaming the system or padding your resume with keywords that don't reflect your actual experience — it's about making sure the system can accurately see the experience you already have.
                </p>
                <p>
                  A good habit: before applying to any role you're genuinely excited about, run your resume through the optimizer against that specific listing. A five-minute adjustment here can be the difference between your resume reaching a recruiter's desk and disappearing into an ATS black hole.
                </p>
              </section>

              {/* SECTION 6: SYSTEMS THINKING */}
              <section className="pt-6 border-t border-border/40 space-y-4">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Think in Systems, Not Applications
                </h2>
                <p>
                  The biggest shift Gohyred enables isn't a single feature — it's a mindset change. Most people treat job searching as a series of individual, disconnected applications: see a job, apply, repeat. That approach doesn't scale, and it burns you out fast.
                </p>
                <p>
                  The more effective approach is to treat your job search as a system with inputs and outputs you can actually see and adjust. Your resume is the input. The AI matching engine tells you which roles are worth your time. Your visited-jobs history and dashboard analytics show you your own behavior and results over time. The ATS optimizer refines your output before it goes out the door. Used together, these aren't separate tools — they're stages of a loop you can keep improving.
                </p>
                <p>
                  This is true whether you're a student applying for your first internship, a recent graduate trying to break into a competitive field, or an experienced professional looking for a lateral move or a step up. The tools flex to where you are. What matters is using them as a connected system rather than a scattered toolbox.
                </p>

                {/* Loop Flowchart representation */}
                <div className="card-premium p-4 sm:p-5 bg-card flex flex-col sm:flex-row items-center justify-between gap-3 border-border/60 w-full animate-in fade-in">
                  <div className="flex items-center gap-1.5 bg-muted/40 p-2 rounded-lg border border-border/30 w-full sm:w-auto justify-center sm:justify-start">
                    <FileText className="w-3.5 h-3.5 text-primary" />
                    <span className="text-[10px] font-semibold">1. Resume Input</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground rotate-90 sm:rotate-0" />
                  <div className="flex items-center gap-1.5 bg-muted/40 p-2 rounded-lg border border-border/30 w-full sm:w-auto justify-center sm:justify-start">
                    <Cpu className="w-3.5 h-3.5 text-primary" />
                    <span className="text-[10px] font-semibold">2. Match Filtering</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground rotate-90 sm:rotate-0" />
                  <div className="flex items-center gap-1.5 bg-muted/40 p-2 rounded-lg border border-border/30 w-full sm:w-auto justify-center sm:justify-start">
                    <BarChart3 className="w-3.5 h-3.5 text-primary" />
                    <span className="text-[10px] font-semibold">3. Telemetry</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-muted-foreground rotate-90 sm:rotate-0" />
                  <div className="flex items-center gap-1.5 bg-primary/5 p-2 rounded-lg border border-primary/20 w-full sm:w-auto text-primary font-semibold justify-center sm:justify-start">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span className="text-[10px]">4. ATS Optimization</span>
                  </div>
                </div>
              </section>

              {/* SECTION 8: CONCLUSION */}
              <section className="pt-6 border-t border-border/40 space-y-4 animate-in fade-in">
                <h2 className="text-xl sm:text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  The Bottom Line
                </h2>
                <p>
                  A job search doesn't have to feel like a second job. The fragmentation, the repetitive searching, the guesswork about fit — none of that is a necessary part of finding your next role. It's just what happens when the tools haven't caught up to how scattered the job market has become.
                </p>
                <p className="font-bold text-foreground">
                  Gohyred brings the market back into one place, and puts AI to work on the parts of the search that used to eat your time without moving you forward. One search. Every opportunity. That's not just a tagline — it's the actual shift in how job searching should work.
                </p>
              </section>
            </div>

            {/* Right Column: Sticky Sidebar (takes 4 cols, hidden on mobile/tablet, shown on lg screens) */}
            <div className="lg:col-span-4 space-y-6 lg:sticky lg:top-24 hidden lg:block animate-in fade-in">
              
              {/* Author Info Card */}
              <div className="card-premium p-6 bg-card border-border/80 shadow-sm space-y-4">
                <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block">Author Insights</span>
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center border border-primary/20 shrink-0 text-sm">
                    {REAL_POST.author.avatar}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-foreground leading-tight">{REAL_POST.author.name}</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">{REAL_POST.author.role}</p>
                  </div>
                </div>
              </div>

              {/* Share Card */}
              <div className="card-premium p-6 bg-card border-border/80 shadow-sm space-y-3">
                <span className="text-[10px] font-bold text-muted-foreground/80 uppercase tracking-wider block">Share Article</span>
                <div className="flex items-center gap-3">
                  <button 
                    onClick={handleCopyLink}
                    className="flex-1 py-2 px-3 rounded-xl border border-border bg-muted/40 hover:bg-muted/80 text-xs font-semibold text-foreground flex items-center justify-center gap-1.5 cursor-pointer relative"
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

          {/* Checklist for Mobile Viewports (Appears under the main text on mobile/tablet) */}
          <div className="mt-12 lg:hidden space-y-6">
            
            {/* Checklist Box */}
            <div className="card-premium p-5 bg-card border-border/80 shadow-sm space-y-4">
              <h3 className="text-base font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Getting Started Checklist
              </h3>
              <div className="space-y-2">
                {checklist.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => toggleCheck(item.id)}
                    className={`p-3 rounded-xl border transition-all duration-200 flex items-start gap-3 cursor-pointer select-none text-xs ${
                      item.checked
                        ? 'border-emerald-500/20 bg-emerald-500/[0.01] text-muted-foreground'
                        : 'border-border bg-background hover:bg-muted/30'
                    }`}
                  >
                    <div className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center transition-all duration-200 shrink-0 ${
                      item.checked
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-border/80 bg-background'
                    }`}>
                      {item.checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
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

            {/* Author details box */}
            <div className="card-premium p-5 bg-card border-border/80 shadow-sm flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center border border-primary/20 shrink-0 text-xs">
                {REAL_POST.author.avatar}
              </div>
              <div>
                <p className="text-xs font-bold text-foreground leading-none">{REAL_POST.author.name}</p>
                <p className="text-[10px] text-muted-foreground mt-1 leading-none">{REAL_POST.author.role}</p>
              </div>
            </div>
          </div>

          {/* FOOTER CTA SECTION */}
          <section className="mt-16 pt-12 border-t border-border/60 text-center">
            <div className="card-premium p-6 sm:p-10 md:p-12 bg-gradient-to-br from-card to-primary/[0.01] border-primary/20 relative overflow-hidden shadow-xl">
              <div className="absolute top-0 right-0 w-48 h-48 bg-primary/5 rounded-full blur-3xl" />
              <div className="relative z-10 space-y-6">
                <h3 className="text-2xl sm:text-3xl font-extrabold" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Start Job Hunting Smarter Today
                </h3>
                <p className="text-muted-foreground text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
                  Aggregated live jobs, AI compatibility scores, automated tracking, and ATS optimization tools. Everything you need in one dashboard.
                </p>
                
                <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
                  {isSignedIn ? (
                    <Link href="/dashboard" className="w-full sm:w-auto">
                      <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                        Go to Dashboard
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    </Link>
                  ) : (
                    <Link href="/sign-up" prefetch={false} className="w-full sm:w-auto">
                      <Button size="lg" className="w-full sm:w-auto rounded-xl font-bold px-8 shadow-md cursor-pointer">
                        Get Started Free
                        <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    </Link>
                  )}
                  <Link href="/jobs" prefetch={false} className="w-full sm:w-auto">
                    <Button size="lg" variant="outline" className="w-full sm:w-auto rounded-xl font-semibold px-8 cursor-pointer">
                      Browse Jobs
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
            Career Insights & <span className="gradient-brand-text">AI Strategies</span>
          </h1>
          
          <p className="text-muted-foreground text-lg leading-relaxed">
            Stay ahead of the curve with expert tips on resume optimization, automated job matching, and navigation strategies for the modern employment landscape.
          </p>
        </div>

        {/* Featured Article Box - REPLICATING USER PREFERENCE */}
        <div className="max-w-5xl mx-auto">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="card-premium overflow-hidden shadow-sm flex flex-col md:flex-row items-stretch border border-border/80 dark:border-border/50 transition-all duration-300 group"
          >
            
            {/* Left Side: Post details */}
            <div className="p-6 sm:p-8 flex flex-col justify-between flex-1">
              <div>
                <div className="flex items-center gap-3 text-xs text-muted-foreground/60 font-semibold mb-4">
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {REAL_POST.date}
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {REAL_POST.readTime}
                  </span>
                </div>

                <h3 
                  className="text-xl sm:text-2xl font-extrabold mb-4 uppercase text-foreground dark:text-white group-hover:text-primary transition-colors duration-300 tracking-wide leading-tight cursor-pointer font-sans"
                  onClick={() => {
                    setSelectedPostId(REAL_POST.id);
                    window.scrollTo(0, 0);
                  }}
                >
                  {REAL_POST.title}
                </h3>

                <p className="text-muted-foreground text-sm leading-relaxed mb-4">
                  {REAL_POST.excerpt}
                </p>
              </div>

              {/* Author information */}
              <div className="flex items-center gap-2 pt-4 border-t border-border/30 mt-4">
                <div className="w-7 h-7 rounded-full bg-primary/10 text-primary text-[10px] font-bold flex items-center justify-center border border-primary/20 shrink-0">
                  {REAL_POST.author.avatar}
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-foreground truncate leading-none">{REAL_POST.author.name}</p>
                  <p className="text-[9px] text-muted-foreground truncate mt-0.5">{REAL_POST.author.role}</p>
                </div>
              </div>
            </div>

            {/* Right Side: Action Container Button */}
            <div 
              onClick={() => {
                setSelectedPostId(REAL_POST.id);
                window.scrollTo(0, 0);
              }}
              className="md:w-[280px] min-h-[180px] md:min-h-auto border-t md:border-t-0 md:border-l border-border/80 bg-transparent hover:bg-muted/30 rounded-r-none md:rounded-r-2xl flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-colors duration-300 shrink-0 group/btn"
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
        </div>

      </div>
    </div>
  );
}
