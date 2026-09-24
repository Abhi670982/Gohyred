'use client';

import LocationDropdown from './location-dropdown';
import { cn } from '@/lib/utils';

export const HIRING_FILTERS = ['All Startups', 'Hiring Now'];

interface StartupFiltersProps {
  selectedArea: string;
  selectedHiring: string;
  onAreaChange: (v: string) => void;
  onHiringChange: (v: string) => void;
}

/**
 * Primary inline filter group shown in the Startup Radar toolbar:
 * Location Dropdown + Segmented Hiring status switch.
 */
export default function StartupFilters({
  selectedArea,
  selectedHiring,
  onAreaChange,
  onHiringChange,
}: StartupFiltersProps) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <LocationDropdown
        selectedArea={selectedArea}
        onAreaChange={onAreaChange}
      />

      {/* Segmented Hiring Status Switch */}
      <div className="inline-flex p-0.5 rounded-lg bg-muted/50 dark:bg-zinc-900/70 border border-border/60 dark:border-white/10 h-8 lg:h-8.5 items-center">
        {HIRING_FILTERS.map(opt => {
          const isSelected = selectedHiring === opt;
          const isHiringNow = opt === 'Hiring Now';

          return (
            <button
              key={opt}
              type="button"
              onClick={() => onHiringChange(opt)}
              className={cn(
                'px-2.5 h-7 rounded-md text-[11px] lg:text-xs font-medium transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap',
                'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
                isSelected
                  ? isHiringNow
                    ? 'bg-background dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 font-semibold shadow-xs border border-emerald-500/20'
                    : 'bg-background dark:bg-zinc-800 text-foreground dark:text-[#F5F7FA] font-semibold shadow-xs border border-border/50 dark:border-white/10'
                  : 'text-muted-foreground dark:text-[#D7DCE5] hover:text-foreground dark:hover:text-[#F5F7FA]'
              )}
            >
              {isHiringNow && (
                <span className={cn(
                  "w-1.5 h-1.5 rounded-full transition-all",
                  isSelected ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/40"
                )} />
              )}
              <span>{opt}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

