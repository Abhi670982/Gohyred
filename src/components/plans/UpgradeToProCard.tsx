'use client';

import { useState } from 'react';
import { Sparkles, Check, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ProComingSoonModal } from '@/components/pricing/ProComingSoonModal';

interface UpgradeToProCardProps {
  title?: string;
  description?: string;
  resetHint?: string; // e.g. "Your limit resets tomorrow."
  benefits?: string[];
  className?: string;
}

const DEFAULT_BENEFITS = [
  'Higher daily job access',
  'Unlimited job searches',
  'Unlimited Match My Skills',
  'More resume uploads every day',
  'Resume Analysis & ATS Score',
];

/**
 * Polished upgrade experience shown to FREE users who reach a limited
 * feature's quota. Never looks like an error — the app stays usable and the
 * card explains the benefit of upgrading with a clear CTA.
 */
export function UpgradeToProCard({
  title = 'Unlock more with Pro',
  description = "You've reached your free limit for this feature. Upgrade to Pro to continue with a higher allowance and additional features.",
  resetHint = 'Your limit resets tomorrow.',
  benefits = DEFAULT_BENEFITS,
  className,
}: UpgradeToProCardProps) {
  const [comingSoonOpen, setComingSoonOpen] = useState(false);

  return (
    <>
      <div
        role="status"
        aria-label="Upgrade to Pro"
        className={cn(
          'relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/6 via-card to-card p-6 sm:p-8',
          className
        )}
      >
        {/* Decorative glow */}
        <div className="absolute -right-16 -top-16 w-52 h-52 bg-primary/10 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -left-10 -bottom-16 w-40 h-40 bg-purple-500/5 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />

        <div className="relative z-10">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-2xl gradient-brand flex items-center justify-center text-white shadow-md flex-shrink-0">
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1 min-w-0">
              <h3 className="text-base sm:text-lg font-bold leading-snug">{title}</h3>
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{description}</p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
            {benefits.slice(0, 6).map((benefit) => (
              <p key={benefit} className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="w-4 h-4 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                  <Check className="w-2.5 h-2.5 text-primary" aria-hidden="true" />
                </span>
                {benefit}
              </p>
            ))}
          </div>

          <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Button
              size="sm"
              onClick={() => setComingSoonOpen(true)}
              className="w-full sm:w-auto rounded-xl gradient-brand text-white border-0 font-semibold h-10 px-6 shadow-md hover:opacity-90 sm:flex-none"
            >
              <Sparkles className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Upgrade to Pro
            </Button>
            {resetHint && (
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pl-0.5">
                <RefreshCcw className="w-3 h-3 flex-shrink-0" aria-hidden="true" />
                {resetHint}
              </p>
            )}
          </div>
        </div>
      </div>

      <ProComingSoonModal
        open={comingSoonOpen}
        onClose={() => setComingSoonOpen(false)}
        planName="Pro"
      />
    </>
  );
}
