'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Zap, Shield, Users, Star
} from 'lucide-react';
import { PricingComparisonTable } from '@/components/pricing/PricingComparisonTable';

import { PricingFAQ } from '@/components/pricing/PricingFAQ';
import { PricingCTA } from '@/components/pricing/PricingCTA';
import { PricingSection } from '@/components/pricing/PricingSection';
import { TRUST_BADGES } from '@/lib/plans';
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
      <main className="flex-1 bg-background pt-16 sm:pt-20" id="pricing-main">

      {/* Temporarily disabled: Pricing trust/info section */}
      {/*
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
      */}






      {/* ── FEATURE COMPARISON MATRIX ── */}
      <PricingComparisonTable currentPlanId={currentPlanId} />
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
