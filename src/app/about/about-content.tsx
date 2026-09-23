'use client';

import { Search, ArrowRight, Check, Layers, FileSearch, Radar, MapPin, TrendingUp, Zap, UsersRound } from 'lucide-react';
import { motion, type Variants } from 'framer-motion';
import Link from 'next/link';
import { useAuth } from '@clerk/nextjs';
import { SourceLogo } from '@/components/source-logo';
import {
  ABOUT_STATS,
  BEYOND_SEARCH,
  WHO_ITS_FOR,
  WHY_CHOOSE_US,
  DIAGRAM_STATS,
  DIAGRAM_SEARCH,
  JOB_SOURCES,
} from './about-data';

const DiagramContent = ({ compact = false }: { compact?: boolean }) => (
  <>
    {/* Radial ambient glow */}
    <div
      className="absolute inset-0 pointer-events-none rounded-3xl"
      style={{
        background:
          'radial-gradient(ellipse 70% 60% at 52% 50%, rgba(59,130,246,0.08) 0%, transparent 70%)',
        zIndex: 0,
      }}
    />

    {/* SVG connector paths */}
    <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 1 }}>
      <path d={compact ? "M 178 72 C 210 115, 238 148, 252 168" : "M 223 90 C 263 144, 298 185, 315 210"}
        fill="none" stroke="rgba(99,140,255,0.38)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 2.8s linear infinite' }} />
      <path d={compact ? "M 295 82 C 290 112, 286 140, 274 168" : "M 369 103 C 363 140, 358 175, 343 210"}
        fill="none" stroke="rgba(99,140,255,0.38)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 2.8s linear infinite reverse' }} />
      <path d={compact ? "M 388 76 C 362 115, 340 145, 310 168" : "M 485 95 C 453 144, 425 181, 388 210"}
        fill="none" stroke="rgba(99,140,255,0.30)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 3s linear infinite' }} />
      <path d={compact ? "M 148 224 C 165 220, 195 216, 220 214" : "M 185 280 C 206 275, 244 270, 275 268"}
        fill="none" stroke="rgba(99,140,255,0.35)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 2.6s linear infinite reverse' }} />
      <path d={compact ? "M 378 214 C 392 215, 408 218, 432 218" : "M 473 268 C 490 269, 510 273, 540 273"}
        fill="none" stroke="rgba(99,140,255,0.30)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 3.1s linear infinite' }} />
      <path d={compact ? "M 240 295 C 220 325, 198 350, 172 368" : "M 300 369 C 275 406, 248 438, 215 460"}
        fill="none" stroke="rgba(99,140,255,0.28)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 2.9s linear infinite' }} />
      <path d={compact ? "M 292 295 C 312 325, 338 348, 360 365" : "M 365 369 C 390 406, 423 435, 450 456"}
        fill="none" stroke="rgba(99,140,255,0.25)" strokeWidth="1.5" strokeDasharray="5 4"
        style={{ animation: 'dashMove 3.2s linear infinite reverse' }} />
    </svg>

    {/* 1. Jobs from everywhere — top-left */}
    <motion.div className="absolute" style={{ top: compact ? 18 : 32, left: compact ? 10 : 35, zIndex: 3 }}
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.1 }, y: { duration: 4, repeat: Infinity, ease: 'easeInOut' } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 176 }}>
        <div className="flex items-center gap-1.5 mb-2">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="#3b82f6"><path d="M13 2L4.5 13.5H11L10 22L20.5 10.5H14L13 2Z" /></svg>
          <span className="text-[11px] font-semibold text-foreground">Jobs from everywhere</span>
        </div>
        <div className="flex items-center gap-1.5 mb-2">
          <div className="w-6 h-6 rounded-md flex items-center justify-center" style={{ background: '#0077b5' }}>
            <span className="text-white text-[8px] font-extrabold">in</span>
          </div>
          <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{ background: '#003a9b' }}>
            <span className="text-white text-[9px] font-bold">i</span>
          </div>
          <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{ background: '#ff7555' }}>
            <span className="text-white text-[8px] font-bold">N</span>
          </div>
          <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{ background: '#e84393' }}>
            <span className="text-white text-[8px] font-bold">F</span>
          </div>
          <div className="w-6 h-6 rounded-full bg-muted border border-border/60 flex items-center justify-center">
            <span className="text-muted-foreground text-[10px] font-bold">+</span>
          </div>
        </div>
        <p className="text-[9px] text-muted-foreground">Multiple platforms. One search.</p>
      </div>
    </motion.div>

    {/* 2. AI Resume Score — top-center */}
    <motion.div className="absolute" style={{ top: compact ? 10 : 24, left: compact ? 208 : 280, zIndex: 3 }}
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      transition={{ opacity: { duration: 0.6, delay: 0.3 }, y: { duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay: 0.5 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 158 }}>
        <div className="flex items-center gap-1.5 mb-1">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14,2 14,8 20,8" />
          </svg>
          <span className="text-[10px] font-semibold text-foreground">AI Resume Score</span>
        </div>
        <div className="flex items-end gap-2 mb-1">
          <p className="text-[22px] font-extrabold leading-none text-foreground">
            <span className="text-primary">{DIAGRAM_STATS.aiResumeScore}</span>
            <span className="text-muted-foreground text-sm font-normal">/100</span>
          </p>
          <span className="mb-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-green-500/15 text-green-500 border border-green-500/25">+8 pts</span>
        </div>
        <p className="text-[9px] text-muted-foreground">Get personalized suggestions</p>
      </div>
    </motion.div>

    {/* 3. Company Careers — top-right */}
    <motion.div className="absolute" style={{ top: compact ? 16 : 32, right: compact ? 8 : 31, zIndex: 3 }}
      initial={{ opacity: 0, x: 14 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.4 }, y: { duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 1 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 168 }}>
        <div className="flex items-center gap-1.5 mb-2">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18M15 3v18M3 9h18M3 15h18" />
          </svg>
          <span className="text-[11px] font-semibold text-foreground">Company Careers</span>
        </div>
        <div className="flex items-center gap-1.5 mb-2">
          <div className="w-6 h-6 rounded-md flex items-center justify-center" style={{ background: '#ff9900' }}>
            <span className="text-white text-[9px] font-extrabold">a</span>
          </div>
          <div className="w-6 h-6 rounded-md bg-white border border-gray-200 flex items-center justify-center">
            <svg width="13" height="13" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
          </div>
          <div className="w-6 h-6 rounded-md bg-white border border-gray-200 flex items-center justify-center overflow-hidden">
            <svg width="13" height="13" viewBox="0 0 21 21">
              <rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
          </div>
          <div className="w-6 h-6 rounded-full bg-muted border border-border/60 flex items-center justify-center">
            <span className="text-muted-foreground text-[10px] font-bold">+</span>
          </div>
        </div>
        <p className="text-[9px] text-muted-foreground">Direct from company career pages</p>
      </div>
    </motion.div>

    {/* 4. Remote Opportunities — left-middle */}
    <motion.div className="absolute" style={{ top: compact ? 185 : 242, left: compact ? 6 : 25, zIndex: 3 }}
      initial={{ opacity: 0, x: -14 }}
      animate={{ opacity: 1, y: [0, 6, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.5 }, y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 140 }}>
        <div className="flex items-center gap-1.5 mb-1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
            <path d="M5 12.55a11 11 0 0 1 14.08 0" /><path d="M1.42 9a16 16 0 0 1 21.16 0" />
            <path d="M8.53 16.11a6 6 0 0 1 6.95 0" /><circle cx="12" cy="20" r="1" fill="#3b82f6" />
          </svg>
          <span className="text-[11px] font-semibold text-foreground">Remote Opportunities</span>
        </div>
        <p className="text-[22px] font-extrabold text-foreground leading-tight mb-0.5">10,000+</p>
        <p className="text-[9px] text-muted-foreground">Work from anywhere</p>
      </div>
    </motion.div>

    {/* 5. GOHYRED AI — centre card */}
    <motion.div className="absolute" style={{ top: compact ? 158 : 211, left: compact ? 118 : 180, width: 256, zIndex: 4 }}
      initial={{ opacity: 0, scale: 0.93, y: 12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="bg-card border border-primary/50 rounded-2xl p-4 shadow-2xl relative overflow-hidden"
        style={{ boxShadow: '0 0 22px rgba(59,130,246,0.14)' }}>
        <motion.div className="absolute inset-0 rounded-2xl pointer-events-none"
          animate={{ opacity: [0, 0.55, 0] }}
          transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
          style={{ background: 'radial-gradient(ellipse 80% 60% at 50% 50%, rgba(59,130,246,0.12) 0%, transparent 70%)' }}
        />
        <div className="flex items-center justify-between mb-2.5 relative z-10">
          <div className="flex items-center gap-1.5">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="#3b82f6">
              <path d="M12 2l2.09 6.26L20 10l-5.91 3.74L16.18 20 12 16.27 7.82 20l2.09-6.26L4 10l5.91-1.74z" />
            </svg>
            <span className="text-[11px] font-extrabold tracking-wide text-foreground uppercase">Gohyred AI</span>
          </div>
          <span className="text-[8px] text-muted-foreground leading-tight text-right">One Search.<br />More Opportunities.</span>
        </div>
        <div className="flex items-center gap-2 bg-muted/40 dark:bg-white/5 rounded-xl px-3 py-2 mb-2.5 border border-border/40 relative z-10">
          <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
          <span className="text-[11px] text-muted-foreground flex-1 truncate">{DIAGRAM_SEARCH.query}</span>
          <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center flex-shrink-0">
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3">
              <path d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </div>
        </div>
        <div className="flex gap-1.5 flex-wrap relative z-10">
          {DIAGRAM_SEARCH.filters.map((label) => (
            <span key={label} className="px-2 py-0.5 rounded-full text-[9px] font-medium text-primary border border-primary/40 bg-primary/5">
              {label}
            </span>
          ))}
        </div>
      </div>
    </motion.div>

    {/* 6. Startup Radar — right-middle */}
    <motion.div className="absolute" style={{ top: compact ? 176 : 233, right: compact ? 4 : 20, zIndex: 3 }}
      initial={{ opacity: 0, x: 14 }}
      animate={{ opacity: 1, y: [0, -5, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.6 }, y: { duration: 4.8, repeat: Infinity, ease: 'easeInOut', delay: 1.2 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 118, maxWidth: 118 }}>
        <div className="flex items-center gap-1.5 mb-1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="2">
            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" />
          </svg>
          <span className="text-[11px] font-semibold text-foreground">Startup Radar</span>
        </div>
        <p className="text-[20px] font-extrabold text-foreground leading-tight mb-1">
          183 <span className="text-sm font-semibold text-muted-foreground">Startups</span>
        </p>
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-bold bg-primary/10 text-primary border border-primary/25 mb-1.5">
          42 Actively Hiring
        </span>
        <p className="text-[9px] text-muted-foreground leading-tight">Discover high-growth startups near you.</p>
      </div>
    </motion.div>

    {/* 7. Skills Match — bottom-left */}
    <motion.div className="absolute" style={{ bottom: compact ? 10 : 29, left: compact ? 8 : 30, zIndex: 3 }}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: [0, 5, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.7 }, y: { duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 0.6 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 158 }}>
        <div className="flex items-center gap-1.5 mb-1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
            <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" fill="#3b82f6" />
          </svg>
          <span className="text-[11px] font-semibold text-foreground">Skills Match</span>
        </div>
        <p className="text-[22px] font-extrabold text-foreground leading-none mb-2">{DIAGRAM_STATS.skillsMatch}</p>
        <div className="space-y-0.5 mb-1.5">
          {['React', 'Node.js', 'System Design', 'Problem Solving'].map((skill) => (
            <div key={skill} className="flex items-center justify-between gap-4">
              <span className="text-[9px] text-muted-foreground">{skill}</span>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#22c55e" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
          ))}
        </div>
        <p className="text-[9px] text-green-500 font-semibold">{"You're a strong match!"}</p>
      </div>
    </motion.div>

    {/* 8. AI-Matched Jobs — bottom-right */}
    <motion.div className="absolute" style={{ bottom: compact ? 18 : 33, right: compact ? 8 : 28, zIndex: 3 }}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: [0, 7, 0] }}
      transition={{ opacity: { duration: 0.5, delay: 0.8 }, y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 1.0 } }}
    >
      <div className="bg-card border border-border/60 rounded-2xl px-3 py-2.5 shadow-xl" style={{ minWidth: 148 }}>
        <div className="flex items-center gap-1.5 mb-1">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#3b82f6" strokeWidth="2">
            <rect x="2" y="7" width="20" height="14" rx="2" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
          </svg>
          <span className="text-[11px] font-semibold text-foreground">AI-Matched Jobs</span>
        </div>
        <div className="flex items-end gap-2 mb-1">
          <p className="text-[22px] font-extrabold text-foreground leading-none">{DIAGRAM_STATS.matchingJobs}</p>
          <span className="mb-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-green-500/15 text-green-500 border border-green-500/25">↑ 12%</span>
        </div>
        <p className="text-[9px] text-muted-foreground">Fresh opportunities daily</p>
      </div>
    </motion.div>
  </>
);

