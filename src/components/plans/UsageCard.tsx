'use client';

import { cn } from '@/lib/utils';
import { CheckCircle2, Infinity as InfinityIcon } from 'lucide-react';

interface UsageCardProps {
  title: string;
  used: number;
  limit: number | null; // null = unlimited
  remaining?: number | null;
  resetLabel?: string; // e.g. "Resets tomorrow" / "Resets Monday"
  periodLabel?: string; // e.g. "Today" / "This week"
  icon?: React.ReactNode;
  className?: string;
}

/**
 * Live usage card. Renders a real count from the backend usage API.
 * Unlimited features show a subtle premium "Unlimited" indicator instead of
 * "0 / ∞".
 */
export function UsageCard({
  title,
  used,
  limit,
  remaining,
  resetLabel,
  periodLabel,
  icon,
  className,
}: UsageCardProps) {
  const isUnlimited = limit === null;
  const percent = isUnlimited ? 100 : Math.min(100, Math.round((used / (limit || 1)) * 100));
  const nearLimit = !isUnlimited && used >= limit;
  const approachingLimit = !isUnlimited && !nearLimit && limit - used <= Math.max(1, Math.round(limit * 0.2));

  return (
    <div className={cn('card-premium p-4 sm:p-5 space-y-3', className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && <div className="text-primary flex-shrink-0">{icon}</div>}
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{title}</p>
            {periodLabel && (
              <p className="text-[10px] text-muted-foreground font-medium mt-0.5">{periodLabel}</p>
            )}
          </div>
        </div>

        {isUnlimited ? (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 flex-shrink-0">
            <InfinityIcon className="w-3 h-3" aria-hidden="true" />
            Unlimited
          </span>
        ) : (
          <span
            className={cn(
              'text-sm font-extrabold tabular-nums flex-shrink-0',
              nearLimit ? 'text-red-500' : approachingLimit ? 'text-amber-500' : 'text-foreground'
            )}
          >
            {used} <span className="text-muted-foreground font-semibold">/ {limit}</span>
          </span>
        )}
      </div>

      {!isUnlimited && (
        <div className="space-y-1.5">
          <div className="h-1.5 bg-muted rounded-full overflow-hidden" role="progressbar" aria-label={`${title} usage`}>
            <div
              className={cn(
                'h-full rounded-full transition-all duration-500',
                nearLimit ? 'bg-red-500' : approachingLimit ? 'bg-amber-500' : 'bg-primary'
              )}
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              {remaining !== undefined && remaining !== null && !nearLimit ? (
                <>
                  <CheckCircle2 className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                  {remaining} remaining
                </>
              ) : nearLimit ? (
                <span className="text-red-500 font-semibold">Limit reached</span>
              ) : null}
            </span>
            {resetLabel && <span className="text-right">{resetLabel}</span>}
          </div>
        </div>
      )}

      {isUnlimited && (
        <p className="text-[11px] text-muted-foreground flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3 text-emerald-500" aria-hidden="true" />
          Included with your plan
          {resetLabel && <span className="ml-auto">{resetLabel}</span>}
        </p>
      )}
    </div>
  );
}
