'use client';

import LocationDropdown from './location-dropdown';
import { cn } from '@/lib/utils';

export const HIRING_FILTERS = ['All Startups', 'Hiring Now'];

interface StartupFiltersProps {
  selectedArea: string;
  selectedHiring: string;
  hasActiveFilters: boolean;
  onAreaChange: (v: string) => void;
  onHiringChange: (v: string) => void;
  onClearAll: () => void;
  /** 'full' (default): area + hiring chips + clear, used on desktop. 'compact': mobile inline area selector only — hiring chips live in the Filters drawer. */
  variant?: 'full' | 'compact';
}

export default function StartupFilters({
  selectedArea,
  selectedHiring,
  hasActiveFilters,
  onAreaChange,
  onHiringChange,
  onClearAll,
  variant = 'full',
}: StartupFiltersProps) {
  const compact = variant === 'compact';

  return (
    <div
      className={
        compact
          ? 'flex items-center gap-1.5 shrink-0 min-w-0'
          : 'flex items-center gap-1 sm:gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin max-w-full min-w-0 flex-1'
      }
    >
      <LocationDropdown
        selectedArea={selectedArea}
        onAreaChange={onAreaChange}
      />

      {!compact && (
        <>
          {/* Separator */}
          <div className="w-px h-3.5 sm:h-4 lg:h-5 bg-border/60 dark:bg-white/10 flex-shrink-0 mx-0.5 lg:mx-1" />

          {HIRING_FILTERS.map(opt => (
            <button
              key={opt}
              onClick={() => onHiringChange(selectedHiring === opt ? HIRING_FILTERS[0] : opt)}
              className={cn(
                'flex-shrink-0 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-medium border transition-all whitespace-nowrap cursor-pointer',
                'lg:h-8.5 lg:px-3.5 lg:text-xs lg:inline-flex lg:items-center',
                selectedHiring === opt
                  ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
                  : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground dark:hover:bg-white/5'
              )}
            >
              {opt}
            </button>
          ))}

          {hasActiveFilters && (
            <button
              onClick={onClearAll}
              className="flex-shrink-0 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors whitespace-nowrap lg:h-8.5 lg:px-3 lg:inline-flex lg:items-center cursor-pointer"
            >
              Clear
            </button>
          )}
        </>
      )}
    </div>
  );
}