interface AboutContentProps {
  /** Server-rendered team section (admin-managed data, fetched on the server). */
  teamSection?: React.ReactNode;
}

export default function AboutContent({ teamSection }: AboutContentProps) {
  const { isSignedIn } = useAuth();

  const containerVariants: Variants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.08 },
    },
  };

  const itemVariants: Variants = {
    hidden: { y: 16, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: { duration: 0.4, ease: 'easeOut' as const },
    },
  };

  const beyondSearch = BEYOND_SEARCH;
  const whoItsFor = WHO_ITS_FOR;
  const whyChooseUs = WHY_CHOOSE_US;

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className="min-h-screen pt-4 pb-16"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6">

        {/* ── Hero (compact premium intro — animation preserved) ── */}
        <motion.div variants={itemVariants} className="mb-12 mt-2">
          <div className="flex flex-col lg:flex-row items-center gap-10 lg:gap-12">

            {/* Left */}
            <div className="flex-1 min-w-0">
              {/* Eyebrow */}
              <div className="flex items-center gap-2 mb-3.5">
                <span className="w-5 h-px bg-primary" />
                <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
                  About Gohyred
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold leading-tight tracking-tight mb-4 text-foreground font-display">
                One Platform.<br />
                <span className="text-primary">Every Opportunity.</span>
              </h1>

              <p className="text-muted-foreground text-sm lg:text-[15px] leading-relaxed mb-5 max-w-xl">
                Gohyred brings opportunities from multiple job portals, company career pages,
                and startup ecosystems together with AI-powered discovery tools — all in one
                place. One search surfaces every relevant role, from the latest openings at
                global companies to emerging startups hiring right now.
              </p>

              {/* Compact feature bullets */}
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 mb-6 max-w-xl">
                {[
                  'Aggregated from 10+ job portals',
                  'Direct company career pages',
                  'Curated startup opportunities',
                  'AI-powered job discovery & resume tools',
                  'Startup Radar — explore hiring startups',
                  'Fresh opportunities, updated daily',
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2 text-[13px] text-foreground/90">
                    <Check className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                    {point}
                  </li>
                ))}
              </ul>

              {/* Mobile Diagram */}
              <div className="lg:hidden w-full flex justify-center mb-8 overflow-hidden">
                {/* Wrapper sized appropriately for the scaled content */}
                <div className="relative w-[308px] h-[278px] sm:w-[448px] sm:h-[404px] flex-shrink-0">
                  {/* Fixed container, centered and scaled */}
                  <div
                    className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 scale-[0.616] sm:scale-[0.896]"
                    style={{ width: '500px', height: '440px' }}
                  >
                    <DiagramContent compact={true} />
                  </div>
                </div>
              </div>

              {/* CTAs */}
              <div className="flex flex-wrap gap-3">
                <Link
                  href="/jobs"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary
                             text-white font-semibold text-[13px] hover:opacity-90 transition-opacity"
                >
                  Explore Jobs <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/startup-radar"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border
                             border-border text-foreground font-semibold text-[13px]
                             hover:bg-muted/40 dark:hover:bg-muted/20 transition-colors"
                >
                  Explore Startup Radar <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

            </div>

            {/* Right: interactive search diagram (existing animation, unchanged) */}
            <div className="flex-1 min-w-0 hidden lg:flex items-center justify-end xl:pr-4">
              <div className="relative w-[500px] h-[440px] flex-shrink-0 flex items-center justify-center">
                <div className="relative" style={{ width: '625px', height: '550px', transform: 'scale(0.8)', transformOrigin: 'center', flexShrink: 0 }}>
                  <DiagramContent />
                </div>
              </div>
            </div>

          </div>

          {/* ── Stats strip (compact & refined) ── */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.25 }}
            className="mt-10 w-full mx-auto bg-card dark:bg-card/30 rounded-2xl border border-border/60 shadow-sm"
          >
            <div className="grid grid-cols-4 divide-x divide-border/40 px-2 sm:px-6 md:px-10 py-4 sm:py-6 md:py-7">
              {ABOUT_STATS.map((stat) => (
                <div key={stat.label} className="flex flex-col items-center justify-center px-1 sm:px-2 text-center w-full min-w-0">
                  <span className="text-lg sm:text-2xl md:text-[28px] font-bold text-foreground mb-0.5 sm:mb-1 tracking-tight font-display">
                    {stat.value}
                  </span>
                  <span className="text-[10px] sm:text-xs text-muted-foreground font-medium leading-tight text-center">
                    {stat.label}
                  </span>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>

        {/* ── Beyond Search (compact) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
              Beyond Search
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mb-2 tracking-tight text-foreground font-display">
            Everything you need to manage a smarter job hunt
          </h2>
          <p className="text-muted-foreground text-sm mb-8 max-w-2xl">
            Purposeful tools that work together — so every part of your search, from discovery
            to application, stays in one place.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {beyondSearch.map((item, index) => (
              <div
                key={index}
                className="bg-card dark:bg-card/20 border border-border/60 dark:border-border/40
                           rounded-2xl p-5 group flex flex-col hover:shadow-md transition-shadow"
              >
                <div className="w-9 h-9 bg-primary/10 dark:bg-primary/15 rounded-lg flex items-center
                                justify-center mb-4 text-primary">
                  <item.icon className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-sm font-bold mb-1.5 text-foreground font-display">
                  {item.title}
                </h3>
                <p className="text-muted-foreground text-[13px] leading-relaxed flex-1">
                  {item.description}
                </p>
                <div className="mt-4">
                  {item.href ? (
                    <Link href={item.href} className="text-primary text-[13px] font-medium hover:underline inline-flex items-center gap-1">
                      Learn more <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  ) : (
                    <span className="text-muted-foreground/60 text-[13px] font-medium inline-flex items-center gap-1">
                      Learn more <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── Who It's For (compact) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
              Who It's For
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mb-2 tracking-tight text-foreground font-display">
            Built for every career stage
          </h2>
          <p className="text-muted-foreground text-sm mb-8">
            Whether you're starting out or taking your next big step, Gohyred is built around you.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {whoItsFor.map((item, index) => (
              <div
                key={index}
                className="bg-card dark:bg-card/20 border border-border/60 dark:border-border/40
                           rounded-2xl p-5 flex flex-col hover:shadow-md transition-shadow"
              >
                <div className="w-9 h-9 bg-primary/10 dark:bg-primary/15 rounded-lg flex items-center
                                justify-center mb-4 text-primary">
                  <item.icon className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-sm font-bold mb-1.5 text-foreground font-display">
                  {item.title}
                </h3>
                <p className="text-muted-foreground text-[13px] leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── Jobs from everywhere, in one place (original source logos) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
              Sources
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mb-2 tracking-tight text-foreground font-display">
            Jobs from everywhere, in one place
          </h2>
          <p className="text-muted-foreground text-sm mb-8 max-w-2xl">
            Gohyred brings opportunities together from the platforms you already trust —
            so you search once instead of ten times.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
            {JOB_SOURCES.map((source) => (
              <div
                key={source.key}
                className="flex flex-col items-center gap-2.5 bg-card dark:bg-card/20
                           border border-border/60 dark:border-border/40 rounded-xl px-3 py-4
                           hover:border-primary/30 hover:shadow-sm transition-all"
              >
                <SourceLogo source={source.key} size={28} decorative />
                <span className="text-xs font-medium text-foreground text-center leading-tight">
                  {source.label}
                </span>
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── Startup Radar feature block ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="relative overflow-hidden bg-card dark:bg-card/30 border border-border/60
                          dark:border-border/40 rounded-3xl shadow-sm">
            {/* Very light tint + glow line */}
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.04] to-transparent pointer-events-none" />

            <div className="relative z-10 flex flex-col lg:flex-row items-center gap-8 p-7 sm:p-10">
              {/* Copy */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
                    Startup Radar
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold mb-3 tracking-tight text-foreground font-display">
                  Discover fast-growing startups before anyone else
                </h2>
                <p className="text-muted-foreground text-sm leading-relaxed mb-6 max-w-lg">
                  An interactive map of emerging companies and tech corridors — explore startup
                  opportunities, see who's actively hiring, and reach official career pages
                  directly.
                </p>

                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 mb-7">
                  {[
                    'Interactive startup map & directory',
                    'Filter by funding stage and hiring status',
                    'Emerging companies across tech hubs',
                    'Direct links to official career pages',
                  ].map((point) => (
                    <li key={point} className="flex items-start gap-2 text-[13px] text-foreground/90">
                      <Check className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                      {point}
                    </li>
                  ))}
                </ul>

                <div className="flex justify-center sm:justify-start">
                  <Link
                    href="/startup-radar"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-primary
                               text-white font-semibold text-[13px] hover:opacity-90 transition-opacity"
                  >
                    Open Startup Radar <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Visual mini-panel (static, mirrors the live map's language) */}
              <div className="flex-1 w-full max-w-sm">
                <div className="bg-card border border-border/60 rounded-2xl p-5 shadow-lg relative overflow-hidden">
                  <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.05] via-transparent to-emerald-500/[0.04] pointer-events-none" />
                  <div className="relative z-10">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-2">
                        <Radar className="w-4 h-4 text-primary" />
                        <span className="text-xs font-bold text-foreground">Startup Radar</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">Delhi NCR · Live</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 mb-4">
                      {[
                        { icon: MapPin, label: 'Tech corridors', value: '5' },
                        { icon: TrendingUp, label: 'Startups mapped', value: '350+' },
                        { icon: Zap, label: 'Actively hiring', value: 'Live' },
                        { icon: Check, label: 'Direct career links', value: '100%' },
                      ].map((cell) => (
                        <div key={cell.label} className="rounded-xl border border-border/50 bg-muted/20 px-3 py-2.5">
                          <cell.icon className="w-3.5 h-3.5 text-primary mb-1.5" />
                          <p className="text-sm font-bold text-foreground leading-none">{cell.value}</p>
                          <p className="text-[10px] text-muted-foreground mt-1">{cell.label}</p>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 rounded-xl border border-border/50 bg-background/60 px-3 py-2">
                      <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="text-[11px] text-muted-foreground">Search startups, sectors, corridors…</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── What We Do (compact) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <h2 className="text-xl sm:text-2xl font-bold mb-8 text-center text-foreground font-display">
            What We Do
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

            {/* Unified Job Search */}
            <div className="bg-card dark:bg-card/30 border border-border/60
                            dark:border-border/40 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 bg-primary/10 rounded-lg flex items-center justify-center mb-4 text-primary">
                  <Layers className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-base font-bold mb-2 text-foreground font-display">
                  Unified Job Search
                </h3>
                <p className="text-muted-foreground text-[13px] leading-relaxed mb-4">
                  Explore opportunities from multiple trusted job portals and company career pages,
                  all from one place.
                </p>
              </div>
              <ul className="space-y-1.5">
                {['Jobs from multiple trusted sources', 'Real-time opportunity discovery', 'Smart filtering and search'].map((it) => (
                  <li key={it} className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
            </div>

            {/* AI Resume Matching */}
            <div className="bg-card dark:bg-card/30 border border-border/60
                            dark:border-border/40 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 bg-primary/10 rounded-lg flex items-center justify-center mb-4 text-primary">
                  <FileSearch className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-base font-bold mb-2 text-foreground font-display">
                  AI Resume Matching
                </h3>
                <p className="text-muted-foreground text-[13px] leading-relaxed mb-4">
                  Our AI analyzes your resume, understands your skills, and surfaces roles that
                  genuinely match your profile.
                </p>
              </div>
              <ul className="space-y-1.5">
                {['Intelligent skill matching', 'Personalized recommendations', 'Better job relevance'].map((it) => (
                  <li key={it} className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
            </div>

            {/* Interactive Startup Radar */}
            <div className="bg-card dark:bg-card/30 border border-border/60
                            dark:border-border/40 rounded-2xl p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="w-9 h-9 bg-primary/10 rounded-lg flex items-center justify-center mb-4 text-primary">
                  <Radar className="w-[18px] h-[18px]" />
                </div>
                <h3 className="text-base font-bold mb-2 text-foreground font-display">
                  Startup Radar Map
                </h3>
                <p className="text-muted-foreground text-[13px] leading-relaxed mb-4">
                  Discover fast-growing startups across tech hubs. Filter by funding stage, office locations, and live hiring openings.
                </p>
              </div>
              <ul className="space-y-1.5">
                {['Interactive geo-cluster mapping', 'Funding stage & hiring filters', 'Direct official career links'].map((it) => (
                  <li key={it} className="flex items-center gap-2 text-[13px] text-muted-foreground">
                    <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
            </div>

          </div>
        </motion.div>

        {/* ── Mission & Vision (compact) ── */}
        <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-16">
          <div className="bg-card dark:bg-card/30 border border-border/60
                          dark:border-border/40 rounded-2xl p-7 shadow-sm">
            <h2 className="text-base font-bold mb-2.5 gradient-brand-text inline-block font-display">
              Our Mission
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              To simplify the job search by bringing trusted opportunities, smart tools, and
              AI-powered insights together in one reliable platform.
            </p>
          </div>
          <div className="bg-card dark:bg-card/30 border border-border/60
                          dark:border-border/40 rounded-2xl p-7 shadow-sm">
            <h2 className="text-base font-bold mb-2.5 gradient-brand-text inline-block font-display">
              Our Vision
            </h2>
            <p className="text-muted-foreground text-sm leading-relaxed">
              To become the most trusted destination for job discovery — helping people find
              meaningful work and build better careers.
            </p>
          </div>
        </motion.div>

        {/* ── Why Choose Gohyred (compact) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
              Why Choose Gohyred
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold mb-8 tracking-tight text-foreground font-display">
            Why choose Gohyred?
          </h2>

          <div className="border border-border/50 dark:border-border/30 rounded-2xl overflow-hidden">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
              {whyChooseUs.map((item, index) => {
                const isLastRow = index >= 3;
                const isLastCol = (index + 1) % 3 === 0;
                return (
                  <div
                    key={index}
                    className={`p-5 flex flex-col
                      ${!isLastRow ? 'border-b border-border/50 dark:border-border/30' : ''}
                      ${!isLastCol ? 'lg:border-r border-border/50 dark:border-border/30' : ''}
                      hover:bg-muted/30 dark:hover:bg-muted/10 transition-colors`}
                  >
                    <div className="w-9 h-9 bg-primary/10 dark:bg-primary/15 rounded-lg flex
                                    items-center justify-center mb-3.5 text-primary">
                      <item.icon className="w-[18px] h-[18px]" />
                    </div>
                    <h3 className="text-sm font-bold mb-1.5 text-foreground font-display">
                      {item.title}
                    </h3>
                    <p className="text-muted-foreground text-[13px] leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>

        {/* ── Meet the Team (admin-managed, server-rendered) ── */}
        {teamSection && (
          <motion.div variants={itemVariants} className="mb-16">
            {teamSection}
          </motion.div>
        )}

        {/* ── Join Our Journey (careers CTA) ── */}
        <motion.div variants={itemVariants} className="mb-16">
          <div className="relative overflow-hidden rounded-[2rem] border border-border/70 bg-gradient-to-br from-blue-50/90 via-white to-blue-100/50 dark:from-blue-500/10 dark:via-card/40 dark:to-blue-500/5 shadow-sm">
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-tr from-primary/[0.05] to-transparent pointer-events-none" />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center gap-8 md:gap-12 p-8 sm:p-10 md:p-12">
              <div className="flex-1">
                <div className="flex items-center gap-2.5 mb-3">
                  <span className="w-9 h-9 rounded-xl bg-primary/10 dark:bg-primary/15 flex items-center justify-center text-primary">
                    <UsersRound className="w-[18px] h-[18px]" />
                  </span>
                  <span className="text-[11px] font-bold tracking-[0.18em] uppercase text-primary">
                    Join Our Journey
                  </span>
                </div>
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground font-display">
                  Ready to build the future of job search?
                </h2>
                <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed max-w-xl">
                  We're always looking for passionate builders, creators and problem-solvers to join
                  Gohyred and make a bigger impact together.
                </p>
              </div>

              <div className="flex justify-center md:block md:flex-shrink-0">
                <Link
                  href="/join-the-team"
                  className="group inline-flex items-center gap-2 px-7 py-3 rounded-full bg-primary text-white font-semibold text-sm shadow-lg shadow-primary/20 transition-all hover:opacity-90 hover:shadow-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2"
                >
                  Join Our Team
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </Link>
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── CTA Banner (compact) ── */}
        <motion.div variants={itemVariants} className="mt-16 mb-8">
          <div className="relative overflow-hidden bg-card dark:bg-card/30 border border-border/70
                          dark:border-border/50 rounded-3xl px-8 py-12 text-center shadow-sm">
            {/* Glow line */}
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />

            <div className="relative z-10">
              <h2 className="text-xl sm:text-2xl font-bold mb-3 tracking-tight text-foreground font-display">
                Ready to find your dream job?
              </h2>
              <p className="text-muted-foreground text-sm max-w-xl mx-auto mb-7 leading-relaxed">
                Discover relevant opportunities, build a stronger profile, and take control of your
                career journey with Gohyred.
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                <Link
                  href="/jobs"
                  className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-primary
                             text-white font-semibold text-[13px] hover:opacity-90 transition-opacity"
                >
                  Explore Jobs <ArrowRight className="w-4 h-4" />
                </Link>
                {!isSignedIn && (
                  <Link
                    href="/sign-up"
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full border
                               border-border/80 text-foreground font-semibold text-[13px]
                               hover:bg-muted/40 dark:hover:bg-muted/20 transition-colors"
                  >
                    Create Free Account
                  </Link>
                )}
              </div>
            </div>
          </div>
        </motion.div>

      </div>
    </motion.div>
  );
}
