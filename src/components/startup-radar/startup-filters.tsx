'use client';

import { Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const AREAS = ['All Areas', 'Delhi', 'Gurugram', 'Noida', 'Faridabad', 'Ghaziabad'];
const SECTORS = ['All Sectors', 'AI', 'SaaS', 'FinTech', 'EdTech', 'HealthTech', 'E-commerce', 'Mobility', 'Developer Tools', 'Other'];
const FUNDING_STAGES = ['All Stages', 'Bootstrapped', 'Pre-Seed', 'Seed', 'Series A', 'Series B', 'Series C+', 'Growth'];
const HIRING_FILTERS = ['All Startups', 'Hiring Now'];

export const FUNDING_STAGE_MAP: Record<string, string> = {
  'Bootstrapped': 'bootstrapped',
  'Pre-Seed': 'pre_seed',
  'Seed': 'seed',
  'Series A': 'series_a',
  'Series B': 'series_b',
  'Series C+': 'series_c',
  'Growth': 'growth',
};

interface StartupFiltersProps {
  selectedArea: string;
  showExpanded: boolean;
  onAreaChange: (v: string) => void;
  onToggleExpanded: () => void;
  onClearAll: () => void;
  hasActiveFilters: boolean;
}

export default function StartupFilters({
  selectedArea,
  showExpanded,
  onAreaChange,
  onToggleExpanded,
  onClearAll,
  hasActiveFilters,
}: StartupFiltersProps) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 scrollbar-thin max-w-full min-w-0 flex-1">
      <Button
        variant="outline"
        size="sm"
        onClick={onToggleExpanded}
        className={cn(
          'rounded-xl h-8 text-xs gap-1.5 flex-shrink-0 transition-all',
          showExpanded && 'bg-primary/10 text-primary border-primary/30 font-semibold shadow-xs'
        )}
      >
        <Filter className="w-3.5 h-3.5" />
        Filters
        {hasActiveFilters && <span className="w-1.5 h-1.5 rounded-full bg-primary" />}
      </Button>

      {AREAS.slice(1).map(area => (
        <button
          key={area}
          onClick={() => onAreaChange(selectedArea === area ? 'All Areas' : area)}
          className={cn(
            'flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all',
            selectedArea === area
              ? 'bg-primary/10 text-primary border-primary/30 shadow-xs'
              : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
          )}
        >
          {area}
        </button>
      ))}

      {hasActiveFilters && (
        <button
          onClick={onClearAll}
          className="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors"
        >
          Clear All
        </button>
      )}
    </div>
  );
}

interface ExpandedFilterBarProps {
  selectedSector: string;
  selectedFunding: string;
  selectedHiring: string;
  onSectorChange: (v: string) => void;
  onFundingChange: (v: string) => void;
  onHiringChange: (v: string) => void;
}

export function ExpandedFilterBar({
  selectedSector,
  selectedFunding,
  selectedHiring,
  onSectorChange,
  onFundingChange,
  onHiringChange,
}: ExpandedFilterBarProps) {
  return (
    <div className="absolute top-0 left-0 right-0 z-[2000] bg-card/95 dark:bg-zinc-950/98 backdrop-blur-xl border-b border-border/80 dark:border-zinc-800/80 shadow-lg px-4 py-2.5 space-y-2 max-w-full overflow-hidden transition-all animate-in fade-in slide-in-from-top-1 duration-150 pointer-events-auto">
      <div className="max-w-[1600px] mx-auto space-y-2">
        <FilterRow label="Sector" options={SECTORS} selected={selectedSector} onSelect={onSectorChange} dotColor="bg-primary" />
        <FilterRow label="Funding Stage" options={FUNDING_STAGES} selected={selectedFunding} onSelect={onFundingChange} dotColor="bg-indigo-500" />
        <FilterRow label="Hiring Status" options={HIRING_FILTERS} selected={selectedHiring} onSelect={onHiringChange} dotColor="bg-emerald-500" />
      </div>
    </div>
  );
}

function FilterRow({ label, options, selected, onSelect, dotColor }: {
  label: string; options: string[]; selected: string; onSelect: (v: string) => void; dotColor: string;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 min-w-0 max-w-full">
      <div className="flex items-center gap-1.5 sm:w-28 flex-shrink-0">
        <span className={cn("w-1.5 h-1.5 rounded-full flex-shrink-0", dotColor)} />
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-muted-foreground/80 whitespace-nowrap">
          {label}
        </span>
      </div>
      <div className="flex flex-wrap gap-1 flex-1 min-w-0 max-w-full">
        {options.map(opt => (
          <button
            key={opt}
            onClick={() => onSelect(selected === opt ? options[0] : opt)}
            className={cn(
              'px-2.5 py-0.5 rounded-lg text-[11px] font-medium border transition-all whitespace-nowrap h-7 flex items-center justify-center',
              selected === opt
                ? 'bg-primary/10 text-primary border-primary/30 font-semibold shadow-2xs'
                : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
