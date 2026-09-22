'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Radar,
  MapPin,
  Map,
  TrendingUp,
  Zap,
  Building2,
  RotateCw,
  Search,
  LayoutGrid,
  Sparkles,
  ArrowRight,
  Briefcase,
  ChevronRight,
  ChevronDown,
  Compass,
  Target,
  ShieldCheck,
  Layers,
} from 'lucide-react';
import Link from 'next/link';

const STATS = [
  { value: '350+', label: 'Verified Startups', sub: 'Hand-curated & geocoded' },
  { value: '5', label: 'Tech Corridors', sub: 'Gurugram, Noida & Delhi' },
  { value: '100%', label: 'Direct Career Links', sub: 'Zero recruiter middlemen' },
  { value: 'Daily', label: 'Dataset Refresh', sub: 'Real-time hiring status' },
];

const CORE_CAPABILITIES = [
  {
    icon: Map,
    title: 'Interactive Startup Map',
    desc: 'Visualize startups plotted at their physical locations across tech parks, corporate corridors, and metro lines.',
    tag: 'Interactive Map',
  },
  {
    icon: TrendingUp,
    title: 'Filter by Funding Stage',
    desc: 'Filter companies seamlessly across Bootstrapped, Seed, Series A, Series B, and Unicorn tiers.',
    tag: 'Funding Filter',
  },
  {
    icon: Zap,
    title: 'Live Hiring Status',
    desc: 'Instantly identify which startups are actively hiring, with real-time badges showing open roles.',
    tag: 'Real-Time Sync',
  },
  {
    icon: LayoutGrid,
    title: 'Dual-View Flexibility',
    desc: 'Seamlessly switch between an interactive map view and a responsive card directory with instant text search.',
    tag: 'Map & Grid',
  },
  {
    icon: Building2,
    title: 'Rich Company Details',
    desc: 'Inspect headquarters addresses, official websites, founding year, estimated team size, and core sectors.',
    tag: 'Company Details',
  },
  {
    icon: RotateCw,
    title: 'Community-Added Startups',
    desc: 'Founders and community members submit emerging startups, with voting open to expand into Bengaluru, Mumbai, and Hyderabad.',
    tag: 'Community Driven',
  },
];

const RADAR_ADVANTAGES = [
  {
    icon: Target,
    title: 'Commute-First Job Discovery',
    tagline: 'End the commute guesswork',
    description:
      'Evaluate startup opportunities based on real physical geography. Whether you prefer working along Gurugram Cyber City, Noida Sector 62, or South Delhi metro hubs, target companies that respect your commute and lifestyle from day one.',
  },
  {
    icon: ShieldCheck,
    title: 'Direct-to-Source Channels',
    tagline: 'Skip third-party recruiter delays',
    description:
      'Bypass expired job postings, duplicate recruitment agency syndications, and applicant tracking black holes. Every company profile links directly to the official careers page and talent portal for maximum response velocity.',
  },
  {
    icon: Zap,
    title: 'Early Scaling Signals',
    tagline: 'Discover roles before the crowd',
    description:
      'High-velocity venture-backed startups often recruit their founding engineers and core operators months before listings reach mainstream job portals. Startup Radar surfaces hiring signals early, giving you a strong first-mover advantage.',
  },
  {
    icon: Layers,
    title: 'Editorial Data Integrity',
    tagline: 'Verified domains & real offices',
    description:
      'No phantom listings or defunct projects. Every company is verified for active team presence, funding stage authenticity, physical headquarters coordinates, and genuine live openings across the Delhi NCR ecosystem.',
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Explore Geospatially',
    desc: 'Zoom into tech corridors or browse the card grid. Filter by sector, funding stage, and live active hiring signals.',
  },
  {
    step: '02',
    title: 'Evaluate Company Intel',
    desc: 'Review funding details, founding timeline, estimated team size, headquarters coordinates, and active role counts.',
  },
  {
    step: '03',
    title: 'Apply Directly at the Source',
    desc: 'Jump directly to the company’s official careers portal to submit your profile straight to internal talent teams.',
  },
];

