'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, MapPin, Building2, Rocket, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AREAS } from './location-dropdown';
import FilterDropdown from './filter-dropdown';

interface StartupFiltersDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedArea: string;
  selectedSector: string;
  selectedStage: string;
  sectors: { label: string; value: string }[];
  stages: { label: string; value: string }[];
  onAreaChange: (value: string) => void;
  onSectorChange: (value: string) => void;
  onStageChange: (value: string) => void;
  onClearAll: () => void;
}

/**
 * Mobile-only bottom sheet for the Startup Radar secondary filters
 * (Area / Sector / Stage). Applied changes flow through the existing
 * client-side filter pipeline — no duplicate state or requests.
 */
export default function StartupFiltersDrawer({
  open,
  onClose,
  selectedArea,
  selectedSector,
  selectedStage,
  sectors,
  stages,
  onAreaChange,
  onSectorChange,
  onStageChange,
  onClearAll,
}: StartupFiltersDrawerProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Defer to an open nested dropdown so the first Esc closes just it.
      const nestedOpen = document.querySelector('[data-radar-nested="true"]');
      if (nestedOpen) return;
      onClose();
    };
    document.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open || !mounted) return null;

  const activeCount =
    (selectedArea !== 'All Areas' ? 1 : 0) +
    (selectedSector !== 'All Sectors' ? 1 : 0) +
    (selectedStage !== 'All Stages' ? 1 : 0);

  return createPortal(
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[9998] bg-black/40 backdrop-blur-xs animate-in fade-in-0 duration-200"
      />

      {/* Bottom Sheet */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="radar-filters-title"
        className="fixed inset-x-0 bottom-0 z-[9999] flex flex-col bg-background/98 dark:bg-[#0B0F17]/98 backdrop-blur-xl border-t border-border/80 dark:border-white/10 shadow-2xl rounded-t-2xl max-h-[80vh] transition-all animate-in slide-in-from-bottom duration-200 pointer-events-auto"
      >
        {/* Grab handle */}
        <div className="w-full flex justify-center py-2 cursor-pointer" onClick={onClose}>
          <div className="w-10 h-1 rounded-full bg-muted-foreground/30 dark:bg-white/20" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-4 pb-3 border-b border-border/40 dark:border-white/10 flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-primary flex-shrink-0" />
            <h2 id="radar-filters-title" className="text-sm font-bold text-foreground dark:text-[#F5F7FA]">Filters</h2>
            {activeCount > 0 && (
              <span className="text-[10px] font-semibold text-primary dark:text-[#38bdf8] bg-primary/10 border border-primary/20 rounded-full px-2 py-0.5">
                {activeCount} active
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted/50 dark:hover:bg-white/10 text-muted-foreground dark:text-[#F5F7FA] transition-colors cursor-pointer"
            aria-label="Close filters"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto scrollbar-thin p-4 space-y-5">
          {/* Area */}
          <section>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground dark:text-[#D7DCE5] mb-2 flex items-center gap-1.5">
              <MapPin className="w-3 h-3 text-primary" />
              Area
            </p>
            <FilterDropdown
              label="Area"
              icon={MapPin}
              options={AREAS}
              selectedValue={selectedArea}
              onChange={onAreaChange}
              defaultLabel="All Areas"
              defaultValue="All Areas"
              className="h-8.5 rounded-lg text-xs"
            />
          </section>

          {/* Sector */}
          <section>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground dark:text-[#D7DCE5] mb-2 flex items-center gap-1.5">
              <Building2 className="w-3 h-3 text-primary" />
              Sector
            </p>
            <FilterDropdown
              label="Sector"
              icon={Building2}
              options={sectors}
              selectedValue={selectedSector}
              onChange={onSectorChange}
              defaultLabel="All Sectors"
              defaultValue="All Sectors"
              className="h-8.5 rounded-lg text-xs"
            />
          </section>

          {/* Stage */}
          <section>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground dark:text-[#D7DCE5] mb-2 flex items-center gap-1.5">
              <Rocket className="w-3 h-3 text-primary" />
              Stage
            </p>
            <FilterDropdown
              label="Stage"
              icon={Rocket}
              options={stages}
              selectedValue={selectedStage}
              onChange={onStageChange}
              defaultLabel="All Stages"
              defaultValue="All Stages"
              className="h-8.5 rounded-lg text-xs"
            />
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-border/40 dark:border-white/10 flex-shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              onClearAll();
              onClose();
            }}
            className="h-9 rounded-xl text-xs font-medium flex-1 border-border/70 dark:border-white/10 text-foreground dark:text-[#F5F7FA] dark:hover:bg-white/5 touch-auto"
          >
            Clear Filters
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onClose}
            className="h-9 rounded-xl text-xs font-semibold flex-[1.6] gradient-brand text-white border-0 shadow-xs touch-auto"
          >
            Apply
          </Button>
        </div>
      </div>
    </>,
    document.body
  );
}