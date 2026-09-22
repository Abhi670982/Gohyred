'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  Radar,
  MapPin,
  Map,
  TrendingUp,
  Zap,
  Users,
  Building2,
  ExternalLink,
  RotateCw,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';

const HIGHLIGHTS = [
  {
    icon: Map,
    title: 'Interactive Startup Map',
    desc: 'See exactly where startups are located — across tech parks, business hubs, and metro corridors near you.',
  },
  {
    icon: TrendingUp,
    title: 'Filter by Funding Stage',
    desc: 'Easily find companies by stage — from bootstrapped and seed startups to Series A, B, and unicorns.',
  },
  {
    icon: Zap,
    title: 'Live Job Openings',
    desc: 'See which startups are actively hiring right now, with direct links to apply on their official careers page.',
  },
  {
    icon: Users,
    title: 'Community-Added Startups',
    desc: 'Founders and members can submit new startups to the map, helping you discover fresh hiring companies early.',
  },
];

const SIGNALS = [
  {
    icon: Building2,
    text: 'Verified company details, website and address',
  },
  {
    icon: Zap,
    text: 'Live hiring status for every startup',
  },
  {
    icon: ExternalLink,
    text: 'One click through to the official careers page',
  },
  {
    icon: RotateCw,
    text: 'Database refreshes daily as new startups join',
  },
];

export default function StartupRadarShowcase() {
  return (
    <section className="py-20 md:py-28 px-4 relative overflow-hidden isolate">
      {/* Background ambient glows */}
      <div
        className="absolute inset-0 -z-10 pointer-events-none opacity-40 dark:opacity-25"
        style={{
          background:
            'radial-gradient(ellipse 65% 50% at 50% 40%, oklch(0.53 0.24 258 / 0.15), transparent 75%)',
        }}
      />
      <div className="absolute top-1/2 left-0 -translate-y-1/2 w-96 h-96 rounded-full bg-primary/5 blur-3xl pointer-events-none -z-10" />
      <div className="absolute top-1/2 right-0 -translate-y-1/2 w-96 h-96 rounded-full bg-indigo-500/5 blur-3xl pointer-events-none -z-10" />

      <div className="max-w-6xl mx-auto">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto mb-14">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary text-xs font-semibold mb-4 shadow-xs"
          >
            <Radar className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '6s' }} />
            <span>Interactive Startup Radar</span>
            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
          </motion.div>

          <motion.h2
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.1 }}
            className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight mb-5 text-balance text-foreground"
            style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
          >
            Explore India’s Fast-Growing Startups on an{' '}
            <span className="gradient-brand-text">Interactive Map</span>
          </motion.h2>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.2 }}
            className="text-muted-foreground text-base sm:text-lg leading-relaxed max-w-2xl mx-auto"
          >
            Discover who is hiring near you. Explore Delhi NCR tech hubs, filter by funding stage, and connect directly with fast-growing startup teams.
          </motion.p>
        </div>

        {/* Main Showcase Grid with balanced heights */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch mb-12">
          {/* Left Column: 4 Evenly Balanced Feature Cards */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-3 sm:gap-3.5 h-full">
            {HIGHLIGHTS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.title}
                  initial={{ opacity: 0, x: -24 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.08, duration: 0.4 }}
                  className="flex-1 card-premium p-4 sm:p-5 flex items-center gap-4"
                >
                  <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-primary/10 dark:bg-primary/15 text-primary flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm sm:text-base text-foreground mb-1">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {/* Right Column: Delhi NCR Startup Radar Hub Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.5, delay: 0.15 }}
            className="lg:col-span-6 h-full"
          >
            <div className="relative h-full rounded-3xl border border-border/80 dark:border-zinc-800/80 bg-card/70 dark:bg-zinc-950/70 backdrop-blur-xl p-5 sm:p-7 shadow-2xl overflow-hidden flex flex-col justify-between gap-5">
              {/* Card Header */}
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-border/60 relative z-10">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center font-bold shrink-0">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-bold text-sm sm:text-base text-foreground truncate">
                      Delhi NCR startup radar
                    </h4>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                      <span className="truncate">Live verified startup database</span>
                    </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className="bg-primary/5 border-primary/25 text-primary text-xs font-semibold px-2.5 py-1 shrink-0 inline-flex items-center justify-center text-center leading-none whitespace-nowrap"
                >
                  Active hubs
                </Badge>
              </div>

              {/* Description Paragraph */}
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed relative z-10">
                Click any startup to view its office address, official website, and active job openings. Browse open roles and apply directly on the company’s careers page.
              </p>

              {/* Stats Counters */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4 relative z-10">
                <div className="p-4 rounded-2xl bg-muted/40 dark:bg-zinc-900/60 border border-border/50 flex flex-col justify-center">
                  <span className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
                    350+
                  </span>
                  <span className="text-xs sm:text-[13px] text-muted-foreground mt-0.5 font-medium">
                    Verified startups
                  </span>
                </div>
                <div className="p-4 rounded-2xl bg-muted/40 dark:bg-zinc-900/60 border border-border/50 flex flex-col justify-center">
                  <span className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
                    5
                  </span>
                  <span className="text-xs sm:text-[13px] text-muted-foreground mt-0.5 font-medium">
                    Active tech hubs
                  </span>
                </div>
              </div>

              {/* Key Signal Items */}
              <div className="space-y-3 relative z-10">
                {SIGNALS.map((sig) => {
                  const Icon = sig.icon;
                  return (
                    <div
                      key={sig.text}
                      className="flex items-center gap-3 text-xs sm:text-sm text-foreground/90 dark:text-zinc-200"
                    >
                      <Icon className="w-4 h-4 text-primary shrink-0" />
                      <span>{sig.text}</span>
                    </div>
                  );
                })}
              </div>

              {/* Filter Callout Action Card */}
              <div className="p-4 rounded-2xl bg-muted/50 dark:bg-zinc-900/80 border border-border/60 relative z-10 flex flex-col gap-1.5">
                <p className="text-xs sm:text-[13px] text-muted-foreground font-normal">
                  Filter by Bootstrapped, Seed, Series A–C+, or active hiring
                </p>
                <Link
                  href="/startup-radar"
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-primary hover:underline group w-fit mt-0.5"
                >
                  <span>Explore Startup Radar</span>
                  <span className="transition-transform group-hover:translate-x-0.5">→</span>
                </Link>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