const FAQS = [
  {
    q: 'What is Startup Radar?',
    a: 'Startup Radar is Gohyred’s interactive geospatial intelligence tool. It maps verified startups across major tech corridors (starting with Delhi NCR) and displays active hiring status, funding stages, and official career page links on an interactive map and grid.',
  },
  {
    q: 'How does Startup Radar help my job search?',
    a: 'Traditional job boards list isolated job posts without physical context. Startup Radar lets you explore the actual companies hiring near your preferred commute corridors, discover fast-growing startups before jobs are flooded with hundreds of applicants, and apply directly via the company’s official careers page.',
  },
  {
    q: 'Is Startup Radar free to use?',
    a: 'Yes, Startup Radar is 100% free and accessible to all job seekers and tech enthusiasts. You can browse the map, search sectors, inspect company profiles, and navigate to career listings without any paywalls or limitations.',
  },
  {
    q: 'What regions are currently covered by Startup Radar?',
    a: 'Startup Radar currently covers the greater Delhi NCR innovation corridor including Gurugram (DLF Cyber City, Golf Course Road, Udyog Vihar), Noida (Sector 62, 126, Greater Noida Expressway), South & Central Delhi (Okhla, Nehru Place), and Faridabad & Ghaziabad. We are actively expanding to Bengaluru, Mumbai, and Hyderabad.',
  },
  {
    q: 'How can I submit my startup to be listed?',
    a: 'You can submit your startup directly from the Startup Radar directory interface by clicking “Submit Startup”. Our editorial team verifies company credentials, career URLs, and physical addresses before publishing the marker live on the map.',
  },
  {
    q: 'How frequently is hiring data refreshed?',
    a: 'Our directory and hiring signals refresh continuously. When startups publish new roles on their official career portals, our ingestion pipeline updates their hiring status on Startup Radar.',
  },
];

