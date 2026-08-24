'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { FREE_PLAN_FEATURES, PRO_MONTHLY_FEATURES, PRO_YEARLY_FEATURES } from '@/lib/plans';

const PricingCard = dynamic(() => import('@/components/pricing/PricingCard').then(mod => ({ default: mod.PricingCard })), { ssr: false });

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
    description: 'Unlimited tools and access to accelerate your job search.',
    monthlyPrice: 117,
    yearlyPrice: null,
    buttonText: 'Upgrade Monthly',
    buttonVariant: 'outline' as const,
    features: PRO_MONTHLY_FEATURES,
  },
  {
    id: 'pro_yearly' as const,
    name: 'Pro Yearly',
    description: 'Maximum value and unlimited access for long-term career growth.',
    monthlyPrice: null,
    yearlyPrice: 1179,
    badge: 'Most Popular',
    recommended: true,
    buttonText: 'Upgrade Yearly',
    buttonVariant: 'default' as const,
    features: PRO_YEARLY_FEATURES,
  },
];

export default function PricingSection() {
  return (
    <section id="pricing" className="py-28 px-4 relative bg-muted/10 border-y border-border">
      <div className="max-w-6xl mx-auto">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <Badge variant="pill" className="mb-4 px-4 py-1.5 text-xs font-semibold">
            ✦ Simple Pricing
          </Badge>
          <h2 className="text-3xl md:text-4xl font-bold mb-4" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Invest in your career growth
          </h2>
          <p className="text-muted-foreground text-base leading-relaxed">Choose a plan that works best for you and unlock the full potential of AI-driven job matching.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {CARD_PLANS.map((plan, i) => (
            <PricingCard
              key={plan.id}
              plan={plan as any}
              interval={plan.id === 'pro_yearly' ? 'yearly' : 'monthly'}
              index={i}
            />
          ))}
        </div>

        {/* Compare All Features CTA Button */}
        <div className="mt-12 flex justify-center">
          <Link href="/pricing">
            <Button
              variant="outline"
              size="lg"
              className="rounded-full px-6 py-2.5 font-semibold gap-2 border-primary/35 dark:border-primary/30 text-foreground bg-background hover:bg-primary/10 dark:hover:bg-primary/20 hover:border-primary/60 dark:hover:border-primary/50 hover:-translate-y-0.5 hover:shadow-md hover:shadow-primary/15 transition-all duration-200 shadow-xs"
            >
              <span>Compare All Features</span>
              <ArrowRight className="w-4 h-4 text-primary" />
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}
