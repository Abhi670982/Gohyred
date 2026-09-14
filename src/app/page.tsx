'use client';

import dynamic from 'next/dynamic';
import Navbar from '@/components/navbar';
import HeroSection from '@/components/landing/hero-section';
import HeroBackground from '@/components/hero-background';
import SearchSection from '@/components/landing/search-section';
import { CompanyMarquee } from '@/components/company-marquee';
import { motion } from 'framer-motion';

// Announcement banner — only loaded on the Home Page
const AnnouncementBanner = dynamic(() => import('@/components/announcement-banner'));

// Dynamically import below-the-fold sections so Next.js splits them into separate JS chunks,
// allowing the Navbar + Hero section to load and render with maximum priority.
const FeaturesSection = dynamic(() => import('@/components/landing/features-section'), {
  loading: () => <div className="min-h-[400px]" />
});
const StartupRadarShowcase = dynamic(() => import('@/components/landing/startup-radar-showcase'), {
  loading: () => <div className="min-h-[400px]" />
});
const HowItWorksSection = dynamic(() => import('@/components/landing/how-it-works-section'), {
  loading: () => <div className="min-h-[400px]" />
});
const PricingSection = dynamic(() => import('@/components/landing/pricing-section'), {
  loading: () => <div className="min-h-[400px]" />
});
const FaqSection = dynamic(() => import('@/components/landing/faq-section'), {
  loading: () => <div className="min-h-[400px]" />
});
const CtaSection = dynamic(() => import('@/components/landing/cta-section'), {
  loading: () => <div className="min-h-[300px]" />
});
const Footer = dynamic(() => import('@/components/footer'), {
  loading: () => <div className="min-h-[200px]" />
});

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background dark:bg-transparent overflow-x-hidden">
      <Navbar />

      <main>
        {/* ── HERO SECTION (CRITICAL RENDERING PATH) ────────────────────────── */}
        <section id="hero" className="relative pt-16 pb-12 md:pb-16 px-4 overflow-hidden isolate bg-transparent">
          <HeroBackground />
          <div className="relative z-10 max-w-5xl mx-auto text-center">
            <HeroSection />
            <SearchSection />
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.5 }}
            >
              <CompanyMarquee />
            </motion.div>
          </div>
        </section>

        {/* ── BELOW-THE-FOLD SECTIONS (PROGRESSIVE BACKGROUND LOADING) ──────── */}
        <FeaturesSection />
        <StartupRadarShowcase />
        <HowItWorksSection />
        <PricingSection />
        <FaqSection />
        <CtaSection />
      </main>

      <Footer />

      {/* Announcement — Home Page only */}
      <AnnouncementBanner />
    </div>
  );
}
