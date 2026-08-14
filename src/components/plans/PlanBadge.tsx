'use client';

import { cn } from '@/lib/utils';
import { Sparkles, Zap } from 'lucide-react';

interface PlanBadgeProps {
  planId: string | null | undefined;
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Plan indicator badge. Distinguishes FREE / PRO MONTHLY / PRO YEARLY so the
 * dashboard and headers can adapt to the user's actual plan.
 */
export function PlanBadge({ planId, className, size = 'md' }: PlanBadgeProps) {
  const isMonthly = planId === 'pro_monthly';
  const isYearly = planId === 'pro_yearly';
  const isPro = isMonthly || isYearly;

  if (isPro) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full font-bold border shadow-sm',
          size === 'sm' ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-xs',
          'text-amber-700 bg-amber-500/10 border-amber-500/25 dark:text-amber-400 dark:bg-amber-500/5 dark:border-amber-500/15',
          className
        )}
      >
        <Sparkles className={cn('text-amber-500', size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5')} aria-hidden="true" />
        PRO{isYearly ? ' YEARLY' : ' MONTHLY'}
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full font-bold border bg-muted/60 border-border/80 text-muted-foreground',
        size === 'sm' ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-xs',
        className
      )}
    >
      <Zap className={cn('text-muted-foreground/70', size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5')} aria-hidden="true" />
      FREE PLAN
    </span>
  );
}
