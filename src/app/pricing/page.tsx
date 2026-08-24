'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Zap, Shield, Users, Star
} from 'lucide-react';
import { PricingCard } from '@/components/pricing/PricingCard';

import { PricingFAQ } from '@/components/pricing/PricingFAQ';
import { PricingCTA } from '@/components/pricing/PricingCTA';
import { PricingSection } from '@/components/pricing/PricingSection';
import { TRUST_BADGES, FREE_PLAN_FEATURES, PRO_MONTHLY_FEATURES, PRO_YEARLY_FEATURES } from '@/lib/plans';
import dynamic from 'next/dynamic';
import Navbar from '@/components/navbar';
import { trackGAEvent } from '@/lib/analytics';

const Footer = dynamic(() => import('@/components/footer'), { ssr: true });

// Helper map to resolve Lucide Icon components dynamically based on iconName
const ICON_MAP = {
  Shield,
  Zap,
  Users,
  Star,
};

const CARD_PLANS = [
  {
    id: 'free' as const,
    name: 'Free',
    description: 'Essential tools and access to help you find your next opportunity.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    buttonText: 'Get Started Free',
    buttonVariant: 'outline' as const,
    features: FREE_PLAN_FEATURES,
  },
  {
    id: 'pro_monthly' as const,
    name: 'Pro Monthly',
    description: 'Higher daily limits, unlimited searches and Match My Skills, plus weekly Resume Analysis and ATS Score.',
    monthlyPrice: 117,
    yearlyPrice: null,
    buttonText: 'Upgrade to Pro',
    buttonVariant: 'outline' as const,
    features: PRO_MONTHLY_FEATURES,
  },
  {
    id: 'pro_yearly' as const,
    name: 'Pro Yearly',
    description: 'Everything in Pro Monthly with the highest limits — 250 jobs/day, 7 uploads/day, and 5 analyses per week.',
    monthlyPrice: null,
    yearlyPrice: 1179,
    badge: 'Most Popular',
    recommended: true,
    buttonText: 'Go Pro Yearly',
    buttonVariant: 'default' as const,
    features: PRO_YEARLY_FEATURES,
  },
];

import { safeJsonResponse } from '@/lib/api-helper';

export default function PricingPage() {
  const [currentPlanId, setCurrentPlanId] = useState<string>('free');

  useEffect(() => {
    trackGAEvent('pricing_view');
    
    // Safely retrieve cached plan ID to avoid visual loading lag/flash
    if (typeof window !== 'undefined') {
      const cachedPlan = sessionStorage.getItem('gohyred_user_plan_id');
      if (cachedPlan) {
        setCurrentPlanId(cachedPlan);
      }
    }

    async function loadStatus() {
      try {
        const res = await fetch('/api/user-plan/status');
        const data = await safeJsonResponse(res, 'Could not fetch subscription status');
        if (data && data.status) {
          const newPlanId = data.status.planId;
          setCurrentPlanId(newPlanId);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('gohyred_user_plan_id', newPlanId);
            sessionStorage.setItem('gohyred_is_pro', String(data.status.isPro));
          }
        }
      } catch (err) {
        console.warn('Could not fetch subscription status.', err);
      }
    }
    loadStatus();
  }, []);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Navbar />
      <main className="flex-1 bg-background" id="pricing-main">
        {/* ── HERO ── */}
      <section
        className="relative overflow-hidden pt-24 pb-16 sm:pt-32 sm:pb-20"
        aria-labelledby="pricing-hero-heading"
      >
        {/* Background radial gradient */}
        <div
          className="absolute inset-0 pointer-events-none"
          aria-hidden="true"
          style={{
            background: `
              radial-gradient(ellipse 80% 60% at 50% -10%, oklch(0.53 0.24 258 / 0.1) 0%, transparent 60%),
              radial-gradient(ellipse 40% 30% at 85% 20%, oklch(0.5 0.25 272 / 0.07) 0%, transparent 50%)
            `,
          }}
        />

        <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 text-center">
          {/* Eyebrow */}
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="inline-flex items-center gap-2 bg-primary/10 border border-primary/25 text-primary hover:bg-primary/20 hover:text-white hover:border-primary/50 hover:shadow-[0_0_12px_rgba(59,130,246,0.25)] transition-all duration-200 text-xs font-semibold px-4 py-1.5 rounded-full mb-6 cursor-pointer"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            Simple, transparent pricing
          </motion.div>

          {/* Heading */}
          <motion.h1
            id="pricing-hero-heading"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.03 }}
            className="text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-tight mb-5"
          >
            Invest in your{' '}
            <span className="gradient-brand-text">career growth</span>
          </motion.h1>

          {/* Subtitle */}
          <motion.p
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.06 }}
            className="text-muted-foreground text-base sm:text-lg max-w-2xl mx-auto leading-relaxed"
          >
            From your first job search to landing your dream role, Gohyred grows with you.
            Find all our pricing plans below.
          </motion.p>
        </div>
      </section>

      {/* ── PRICING CARDS ── */}
      <section
        className="py-8 pb-20"
        aria-labelledby="pricing-cards-heading"
        id="plans"
      >
        <h2 id="pricing-cards-heading" className="sr-only">Pricing Plans</h2>
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
            {CARD_PLANS.map((plan, i) => (
              <PricingCard
                key={plan.id}
                plan={plan as any}
                interval={plan.id === 'pro_yearly' ? 'yearly' : 'monthly'}
                index={i}
                currentPlanId={currentPlanId}
              />
            ))}
          </div>

          {/* Money-back guarantee note */}
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15, duration: 0.2 }}
            className="text-center text-xs text-muted-foreground mt-8"
          >
            All prices are in Indian Rupees (INR) and inclusive of applicable taxes.
          </motion.p>
        </div>
      </section>

      {/* ── TRUST STRIP ── */}
      <section
        className="py-5 border-y border-border bg-muted/20"
        aria-label="Trust and security information"
      >
        <div className="max-w-lg mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-center gap-0">
            {TRUST_BADGES.map(({ iconName, label, sub }, idx) => {
              const Icon = ICON_MAP[iconName as keyof typeof ICON_MAP];
              return (
                <div key={label} className="flex items-center">
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: idx * 0.08 }}
                    className="flex items-center gap-2.5 px-6"
                  >
                    {Icon && (
                      <div className="w-7 h-7 rounded-lg bg-primary/8 flex items-center justify-center flex-shrink-0">
                        <Icon className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-semibold leading-tight">{label}</p>
                      <p className="text-[11px] text-muted-foreground leading-tight mt-0.5">{sub}</p>
                    </div>
                  </motion.div>
                  {idx < TRUST_BADGES.length - 1 && (
                    <div className="w-px h-8 bg-border flex-shrink-0" aria-hidden="true" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>






      {/* ── FAQ ── */}
      <PricingSection id="faq" className="bg-muted/10 border-t border-border">
        <div className="max-w-5xl mx-auto px-4 sm:px-6">
          <PricingFAQ />
        </div>
      </PricingSection>

      {/* ── BOTTOM CTA ── */}
      <PricingSection id="cta" className="pt-8 pb-24">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <PricingCTA />
        </div>
      </PricingSection>
      
      <Footer />
      </main>
    </div>
  );
}
