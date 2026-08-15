'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { Search, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AutocompleteInput } from '@/components/ui/autocomplete';
import Navbar from '@/components/navbar';
import HeroBackground from '@/components/hero-background';
import { CompanyMarquee } from '@/components/company-marquee';

// Dynamically import below-the-fold sections so Next.js splits them into separate JS chunks,
// allowing the Navbar + Hero section to load and render with maximum priority.
const FeaturesSection = dynamic(() => import('@/components/landing/features-section'), {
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
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [location, setLocation] = useState('');

  return (
    <div className="min-h-screen bg-background dark:bg-transparent overflow-x-hidden">
      <Navbar />

      <main>
        {/* ── HERO SECTION (CRITICAL RENDERING PATH) ────────────────────────── */}
        <section id="hero" className="relative pt-24 pb-12 md:pb-16 px-4 overflow-hidden isolate bg-transparent">

          {/* Premium Animated Hero Background */}
          <HeroBackground />

          <div className="relative z-10 max-w-5xl mx-auto text-center">

            {/* Headline — CSS animated for immediate LCP rendering */}
            <h1
              className="hero-title text-5xl md:text-7xl font-extrabold leading-[1.05] tracking-tight mb-6 animate-hero-fade-in"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              One Search.{' '}
              <span className="relative">
                <span className="gradient-brand-text">Every Opportunity.</span>
              </span>
            </h1>

            {/* Subtitle */}
            <p
              className="text-sm md:text-xl text-muted-foreground mb-6 md:mb-10 max-w-2xl mx-auto leading-relaxed animate-hero-fade-in px-4 md:px-0"
              style={{ animationDelay: '0.1s' }}
            >
              The most intelligent career platform. AI parses your resume, matches your skills and surfaces the roles you were meant to apply for.
            </p>

            {/* Search Bar */}
            <motion.div
              initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.2 }}
              className="relative max-w-2xl mx-auto mb-5 px-2 md:px-0"
            >
              <div className="glass bg-white/90 dark:bg-black/60 backdrop-blur-3xl rounded-2xl p-1 md:p-1.5 glow-brand border border-white/30 dark:border-white/10 relative z-30">
                <div className="flex flex-col sm:flex-row gap-1 md:gap-1.5">
                  <div className="flex items-center gap-2 flex-1 px-2 py-0.5 md:px-3 md:py-1">
                    <Search className="w-3.5 h-3.5 md:w-4 md:h-4 text-muted-foreground flex-shrink-0" />
                    <AutocompleteInput
                      dataSource="roles"
                      placeholder="Role, company, or keyword..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onSelect={(val) => setSearchQuery(val)}
                      className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none text-xs md:text-sm h-8 md:h-9 px-0 w-full min-w-0"
                      wrapperClassName="w-full flex-1"
                    />
                  </div>
                  <div className="hidden sm:block w-px bg-border/60 my-2" />
                  <div className="flex items-center gap-2 flex-1 px-2 py-0.5 md:px-3 md:py-1">
                    <MapPin className="w-3.5 h-3.5 md:w-4 md:h-4 text-muted-foreground flex-shrink-0" />
                    <AutocompleteInput
                      dataSource="locations"
                      placeholder="Location or Remote..."
                      value={location}
                      onChange={(e) => setLocation(e.target.value)}
                      onSelect={(val) => setLocation(val)}
                      className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none text-xs md:text-sm h-8 md:h-9 px-0 w-full min-w-0"
                      wrapperClassName="w-full flex-1"
                    />
                  </div>
                  <Button
                    onClick={() => {
                      if (isSignedIn) {
                        router.push(`/jobs${searchQuery ? `?q=${encodeURIComponent(searchQuery)}` : ''}${location ? `${searchQuery ? '&' : '?'}location=${encodeURIComponent(location)}` : ''}`);
                      } else {
                        sessionStorage.setItem('guestSearch', JSON.stringify({ role: searchQuery, location }));
                        router.push('/sign-in');
                      }
                    }}
                    className="gradient-brand text-white border-0 rounded-xl h-9 md:h-10 px-5 md:px-6 text-sm font-semibold hover:opacity-90 shadow-md glow-sm whitespace-nowrap w-full sm:w-auto mt-0.5 sm:mt-0"
                  >
                    <Search className="w-3.5 h-3.5 md:w-4 md:h-4 mr-1.5" />
                    Find Jobs
                  </Button>
                </div>
              </div>
            </motion.div>

            {/* Popular Searches */}
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }}
              className="flex flex-wrap justify-center items-center gap-1.5 md:gap-2 mb-10 md:mb-14 px-2 md:px-0"
            >
              <span className="text-[10px] md:text-xs text-muted-foreground mr-1">Popular:</span>
              {['Remote Engineer', 'Product Designer', 'Data Scientist', 'Full Stack Dev', 'AI/ML Engineer'].map((term) => (
                <Link
                  key={term}
                  href={isSignedIn ? "/jobs" : "/sign-in"}
                  prefetch={false}
                  className="text-[10px] md:text-xs px-2.5 md:px-3 py-1 md:py-1.5 min-h-[24px] md:min-h-[32px] inline-flex items-center justify-center rounded-full border border-border hover:border-primary/40 hover:text-primary hover:bg-primary/5 transition-all duration-200 font-medium m-0.5"
                >
                  {term}
                </Link>
              ))}
            </motion.div>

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
        <HowItWorksSection />
        <PricingSection />
        <FaqSection />
        <CtaSection />
      </main>

      <Footer />
    </div>
  );
}
