'use client';

import { motion } from 'framer-motion';
import HeroBackground from '@/components/hero-background';

export default function HeroSection() {
  return (
    <>
      <HeroBackground />
      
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
