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
 * All Areas dropdown + All Startups / Hiring Now chips.
 * Sector / Stage live behind the "Filters" popover (desktop) and the
 * Filters sheet (mobile) so the toolbar never needs horizontal scrolling.
 */
export default function StartupFilters({
  selectedArea,
  selectedHiring,
  onAreaChange,
  onHiringChange,
}: StartupFiltersProps) {
  return (
    <div className="flex items-center gap-1.5 lg:gap-2 flex-wrap">
      <LocationDropdown
        selectedArea={selectedArea}
        onAreaChange={onAreaChange}
      />

      {/* Separator */}
      <div className="w-px h-4 lg:h-5 bg-border/60 dark:bg-white/10 flex-shrink-0" />

      {HIRING_FILTERS.map(opt => (
        <button
          key={opt}
          type="button"
          onClick={() => onHiringChange(selectedHiring === opt ? HIRING_FILTERS[0] : opt)}
          className={cn(
            'flex-shrink-0 px-2.5 lg:px-3 h-7 lg:h-8.5 rounded-lg text-[11px] lg:text-xs font-medium border transition-all whitespace-nowrap cursor-pointer',
            'lg:inline-flex lg:items-center',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1',
            selectedHiring === opt
              ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
              : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground dark:hover:bg-white/5'
          )}
        >
          {opt}
        </button>
      ))}
    </div>
  );
}