export default function StartupRadarFeaturePage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  const toggleFaq = (index: number) => {
    setOpenFaq((prev) => (prev === index ? null : index));
  };

  return (
    <div className="min-h-screen pt-8 pb-20 bg-background overflow-x-hidden">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">

        {/* ── Hero Section ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center mb-16 relative"
        >
          {/* Ambient Glow */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none -z-10" />

          {/* Icon Badge */}
          <div className="inline-flex items-center justify-center p-4 bg-primary/10 rounded-2xl mb-6 text-primary relative group">
            <div className="absolute inset-0 rounded-2xl bg-primary/20 animate-ping opacity-30 pointer-events-none" />
            <Radar className="w-10 h-10 relative z-10" />
          </div>

          <div className="flex items-center justify-center gap-2 mb-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Live Geospatial Directory
            </span>
          </div>

          <h1
            className="text-3xl sm:text-4xl md:text-5xl lg:text-[52px] font-extrabold mb-4 sm:mb-6 tracking-tight text-foreground font-display leading-[1.12]"
          >
            Startup <span className="text-primary">Radar</span>
          </h1>

          <p className="text-base sm:text-lg md:text-xl text-muted-foreground max-w-2xl mx-auto leading-relaxed mb-8">
            Explore India’s high-velocity tech startups on an interactive map. Discover who is actively hiring, inspect funding stages, and apply directly to verified teams across regional innovation hubs.
          </p>

          {/* Quick Hero Actions */}
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
            <Link
              href="/startup-radar"
              className="inline-flex items-center gap-2 px-6 sm:px-7 py-3 sm:py-3.5 rounded-full bg-primary text-white font-semibold text-sm sm:text-base hover:opacity-90 transition-all shadow-lg shadow-primary/25 hover:shadow-primary/35 hover:-translate-y-0.5"
            >
              <Compass className="w-4 h-4 sm:w-5 sm:h-5" />
              Launch Startup Radar Map
              <ArrowRight className="w-4 h-4" />
            </Link>

            <Link
              href="/startup-radar?view=grid"
              className="inline-flex items-center gap-2 px-5 sm:px-6 py-3 sm:py-3.5 rounded-full bg-card border border-border/80 text-foreground font-semibold text-sm sm:text-base hover:bg-muted transition-all hover:-translate-y-0.5"
            >
              <LayoutGrid className="w-4 h-4 text-primary" />
              Browse Grid View
            </Link>
          </div>
        </motion.div>

        {/* ── Key Metrics & Snapshot ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 mb-16 sm:mb-20"
        >
          {STATS.map((stat, i) => (
            <div
              key={i}
              className="bg-card border border-border/60 rounded-2xl p-5 sm:p-6 text-center shadow-xs"
            >
              <div
                className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-foreground mb-1 tracking-tight font-display"
              >
                {stat.value}
              </div>
              <div className="text-xs sm:text-sm font-semibold text-foreground mb-0.5 sm:mb-1">
                {stat.label}
              </div>
              <div className="text-[11px] sm:text-xs text-muted-foreground">
                {stat.sub}
              </div>
            </div>
          ))}
        </motion.div>

        {/* ── Core Capabilities ── */}
        <div className="mb-20 sm:mb-24">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Platform Intelligence</span>
            </div>
            <h2
              className="text-2xl sm:text-3xl lg:text-[34px] font-extrabold tracking-tight text-foreground font-display leading-tight mb-3 sm:mb-4"
            >
              Built to Uncover Hidden Opportunities
            </h2>
            <p className="text-sm sm:text-base md:text-lg text-muted-foreground leading-relaxed">
              Startup Radar transforms scattered ecosystem data into an interactive, visual search engine engineered specifically for modern talent and founders.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {CORE_CAPABILITIES.map((cap, i) => {
              const Icon = cap.icon;
              return (
                <motion.div
                  key={cap.title}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: i * 0.08 }}
                  className="bg-card border border-border/50 rounded-3xl p-6 sm:p-7 flex flex-col shadow-sm"
                >
                  <div className="flex items-center justify-between mb-5 sm:mb-6">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 bg-primary/10 rounded-2xl flex items-center justify-center text-primary">
                      <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                    </div>
                    <span className="text-[11px] font-semibold text-primary px-2.5 py-1 rounded-full bg-primary/5 border border-primary/20">
                      {cap.tag}
                    </span>
                  </div>
                  <h3
                    className="text-base sm:text-lg font-bold mb-1.5 sm:mb-2 text-foreground font-display leading-snug"
                  >
                    {cap.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed flex-1">
                    {cap.desc}
                  </p>
                </motion.div>
              );
            })}
          </div>
        </div>

        {/* ── Why Explore via Startup Radar (In-Depth Insights & Value) ── */}
        <div className="mb-20 sm:mb-24">
          <div className="text-center max-w-3xl mx-auto mb-10 sm:mb-14">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              <span>The Startup Radar Advantage</span>
            </div>
            <h2
              className="text-2xl sm:text-3xl lg:text-[34px] font-extrabold tracking-tight text-foreground font-display leading-tight mb-3 sm:mb-4"
            >
              Smarter Discovery. Zero Intermediaries.
            </h2>
            <p className="text-sm sm:text-base md:text-lg text-muted-foreground leading-relaxed">
              Traditional job boards are flooded with duplicate postings and third-party agencies. Startup Radar re-architects job discovery around geography, company authenticity, and direct founder access.
            </p>
          </div>

          {/* 4 Informational Text Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6 mb-12 sm:mb-16">
            {RADAR_ADVANTAGES.map((adv) => {
              const Icon = adv.icon;
              return (
                <div
                  key={adv.title}
                  className="bg-card border border-border/60 rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between mb-4 sm:mb-5">
                      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                        <Icon className="w-5 h-5 sm:w-6 sm:h-6" />
                      </div>
                      <span className="text-[10px] sm:text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
                        {adv.tagline}
                      </span>
                    </div>
                    <h3
                      className="text-lg sm:text-xl font-bold text-foreground font-display mb-2 sm:mb-3 leading-snug"
                    >
                      {adv.title}
                    </h3>
                    <p className="text-xs sm:text-sm md:text-[15px] text-muted-foreground leading-relaxed">
                      {adv.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* 3-Step Guided Workflow Banner */}
          <div className="rounded-3xl border border-border/70 bg-card/60 p-6 sm:p-10">
            <div className="text-center max-w-xl mx-auto mb-6 sm:mb-8">
              <h3
                className="text-lg sm:text-xl md:text-2xl font-bold text-foreground font-display mb-1.5 sm:mb-2"
              >
                How to Make the Most of Startup Radar
              </h3>
              <p className="text-xs sm:text-sm md:text-base text-muted-foreground leading-relaxed">
                Three simple steps from discovery to landing your next interview.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
              {HOW_IT_WORKS.map((step, idx) => (
                <div
                  key={idx}
                  className="relative p-5 sm:p-6 rounded-2xl bg-background border border-border/50 flex flex-col gap-2.5 sm:gap-3"
                >
                  <div className="text-2xl sm:text-3xl font-extrabold text-primary font-mono">
                    {step.step}
                  </div>
                  <h4 className="font-bold text-sm sm:text-base text-foreground font-display">
                    {step.title}
                  </h4>
                  <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── FAQ Section (Interactive Accordion) ── */}
        <div className="max-w-3xl mx-auto mb-16 sm:mb-20">
          <div className="text-center mb-8 sm:mb-10">
            <h2
              className="text-2xl sm:text-3xl lg:text-[34px] font-extrabold tracking-tight text-foreground font-display leading-tight mb-2 sm:mb-3"
            >
              Frequently Asked Questions
            </h2>
            <p className="text-xs sm:text-sm md:text-base text-muted-foreground">
              Click any question to view detailed answers about Startup Radar.
            </p>
          </div>

          <div className="space-y-3">
            {FAQS.map((faq, i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={i}
                  className="bg-card border border-border/60 rounded-2xl overflow-hidden transition-colors hover:border-primary/40 shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() => toggleFaq(i)}
                    className="flex items-center justify-between w-full p-4 sm:p-6 text-left focus:outline-none transition-colors"
                    aria-expanded={isOpen}
                  >
                    <span className="font-bold text-foreground text-sm sm:text-base md:text-lg pr-4 font-display leading-snug">
                      {faq.q}
                    </span>
                    <div
                      className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary shrink-0 transition-transform duration-300 ${
                        isOpen ? 'rotate-180 bg-primary text-white' : ''
                      }`}
                    >
                      <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </div>
                  </button>
                  <motion.div
                    initial={false}
                    animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
                    transition={{ duration: 0.25, ease: 'easeInOut' }}
                    className="overflow-hidden"
                  >
                    <div className="px-4 sm:px-6 pb-5 sm:pb-6 pt-1 text-muted-foreground text-xs sm:text-sm md:text-[15px] leading-relaxed border-t border-border/30">
                      {faq.a}
                    </div>
                  </motion.div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Bottom Call To Action ── */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="relative overflow-hidden rounded-3xl bg-card border border-border/70 p-8 sm:p-12 lg:p-14 text-center shadow-lg"
        >
          <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-primary/5 pointer-events-none" />

          <div className="relative z-10 max-w-2xl mx-auto">
            <h2
              className="text-2xl sm:text-3xl lg:text-4xl font-extrabold mb-3 sm:mb-4 text-foreground tracking-tight font-display leading-tight"
            >
              Start Exploring Startups Today
            </h2>
            <p className="text-sm sm:text-base md:text-lg text-muted-foreground mb-6 sm:mb-8 leading-relaxed max-w-xl mx-auto">
              Stop guessing which tech companies are around you. Open the interactive map, filter by your preferences, and apply directly.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
              <Link
                href="/startup-radar"
                className="inline-flex items-center gap-2 px-7 sm:px-8 py-3.5 sm:py-4 rounded-full bg-primary text-white font-semibold text-sm sm:text-base hover:opacity-90 transition-all shadow-lg shadow-primary/25 hover:shadow-primary/35 hover:-translate-y-0.5"
              >
                <Compass className="w-4 h-4 sm:w-5 sm:h-5" />
                Launch Radar Map
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/jobs"
                className="inline-flex items-center gap-2 px-6 sm:px-7 py-3.5 sm:py-4 rounded-full bg-card border border-border/80 text-foreground font-semibold text-sm sm:text-base hover:bg-muted transition-all hover:-translate-y-0.5"
              >
                <Search className="w-4 h-4 text-primary" />
                Search All Open Jobs
              </Link>
            </div>
          </div>
        </motion.div>

      </div>
    </div>
  );
}
