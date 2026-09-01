'use client';

import { Search, ArrowRight, Check, Layers, Lightbulb } from 'lucide-react';
import { motion, type Variants } from 'framer-motion';
import Link from 'next/link';
import {
  ABOUT_STATS,
  BEYOND_SEARCH,
  WHO_ITS_FOR,
  WHY_CHOOSE_US,
  DIAGRAM_STATS,
  DIAGRAM_SEARCH,
} from './about-data';

export default function AboutContent() {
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
      transition: { duration: 0.4, ease: 'easeOut' as any },
    },
  };

  const stats = ABOUT_STATS;
  const beyondSearch = BEYOND_SEARCH;
  const whoItsFor = WHO_ITS_FOR;
  const whyChooseUs = WHY_CHOOSE_US;

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={containerVariants}
      className="min-h-screen pt-12 pb-16"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6">

        {/* ── Hero ── */}
        <motion.div variants={itemVariants} className="mb-20 mt-4">
          <div className="flex flex-col lg:flex-row items-center gap-12">

            {/* Left */}
            <div className="flex-1 min-w-0">
              {/* Eyebrow */}
              <div className="flex items-center gap-2 mb-6">
                <span className="w-5 h-px bg-primary" />
                <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">
                  About Gohyred
                </span>
              </div>

              <h1
                className="text-5xl md:text-6xl font-extrabold leading-tight tracking-tight mb-6 text-foreground"
                style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
              >
                Your Career Journey<br />
                Starts With{' '}
                <span className="text-primary">One<br />Search</span>
              </h1>

              <p className="text-muted-foreground text-lg leading-relaxed mb-8 max-w-xl">
                Gohyred brings jobs, skills, resume insights, and career tools together in one
                intelligent platform — so you can spend less time searching and more time getting
                hired.
              </p>

              {/* Feature pills */}
              <div className="flex flex-wrap gap-3 mb-8">
                {['AI-Powered Insights', 'Unified Job Search', 'Built for Every Career Stage'].map((pill) => (
                  <span
                    key={pill}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-full text-sm
                               font-medium bg-muted/60 dark:bg-muted/30 text-foreground
                               border border-border/60 dark:border-border/40"
                  >
                    {pill}
                  </span>
                ))}
              </div>

              {/* CTAs */}
              <div className="flex flex-wrap gap-4">
                <Link
                  href="/jobs"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-primary
                             text-white font-semibold text-sm hover:opacity-90 transition-opacity"
                >
                  Explore Jobs <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/#how-it-works"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full border
                             border-border text-foreground font-semibold text-sm
                             hover:bg-muted/40 dark:hover:bg-muted/20 transition-colors"
                >
                  See How It Works <ArrowRight className="w-4 h-4" />
                </Link>
              </div>

            </div>

            {/* Right: interactive search diagram */}
            <div className="flex-1 min-w-0 hidden lg:flex items-center justify-end xl:pr-4">
              {/* Fixed 560×480 diagram canvas — centered in the right column */}
              <div className="relative" style={{ width: '560px', height: '480px', flexShrink: 0 }}>

                {/* Radial glow */}
                <div className="absolute inset-0 pointer-events-none rounded-3xl"
                  style={{
                    background: 'radial-gradient(ellipse 70% 60% at 55% 50%, rgba(59,130,246,0.07) 0%, transparent 70%)',
                    zIndex: 0,
                  }}
                />

                {/* ── SVG dashed connector paths ── */}
                <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 1 }}>
                  {/* Job Boards → Central card */}
                  <path d="M 105 58 C 120 100, 145 130, 160 165"
                    fill="none" stroke="rgba(99,140,255,0.35)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 2.8s linear infinite' }} />
                  {/* AI Resume Score → Central card */}
                  <path d="M 430 60 C 410 100, 370 135, 340 165"
                    fill="none" stroke="rgba(99,140,255,0.35)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 2.8s linear infinite reverse' }} />
                  {/* Company Pages → Central card */}
                  <path d="M 460 130 C 440 155, 400 165, 370 180"
                    fill="none" stroke="rgba(99,140,255,0.25)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 3s linear infinite' }} />
                  {/* Central card → Matching Jobs */}
                  <path d="M 340 220 C 380 215, 420 215, 448 218"
                    fill="none" stroke="rgba(99,140,255,0.30)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 3.2s linear infinite reverse' }} />
                  {/* Central card → Referral Network */}
                  <path d="M 230 310 C 230 345, 235 370, 245 395"
                    fill="none" stroke="rgba(99,140,255,0.30)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 2.8s linear infinite' }} />
                  {/* Central card → Applications */}
                  <path d="M 310 310 C 360 340, 420 365, 450 385"
                    fill="none" stroke="rgba(99,140,255,0.25)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 3.2s linear infinite' }} />
                  {/* Central card → Skills Match */}
                  <path d="M 120 310 C 100 340, 80 370, 75 395"
                    fill="none" stroke="rgba(99,140,255,0.25)" strokeWidth="1.5" strokeDasharray="6 5"
                    style={{ animation: 'dashMove 2.9s linear infinite reverse' }} />
                </svg>

                {/* ── Job Boards pill — top-left ── */}
                <motion.div className="absolute" style={{ top: 30, left: 20, zIndex: 3 }}
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: [0, -6, 0] }}
                  transition={{ opacity: { duration: 0.5, delay: 0.1 }, y: { duration: 4, repeat: Infinity, ease: 'easeInOut' } }}
                >
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium
                                  bg-card border border-border/60 text-muted-foreground shadow-lg">
                    <svg width="12" height="12" viewBox="0 0 10 10" fill="none">
                      <rect x="0.5" y="0.5" width="3.5" height="3.5" rx="0.5" fill="currentColor" opacity="0.6" />
                      <rect x="5.5" y="0.5" width="3.5" height="3.5" rx="0.5" fill="currentColor" opacity="0.6" />
                      <rect x="0.5" y="5.5" width="3.5" height="3.5" rx="0.5" fill="currentColor" opacity="0.6" />
                      <rect x="5.5" y="5.5" width="3.5" height="3.5" rx="0.5" fill="currentColor" opacity="0.6" />
                    </svg>
                    Job Boards
                  </div>
                </motion.div>

                {/* ── AI Resume Score — top-right ── */}
                <motion.div className="absolute" style={{ top: 20, right: 20, zIndex: 3 }}
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, y: [0, -7, 0] }}
                  transition={{ opacity: { duration: 0.6, delay: 0.3 }, y: { duration: 4.5, repeat: Infinity, ease: 'easeInOut', delay: 0.5 } }}
                >
                  <div className="bg-card border border-border/60 rounded-xl px-4 py-3 shadow-xl" style={{ minWidth: 130 }}>
                    <p className="text-[10px] text-muted-foreground font-medium mb-1">AI Resume Score</p>
                    <p className="text-xl font-bold">
                      <span className="text-primary">{DIAGRAM_STATS.aiResumeScore}</span>
                      <span className="text-muted-foreground text-sm font-normal">/100</span>
                    </p>
                  </div>
                </motion.div>

                {/* ── Company Pages pill — right side ── */}
                <motion.div className="absolute" style={{ top: 108, right: 28, zIndex: 3 }}
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, y: [0, -5, 0] }}
                  transition={{ opacity: { duration: 0.5, delay: 0.4 }, y: { duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 1 } }}
                >
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium
                                  bg-card border border-border/60 text-muted-foreground shadow-lg">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M6 1L2 4v7h3V8h2v3h3V4L6 1z" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" opacity="0.7" />
                    </svg>
                    Company Pages
                  </div>
                </motion.div>

                {/* ── Central search card — center of canvas ── */}
                <motion.div className="absolute" style={{ top: 160, left: 24, width: 300, zIndex: 4 }}
                  initial={{ opacity: 0, scale: 0.92, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ duration: 0.7, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="bg-card border border-border/70 rounded-2xl p-5 shadow-2xl">
                    <p className="text-[9px] font-bold tracking-[0.18em] text-muted-foreground uppercase mb-3">
                      Gohyred Search
                    </p>
                    <div className="flex items-center gap-2 bg-muted/40 dark:bg-white/5 rounded-xl px-3 py-2 mb-3 border border-border/40">
                      <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                      <span className="text-sm text-muted-foreground">{DIAGRAM_SEARCH.query}</span>
                    </div>
                    <div className="flex gap-2">
                      {DIAGRAM_SEARCH.filters.map((label, index) => {
                        const delay = 0.7 + index * 0.15;
                        return (
                          <motion.span key={label}
                            className="px-3 py-1 rounded-full text-xs font-semibold bg-primary/15 text-primary border border-primary/25"
                            initial={{ opacity: 0, scale: 0.7 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ duration: 0.35, delay, ease: 'backOut' }}
                          >
                            {label}
                          </motion.span>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>

                {/* ── Matching Jobs — right of center card ── */}
                <motion.div className="absolute" style={{ top: 190, right: 20, zIndex: 3 }}
                  initial={{ opacity: 0, x: 18 }}
                  animate={{ opacity: 1, y: [0, -8, 0] }}
                  transition={{ opacity: { duration: 0.6, delay: 0.6 }, y: { duration: 5.5, repeat: Infinity, ease: 'easeInOut', delay: 0.2 } }}
                >
                  <div className="bg-card border border-border/60 rounded-xl px-4 py-3 shadow-xl" style={{ minWidth: 115 }}>
                    <p className="text-[10px] text-muted-foreground font-medium mb-1">Matching Jobs</p>
                    <p className="text-2xl font-extrabold text-foreground">{DIAGRAM_STATS.matchingJobs}</p>
                  </div>
                </motion.div>

                {/* ── Skills Match — bottom-left ── */}
                <motion.div className="absolute" style={{ bottom: 68, left: 24, zIndex: 3 }}
                  initial={{ opacity: 0, x: -16 }}
                  animate={{ opacity: 1, y: [0, 7, 0] }}
                  transition={{ opacity: { duration: 0.6, delay: 0.7 }, y: { duration: 4.8, repeat: Infinity, ease: 'easeInOut', delay: 0.8 } }}
                >
                  <div className="bg-card border border-border/60 rounded-xl px-4 py-3 shadow-xl" style={{ minWidth: 100 }}>
                    <p className="text-[10px] text-muted-foreground font-medium mb-1">Skills Match</p>
                    <p className="text-2xl font-extrabold text-foreground">{DIAGRAM_STATS.skillsMatch}</p>
                  </div>
                </motion.div>

                {/* ── Referral Network — bottom-center ── */}
                <motion.div className="absolute" style={{ bottom: 28, left: 190, zIndex: 3 }}
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: [0, 6, 0] }}
                  transition={{ opacity: { duration: 0.5, delay: 0.5 }, y: { duration: 4.2, repeat: Infinity, ease: 'easeInOut', delay: 1.4 } }}
                >
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium
                                  bg-card border border-border/60 text-muted-foreground shadow-lg">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <circle cx="6" cy="3.5" r="1.8" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                      <circle cx="2" cy="9" r="1.4" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                      <circle cx="10" cy="9" r="1.4" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                      <line x1="4.3" y1="5.2" x2="2.8" y2="7.6" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                      <line x1="7.7" y1="5.2" x2="9.2" y2="7.6" stroke="currentColor" strokeWidth="1" opacity="0.7" />
                    </svg>
                    Referral Network
                  </div>
                </motion.div>

                {/* ── Applications — bottom-right ── */}
                <motion.div className="absolute" style={{ bottom: 68, right: 20, zIndex: 3 }}
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, y: [0, 8, 0] }}
                  transition={{ opacity: { duration: 0.6, delay: 0.8 }, y: { duration: 5.8, repeat: Infinity, ease: 'easeInOut', delay: 1.1 } }}
                >
                  <div className="bg-card border border-border/60 rounded-xl px-4 py-3 shadow-xl" style={{ minWidth: 100 }}>
                    <p className="text-[10px] text-muted-foreground font-medium mb-1">Applications</p>
                    <p className="text-2xl font-extrabold text-foreground">{DIAGRAM_STATS.applications}</p>
                  </div>
                </motion.div>

              </div>
            </div>

          </div>

          {/* Full-width Horizontal Stats Card (Matches User Image) */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.3 }}
            className="mt-16 w-full mx-auto bg-card dark:bg-card/30 rounded-3xl border border-border/60 shadow-sm"
          >
            <div className="flex flex-col md:flex-row items-center justify-between p-8 md:p-10 divide-y md:divide-y-0 md:divide-x divide-border/40">
              <div className="flex-1 flex flex-col items-center justify-center py-4 md:py-0 text-center w-full">
                <span className="text-4xl md:text-5xl font-bold text-foreground mb-2 tracking-tight">Top</span>
                <span className="text-sm md:text-base text-muted-foreground font-medium">Companies</span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center py-4 md:py-0 text-center w-full">
                <span className="text-4xl md:text-5xl font-bold text-foreground mb-2 tracking-tight">20K+</span>
                <span className="text-sm md:text-base text-muted-foreground font-medium">Jobs</span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center py-4 md:py-0 text-center w-full">
                <span className="text-4xl md:text-5xl font-bold text-foreground mb-2 tracking-tight">50+</span>
                <span className="text-sm md:text-base text-muted-foreground font-medium">Departments</span>
              </div>
              <div className="flex-1 flex flex-col items-center justify-center py-4 md:py-0 text-center w-full">
                <span className="text-4xl md:text-5xl font-bold text-foreground mb-2 tracking-tight">1000+</span>
                <span className="text-sm md:text-base text-muted-foreground font-medium">Users</span>
              </div>
            </div>
          </motion.div>
        </motion.div>



        {/* ── Beyond Search ── */}
        <motion.div variants={itemVariants} className="mb-20">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">
              Beyond Search
            </span>
          </div>
          <h2
            className="text-4xl md:text-5xl font-extrabold mb-12 tracking-tight text-foreground"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            Everything you need to manage a<br />smarter job hunt
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {beyondSearch.map((item, index) => (
              <div
                key={index}
                className="bg-card dark:bg-card/20 border border-border/60 dark:border-border/40
                           rounded-2xl p-7 hover:border-primary/30 dark:hover:border-primary/20
                           transition-all duration-300 group flex flex-col"
              >
                <div className="w-11 h-11 bg-primary/10 dark:bg-primary/15 rounded-xl flex items-center
                                justify-center mb-6 text-primary">
                  <item.icon className="w-5 h-5" />
                </div>
                <h3
                  className="text-lg font-bold mb-3 text-foreground"
                  style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                >
                  {item.title}
                </h3>
                <p className="text-muted-foreground text-sm leading-relaxed flex-1">
                  {item.description}
                </p>
                <div className="mt-5">
                  {item.href ? (
                    <Link href={item.href} className="text-primary text-sm font-medium hover:underline inline-flex items-center gap-1">
                      Learn more →
                    </Link>
                  ) : (
                    <span className="text-primary text-sm font-medium group-hover:underline cursor-pointer">
                      Learn more →
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── Who It's For ── */}
        <motion.div variants={itemVariants} className="mb-20">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">
              Who It's For
            </span>
          </div>
          <h2
            className="text-4xl md:text-5xl font-extrabold mb-4 tracking-tight text-foreground"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            Built for every career stage
          </h2>
          <p className="text-muted-foreground text-lg mb-10">
            Whether you're starting out or taking your next big step, Gohyred is built around you.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {whoItsFor.map((item, index) => (
              <div
                key={index}
                className="bg-card dark:bg-card/20 border border-border/60 dark:border-border/40
                           rounded-2xl p-6 hover:border-primary/30 dark:hover:border-primary/20
                           transition-all duration-300 flex flex-col"
              >
                <div className="w-11 h-11 bg-primary/10 dark:bg-primary/15 rounded-xl flex items-center
                                justify-center mb-5 text-primary">
                  <item.icon className="w-5 h-5" />
                </div>
                <h3
                  className="text-base font-bold mb-2 text-foreground"
                  style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                >
                  {item.title}
                </h3>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── What We Do ── */}
        <motion.div variants={itemVariants} className="mb-20">
          <h2
            className="text-3xl font-bold mb-10 text-center text-foreground"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            What We Do
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

            {/* Unified Job Search */}
            <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80
                            dark:border-border/50 rounded-3xl p-8 hover:border-primary/30
                            dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-6 text-primary">
                <Layers className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                Unified Job Search
              </h3>
              <p className="text-muted-foreground leading-relaxed mb-6">
                Explore opportunities from multiple trusted job portals and company career pages,
                all from one place.
              </p>
              <ul className="space-y-2">
                {['Jobs from multiple trusted sources', 'Real-time opportunity discovery', 'Smart filtering and search'].map((it) => (
                  <li key={it} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="w-4 h-4 text-primary flex-shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
            </div>

            {/* AI Resume Matching */}
            <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80
                            dark:border-border/50 rounded-3xl p-8 hover:border-primary/30
                            dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
              <div className="w-12 h-12 bg-primary/10 rounded-xl flex items-center justify-center mb-6 text-primary">
                <Lightbulb className="w-6 h-6" />
              </div>
              <h3 className="text-xl font-bold mb-3 text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                AI Resume Matching
              </h3>
              <p className="text-muted-foreground leading-relaxed mb-6">
                Our AI analyzes your resume, understands your skills, and surfaces roles that
                genuinely match your profile.
              </p>
              <ul className="space-y-2">
                {['Intelligent skill matching', 'Personalized recommendations', 'Better job relevance'].map((it) => (
                  <li key={it} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="w-4 h-4 text-primary flex-shrink-0" />
                    {it}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </motion.div>

        {/* ── Mission & Vision ── */}
        <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-20">
          <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80
                          dark:border-border/50 rounded-3xl p-10 hover:border-primary/30
                          dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
            <h2
              className="text-3xl font-bold mb-4 gradient-brand-text inline-block"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              Our Mission
            </h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              To simplify the job search process by bringing trusted opportunities, smart tools,
              and AI-powered insights into one reliable platform.
            </p>
          </div>
          <div className="bg-card dark:bg-card/30 backdrop-blur-sm border border-border/80
                          dark:border-border/50 rounded-3xl p-10 hover:border-primary/30
                          dark:hover:border-primary/30 transition-all duration-300 shadow-sm">
            <h2
              className="text-3xl font-bold mb-4 gradient-brand-text inline-block"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              Our Vision
            </h2>
            <p className="text-muted-foreground text-lg leading-relaxed">
              To become the most trusted destination for job discovery worldwide — helping people
              find meaningful work and build better careers.
            </p>
          </div>
        </motion.div>

        {/* ── Why Choose Gohyred ── */}
        <motion.div variants={itemVariants} className="mb-20">
          <div className="flex items-center gap-2 mb-4">
            <span className="w-2 h-2 rounded-full bg-primary" />
            <span className="text-xs font-bold tracking-[0.18em] uppercase text-primary">
              Why Choose Gohyred
            </span>
          </div>
          <h2
            className="text-4xl md:text-5xl font-extrabold mb-10 tracking-tight text-foreground"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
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
                    className={`p-7 flex flex-col
                      ${!isLastRow ? 'border-b border-border/50 dark:border-border/30' : ''}
                      ${!isLastCol ? 'lg:border-r border-border/50 dark:border-border/30' : ''}
                      hover:bg-muted/30 dark:hover:bg-muted/10 transition-colors`}
                  >
                    <div className="w-11 h-11 bg-primary/10 dark:bg-primary/15 rounded-xl flex
                                    items-center justify-center mb-5 text-primary">
                      <item.icon className="w-5 h-5" />
                    </div>
                    <h3
                      className="text-base font-bold mb-2 text-foreground"
                      style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                    >
                      {item.title}
                    </h3>
                    <p className="text-muted-foreground text-sm leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </motion.div>

        {/* ── CTA Banner ── */}
        <motion.div variants={itemVariants} className="mb-8">
          <div className="relative overflow-hidden bg-card dark:bg-card/30 border border-border/70
                          dark:border-border/50 rounded-3xl px-8 py-14 text-center shadow-sm">
            {/* Glow line */}
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/50 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />

            <div className="relative z-10">
              <h2
                className="text-4xl md:text-5xl font-extrabold mb-4 tracking-tight text-foreground"
                style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
              >
                Ready to find your dream job?
              </h2>
              <p className="text-muted-foreground text-lg max-w-xl mx-auto mb-8 leading-relaxed">
                Discover relevant opportunities, build a stronger profile, and take control of your
                career journey with Gohyred.
              </p>
              <div className="flex flex-wrap justify-center gap-4">
                <Link
                  href="/jobs"
                  className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-primary
                             text-white font-semibold text-sm hover:opacity-90 transition-opacity"
                >
                  Explore Jobs <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/sign-up"
                  className="inline-flex items-center gap-2 px-7 py-3 rounded-full border
                             border-border/80 text-foreground font-semibold text-sm
                             hover:bg-muted/40 dark:hover:bg-muted/20 transition-colors"
                >
                  Create Free Account
                </Link>
              </div>
            </div>
          </div>
        </motion.div>

      </div>
    </motion.div>
  );
}
