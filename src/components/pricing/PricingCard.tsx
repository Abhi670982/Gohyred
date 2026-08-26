'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { Check, Sparkles, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PricingBadge } from './PricingBadge';
import { cn } from '@/lib/utils';
import { formatPrice, calculateSavings, getPlanPrice, type PricingPlan } from '@/lib/plans';
import { useCurrency } from '@/hooks/use-currency';
import { toast } from 'sonner';

import { useAuth } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';
import { safeJsonResponse, formatUserError } from '@/lib/api-helper';

import { ProComingSoonModal } from './ProComingSoonModal';

interface PricingCardProps {
  plan: PricingPlan;
  interval: 'monthly' | 'yearly';
  index?: number;
  currentPlanId?: string;
}

export function PricingCard({ plan, interval, index = 0, currentPlanId }: PricingCardProps) {
  const { currency } = useCurrency();
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [comingSoonOpen, setComingSoonOpen] = useState(false);

  const price = getPlanPrice(plan, interval, currency);
  const isContactSales = price === null;
  const isCurrentPlan = currentPlanId === plan.id;

  // Calculate yearly discount dynamically
  const yearlyDiscount = calculateSavings(plan, currency);
  const discountLabel = yearlyDiscount && yearlyDiscount > 0 ? `Save ${yearlyDiscount}%` : null;

  // Reset loading state when user returns to page (browser back/forward navigation)
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setLoading(false);
      }
    };

    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, []);

  const initiateCheckout = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch('/api/payments/create-checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ plan: interval }),
      });

      const data = await safeJsonResponse(response, 'Unable to start checkout. Please try again.');
      if (!data.success) {
        if (data.status === 401 || data.code === 'UNAUTHENTICATED' || data.error?.includes('sign in')) {
          sessionStorage.setItem('pending_checkout_plan', interval);
          toast.info('Please sign in or create an account to upgrade to Pro.');
          router.push(`/sign-in?redirect_url=${encodeURIComponent('/pricing')}`);
          return;
        }
        throw new Error(data.error || 'Unable to start checkout. Please try again.');
      }

      if (data.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        throw new Error('Checkout URL was not returned by the payment gateway.');
      }
    } catch (err: any) {
      console.error('[Upgrade Error]:', err);
      const userMsg = formatUserError(err, 'Unable to start checkout. Please try again.');
      toast.error(userMsg);
    } finally {
      setLoading(false);
    }
  }, [interval, router]);

  // Pending checkout listener (temporarily disabled while checkout is paused)
  useEffect(() => {
    // Disabled while Pro checkout is temporarily paused
  }, []);

  const onUpgradeClick = async () => {
    if (isCurrentPlan || loading) return;

    if (plan.id === 'free') {
      router.push(isSignedIn ? '/dashboard' : '/sign-in');
      return;
    }

    if (plan.id === 'recruiter') {
      router.push('/contact');
      return;
    }

    // Pro Monthly & Pro Yearly: Open ProComingSoonModal instead of Dodo checkout
    setComingSoonOpen(true);
  };


  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "30px" }}
      transition={{ duration: 0.25, delay: index * 0.04, ease: 'easeOut' }}
      className={cn(
        'relative rounded-2xl p-7 flex flex-col border transition-all duration-300',
        plan.recommended
          ? 'border-primary/40 bg-card shadow-xl shadow-primary/8 ring-1 ring-primary/20'
          : 'border-border bg-card hover:border-border/80',
        'hover:-translate-y-1 hover:shadow-lg'
      )}
    >
      {/* Recommended glow */}
      {plan.recommended && (
        <div className="absolute inset-0 rounded-2xl bg-primary/[0.03] pointer-events-none" />
      )}

      {/* Badge row */}
      <div className="flex items-start justify-between mb-5">
        <div>
          {plan.recommended && (
            <PricingBadge label="Most Popular" variant="popular" className="mb-2" />
          )}
          {plan.id === 'recruiter' && (
            <PricingBadge label="Enterprise" variant="enterprise" className="mb-2" />
          )}
        </div>
        {interval === 'yearly' && !isContactSales && plan.id !== 'free' && discountLabel && (
          <PricingBadge label={discountLabel} variant="savings" />
        )}
      </div>

      {/* Plan name & description */}
      <div className="mb-6">
        <h3
          className={cn(
            'text-xl font-bold mb-1',
            plan.recommended && 'gradient-brand-text'
          )}
        >
          {plan.name}
        </h3>
        <p className="text-sm text-muted-foreground leading-relaxed">{plan.description}</p>
      </div>

      {/* Price */}
      <div className="mb-7">
        {isContactSales ? (
          <div>
            <span className="text-3xl font-extrabold">Custom</span>
            <p className="text-sm text-muted-foreground mt-1">Talk to our team</p>
          </div>
        ) : (
          <div>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-4xl font-extrabold tabular-nums">
                {formatPrice(price, currency)}
              </span>
              {price !== 0 && (
                <span className="text-sm text-muted-foreground mb-1">
                  /{interval === 'monthly' ? 'month' : 'year'}{' '}
                  <span className="text-xs text-muted-foreground font-normal ml-0.5">
                    + Additional Charges
                  </span>
                </span>
              )}
            </div>
            {interval === 'yearly' && getPlanPrice(plan, 'monthly', currency) && getPlanPrice(plan, 'monthly', currency)! > 0 && (
              <p className="text-xs text-muted-foreground mt-1.5">
                Billed annually · {formatPrice(getPlanPrice(plan, 'monthly', currency), currency)}/mo equivalent
              </p>
            )}
          </div>
        )}
      </div>

      {/* CTA Button */}
      <Button
        id={`upgrade-${plan.id}`}
        variant={isCurrentPlan ? 'secondary' : plan.buttonVariant}
        onClick={onUpgradeClick}
        disabled={isCurrentPlan || loading}
        aria-label={isCurrentPlan ? `You are on the ${plan.name} plan` : `${plan.buttonText} — ${plan.name} plan`}
        className={cn(
          'w-full rounded-xl font-semibold mb-7 transition-all',
          plan.recommended && !isCurrentPlan
            ? 'gradient-brand text-white border-0 shadow-md hover:opacity-90'
            : '',
          (isCurrentPlan || loading) ? 'cursor-default' : ''
        )}
      >
        {loading ? (
          <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Processing...</>
        ) : isCurrentPlan ? (
          <><Check className="w-4 h-4 mr-1.5" /> Current Plan</>
        ) : plan.recommended ? (
          <><Sparkles className="w-4 h-4 mr-1.5" />{plan.buttonText}</>
        ) : (
          plan.buttonText
        )}
      </Button>

      {/* Divider */}
      <div className="h-px bg-border mb-6" />

      {/* Features list */}
      <ul className="space-y-3 flex-1" aria-label={`${plan.name} plan features`}>
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-3">
            <span className={cn(
              'w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5',
              plan.recommended
                ? 'bg-primary/15 text-primary'
                : 'bg-emerald-500/10 text-emerald-500'
            )}>
              <Check className="w-2.5 h-2.5" />
            </span>
            <span className="text-sm text-muted-foreground leading-snug">{feature}</span>
          </li>
        ))}
      </ul>

      <ProComingSoonModal
        open={comingSoonOpen}
        onClose={() => setComingSoonOpen(false)}
        planName={plan.name}
      />
    </motion.div>
  );
}
