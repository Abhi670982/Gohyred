'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { X, Sparkles, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useState, useEffect } from 'react';
import type { PlanId } from '@/types/subscription';
import { PRO_PLAN_FEATURES, PLANS, calculateSavings, formatPrice, getPlanPrice } from '@/lib/plans';
import { useCurrency } from '@/hooks/use-currency';
import { ProComingSoonModal } from './ProComingSoonModal';

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  featureName?: string;
  requiredPlan?: PlanId;
}

export function UpgradeModal({
  open,
  onClose,
  title,
  subtitle,
  featureName = 'this feature',
}: UpgradeModalProps) {
  const { currency } = useCurrency();
  const [comingSoonOpen, setComingSoonOpen] = useState(false);

  // Close on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (open) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // Prevent body scroll when open
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const onUpgrade = () => {
    onClose();
    setComingSoonOpen(true);
  };
  const highlightedFeatures = PRO_PLAN_FEATURES.slice(0, 5);
  const displayTitle = title || `Unlock ${featureName}`;
  const displaySubtitle = subtitle || "This is a Pro feature. Upgrade to access it.";
  
  // Get pricing from centralized config
  const proMonthly = PLANS.find(p => p.id === 'pro_monthly');
  const proYearly = PLANS.find(p => p.id === 'pro_yearly');
  const yearlyDiscount = proYearly ? (calculateSavings(proYearly, currency) ?? 0) : 0;

  const proMonthlyPrice = proMonthly ? getPlanPrice(proMonthly, 'monthly', currency) : null;
  const proYearlyPrice = proYearly ? getPlanPrice(proYearly, 'yearly', currency) : null;

  return (
    <>
      <AnimatePresence>
        {open && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
              onClick={onClose}
              aria-hidden="true"
            />

            {/* Modal */}
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="upgrade-modal-title">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className={cn(
                  'relative w-full max-w-[440px] max-h-[75vh] flex flex-col',
                  'bg-card rounded-2xl border border-border shadow-2xl overflow-hidden'
                )}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header gradient — compact */}
                <div className="gradient-cta px-5 pt-4 pb-3.5 text-white text-center relative overflow-hidden flex-shrink-0">
                  <div className="absolute top-0 right-0 w-24 h-24 bg-white/5 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2" aria-hidden="true" />
                  <div className="relative z-10">
                    <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center mx-auto mb-1.5">
                      <Sparkles className="w-4.5 h-4.5" aria-hidden="true" />
                    </div>
                    <h2 id="upgrade-modal-title" className="text-base font-bold leading-snug">
                      {displayTitle}
                    </h2>
                    <p className="text-white/80 text-xs mt-0.5 leading-relaxed">
                      {displaySubtitle}
                    </p>
                  </div>
                </div>

                {/* Close button */}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="absolute top-3 right-3 w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors touch-auto z-20"
                >
                  <X className="w-3.5 h-3.5 text-white" aria-hidden="true" />
                </button>

                {/* Body — scrolls if content exceeds the viewport cap */}
                <div className="px-5 py-4 overflow-y-auto min-h-0">
                  <div className="text-center mb-3">
                    <div className="flex items-end justify-center gap-1">
                      <span className="text-2xl font-extrabold leading-none">{formatPrice(proMonthlyPrice, currency)}</span>
                      <span className="text-muted-foreground mb-0.5 text-xs">/month</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-1">
                      or {formatPrice(proYearlyPrice, currency)}/year{yearlyDiscount > 0 ? ` · Save ${yearlyDiscount}%` : ''}
                    </p>
                  </div>

                  {/* Features */}
                  <ul className="space-y-1.5 mb-4" aria-label="Pro plan features">
                    {highlightedFeatures.map((feature) => (
                      <li key={feature} className="flex items-center gap-2 text-xs">
                        <span className="w-3.5 h-3.5 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <Check className="w-2 h-2 text-primary" aria-hidden="true" />
                        </span>
                        <span className="text-muted-foreground leading-snug">{feature}</span>
                      </li>
                    ))}
                    <li className="text-[11px] text-muted-foreground pl-5">+ more features</li>
                  </ul>

                  {/* CTA Buttons */}
                  <div className="space-y-2">
                    <Button
                      onClick={onUpgrade}
                      className="w-full rounded-xl gradient-brand text-white border-0 font-semibold shadow-md hover:opacity-90 h-9 text-sm"
                    >
                      <Sparkles className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                      Upgrade to Pro
                    </Button>

                    <Button
                      variant="ghost"
                      onClick={onClose}
                      className="w-full rounded-xl text-muted-foreground text-xs h-8"
                    >
                      Maybe Later
                    </Button>
                  </div>
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>

      <ProComingSoonModal
        open={comingSoonOpen}
        onClose={() => setComingSoonOpen(false)}
        planName="Pro"
      />
    </>
  );
}
