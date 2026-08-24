'use client';

import { Filter, X } from 'lucide-react';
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
  selectedSector: string;
  selectedFunding: string;
  selectedHiring: string;
  showExpanded: boolean;
  onAreaChange: (v: string) => void;
  onSectorChange: (v: string) => void;
  onFundingChange: (v: string) => void;
  onHiringChange: (v: string) => void;
  onToggleExpanded: () => void;
  onClearAll: () => void;
  hasActiveFilters: boolean;
}

export default function StartupFilters({
  selectedArea, selectedSector, selectedFunding, selectedHiring,
  showExpanded, onAreaChange, onSectorChange, onFundingChange, onHiringChange,
  onToggleExpanded, onClearAll, hasActiveFilters,
}: StartupFiltersProps) {
  return (
    <div className="flex-shrink-0">
      {/* Quick filter chips */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
        <Button
          variant="outline"
          size="sm"
          onClick={onToggleExpanded}
          className={cn(
            'rounded-xl h-8 text-xs gap-1.5 flex-shrink-0',
            showExpanded && 'bg-primary/10 text-primary border-primary/30'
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
                ? 'bg-primary/10 text-primary border-primary/30'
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

      {/* Expanded filters */}
      {showExpanded && (
        <div className="flex flex-wrap gap-4 mt-3 pb-3 border-t border-border/40 pt-3">
          <FilterGroup label="Sector" options={SECTORS} selected={selectedSector} onSelect={onSectorChange} />
          <FilterGroup label="Funding" options={FUNDING_STAGES} selected={selectedFunding} onSelect={onFundingChange} />
          <FilterGroup label="Hiring" options={HIRING_FILTERS} selected={selectedHiring} onSelect={onHiringChange} />
        </div>
      )}
    </div>
  );
}

function FilterGroup({ label, options, selected, onSelect }: {
  label: string; options: string[]; selected: string; onSelect: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="flex gap-1.5 flex-wrap">
        {options.map(opt => (
          <button
            key={opt}
            onClick={() => onSelect(selected === opt ? options[0] : opt)}
            className={cn(
              'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all',
              selected === opt
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'border-border/50 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
