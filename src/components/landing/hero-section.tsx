'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { Radar, ArrowRight } from 'lucide-react';
import HeroBackground from '@/components/hero-background';

export default function HeroSection() {
  return (
    <>
      {/* Startup Radar Hero Announcement Pill */}
      <div className="flex justify-center mb-5 animate-hero-fade-in px-2">
        <Link
          href="/startup-radar"
          className="group inline-flex items-center gap-1.5 sm:gap-2 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-full bg-primary/10 hover:bg-primary/15 border border-primary/25 hover:border-primary/40 text-[11px] sm:text-xs md:text-[13px] font-semibold text-foreground transition-all duration-300 shadow-xs hover:shadow-sm whitespace-nowrap"
        >
          <span className="flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-primary/20 text-primary shrink-0">
            <Radar className="w-2.5 h-2.5 sm:w-3 sm:h-3 animate-spin" style={{ animationDuration: '6s' }} />
          </span>
          <span className="font-medium text-muted-foreground group-hover:text-foreground transition-colors">
            <strong className="text-primary font-bold">New:</strong>{' '}
            <span className="sm:hidden">Startup Radar — Explore Delhi NCR</span>
            <span className="hidden sm:inline">Startup Radar — Explore hiring startups in Delhi NCR</span>
          </span>
          <ArrowRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>
      </div>

      <h1
        className="hero-title text-5xl md:text-7xl font-extrabold leading-[1.05] tracking-tight mb-6 animate-hero-fade-in"
        style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
      >
        One Search.{' '}
        <span className="relative">
          <span className="gradient-brand-text">Every Opportunity.</span>
        </span>
      </h1>

      <p
        className="text-sm md:text-xl text-muted-foreground mb-6 md:mb-10 max-w-2xl mx-auto leading-relaxed animate-hero-fade-in px-4 md:px-0"
        style={{ animationDelay: '0.1s' }}
      >
        The most intelligent career platform. AI parses your resume, matches your skills and surfaces the roles you were meant to apply for.
      </p>
    </>
  );
}
