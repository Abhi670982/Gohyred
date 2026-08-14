'use client';

import Link from 'next/link';
import { Timer, ArrowRight, LayoutDashboard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ProLimitReachedCardProps {
  title?: string;
  description?: string;
  resetLabel?: string; // e.g. "Resets tomorrow" / "Resets Monday"
  className?: string;
}

/**
 * Modern reset card shown to PRO users who reached a limited quota.
 * No aggressive upgrade messaging, no error-looking red UI — explains when
 * the allowance resets and routes back to the dashboard.
 */
export function ProLimitReachedCard({
  title = 'Daily limit reached',
  description = "You've reached your current limit for this feature.",
  resetLabel = 'Resets tomorrow',
  className,
}: ProLimitReachedCardProps) {
  return (
    <div
      role="status"
      aria-label="Limit reached"
      className={cn(
        'relative overflow-hidden rounded-2xl border border-border bg-card p-6 sm:p-8',
        className
      )}
    >
      <div className="absolute -right-14 -top-14 w-44 h-44 bg-amber-500/8 rounded-full blur-3xl pointer-events-none" aria-hidden="true" />

      <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center gap-5">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center flex-shrink-0">
          <Timer className="w-6 h-6 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <h3 className="text-base sm:text-lg font-bold leading-snug">{title}</h3>
          <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">{description}</p>
          <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 pt-1">
            <Timer className="w-3.5 h-3.5" aria-hidden="true" />
            {resetLabel}
          </p>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-2 sm:flex-shrink-0">
          <p className="text-xs text-muted-foreground">Try it later when your limit resets →</p>
          <Link href="/dashboard">
            <Button
              size="sm"
              variant="outline"
              className="rounded-xl border-border font-medium h-9 px-4"
            >
              <LayoutDashboard className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              View Dashboard
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" aria-hidden="true" />
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
