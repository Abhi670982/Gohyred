'use client';

import { useEffect } from 'react';
import { X, Check, MapPin, Building2, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { AREAS } from './location-dropdown';
import { HIRING_FILTERS } from './startup-filters';

interface StartupFiltersDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedArea: string;
  selectedHiring: string;
  hasActiveFilters: boolean;
  onAreaChange: (value: string) => void;
  onHiringChange: (value: string) => void;
  onClearAll: () => void;
}

/**
 * Mobile-only bottom sheet that exposes the SAME Startup Radar filters that
 * already exist on the page (Area + Startup Type). Opening it is a UI-only
 * operation — applied changes flow through the existing client-side filter
 * pipeline; no additional requests or state are created.
 */
export default function StartupFiltersDrawer({
  open,
  onClose,
  selectedArea,
  selectedHiring,
  onAreaChange,
  onHiringChange,
  onClearAll,
}: StartupFiltersDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const activeCount =
    (selectedArea !== 'All Areas' ? 1 : 0) +
    (selectedHiring === 'Hiring Now' ? 1 : 0);

  return (
    <>
      {/* Backdrop */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-[9998] bg-black/30 animate-in fade-in-0 duration-200"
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
            <div role="radiogroup" aria-label="Area" className="grid grid-cols-1 gap-1">
              {AREAS.map(area => {
                const isSelected = selectedArea === area.value;
                return (
                  <button
                    key={area.value}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onAreaChange(area.value)}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium text-left border transition-all cursor-pointer',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                      isSelected
                        ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
                        : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground dark:hover:bg-white/5'
                    )}
                  >
                    <span
                      className={cn(
                        'w-4 h-4 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors',
                        isSelected
                          ? 'bg-primary border-primary text-primary-foreground'
                          : 'border-border/60 dark:border-white/20'
                      )}
                    >
                      {isSelected && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className={isSelected ? 'font-semibold' : ''}>{area.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Startup Type */}
          <section>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground dark:text-[#D7DCE5] mb-2 flex items-center gap-1.5">
              <Building2 className="w-3 h-3 text-primary" />
              Startup Type
            </p>
            <div role="radiogroup" aria-label="Startup type" className="grid grid-cols-2 gap-2">
              {HIRING_FILTERS.map(opt => {
                const isSelected = selectedHiring === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onHiringChange(opt)}
                    className={cn(
                      'px-3 py-2.5 rounded-xl text-[13px] font-medium border text-center transition-all cursor-pointer',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                      isSelected
                        ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
                        : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground dark:hover:bg-white/5'
                    )}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-4 py-3 border-t border-border/40 dark:border-white/10 flex-shrink-0">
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
            Clear all
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onClose}
            className="h-9 rounded-xl text-xs font-semibold flex-[1.6] gradient-brand text-white border-0 shadow-xs touch-auto"
          >
            Apply filters
          </Button>
        </div>
      </div>
    </>
  );
}