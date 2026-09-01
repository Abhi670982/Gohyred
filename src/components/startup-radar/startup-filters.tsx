'use client';

import { Filter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const AREAS = ['All Areas', 'Delhi', 'Gurugram', 'Noida', 'Faridabad', 'Ghaziabad'];
const HIRING_FILTERS = ['All Startups', 'Hiring Now'];

interface StartupFiltersProps {
  selectedArea: string;
  selectedHiring: string;
  hasActiveFilters: boolean;
  onAreaChange: (v: string) => void;
  onHiringChange: (v: string) => void;
  onClearAll: () => void;
}

export default function StartupFilters({
  selectedArea,
  selectedHiring,
  hasActiveFilters,
  onAreaChange,
  onHiringChange,
  onClearAll,
}: StartupFiltersProps) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin max-w-full min-w-0 flex-1">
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

      {/* Separator */}
      <div className="w-px h-4 bg-border/60 flex-shrink-0 mx-0.5" />

      {HIRING_FILTERS.map(opt => (
        <button
          key={opt}
          onClick={() => onHiringChange(selectedHiring === opt ? HIRING_FILTERS[0] : opt)}
          className={cn(
            'flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all',
            selectedHiring === opt
              ? 'bg-primary/10 text-primary border-primary/30 shadow-xs'
              : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
          )}
        >
          {opt}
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
