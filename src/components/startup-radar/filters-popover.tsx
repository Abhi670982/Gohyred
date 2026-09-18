'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, ChevronDown, MapPin, Building2, Rocket } from 'lucide-react';
import { cn } from '@/lib/utils';
import FilterDropdown from './filter-dropdown';
import { AREAS } from './location-dropdown';

interface FiltersPopoverProps {
  selectedArea: string;
  selectedSector: string;
  selectedStage: string;
  sectors: { label: string; value: string }[];
  stages: { label: string; value: string }[];
  onAreaChange: (v: string) => void;
  onSectorChange: (v: string) => void;
  onStageChange: (v: string) => void;
  onClearAll: () => void;
}

interface PanelPosition {
  top: number;
  right: number;
}

/**
 * Compact "Filters ▼" button + popover for the Startup Radar toolbar.
 * Holds the secondary filters (Area / Sector / Stage) as small dropdowns so
 * they stay out of the main toolbar. All changes flow through the existing
 * client-side filter pipeline — no duplicate state or requests.
 */
export default function FiltersPopover({
  selectedArea,
  selectedSector,
  selectedStage,
  sectors,
  stages,
  onAreaChange,
  onSectorChange,
  onStageChange,
  onClearAll,
}: FiltersPopoverProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState<PanelPosition>({ top: 0, right: 0 });

  const activeCount =
    (selectedArea !== 'All Areas' ? 1 : 0) +
    (selectedSector !== 'All Sectors' ? 1 : 0) +
    (selectedStage !== 'All Stages' ? 1 : 0);

  const PANEL_WIDTH = 252;

  const updatePanelPos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const right = Math.min(window.innerWidth - 8, rect.right);
    setPanelPos({
      top: rect.bottom + 6,
      right: Math.max(PANEL_WIDTH, right),
    });
  }, []);

  const toggleOpen = useCallback(() => {
    setIsOpen(prev => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => updatePanelPos());
      }
      return next;
    });
  }, [updatePanelPos]);

  useEffect(() => {
    if (!isOpen) return;
    const recalc = () => updatePanelPos();
    window.addEventListener('scroll', recalc, { passive: true });
    window.addEventListener('resize', recalc);
    return () => {
      window.removeEventListener('scroll', recalc);
      window.removeEventListener('resize', recalc);
    };
  }, [isOpen, updatePanelPos]);

  // Close on outside click (ignoring nested dropdown menus portaled to <body>)
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (target instanceof Element && target.closest('[data-radar-nested="true"]')) return;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  // Close on Escape — defer to an open nested dropdown so the first Esc closes
  // just that dropdown, and the next Esc closes the popover.
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const nestedOpen = document.querySelector('[data-radar-nested="true"]');
      if (nestedOpen) return;
      setIsOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen]);

  const panel = isOpen ? createPortal(
    <div
      ref={panelRef}
      id="startup-radar-filters-popover"
      role="dialog"
      aria-modal="false"
      aria-label="Filter Startup Radar"
      className={cn(
        'fixed z-[99999] w-[252px]',
        'bg-card dark:bg-[#0B0F17] border border-border/80 dark:border-white/10 rounded-xl shadow-xl',
        'p-3 space-y-3 animate-in fade-in-0 zoom-in-95',
        '[animation-duration:150ms]'
      )}
      style={{ top: panelPos.top, right: panelPos.right }}
    >
      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground dark:text-[#D7DCE5]">
        Filter by
      </p>

      <FilterField label="Area" icon={MapPin}>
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
      </FilterField>

      <FilterField label="Sector" icon={Building2}>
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
      </FilterField>

      <FilterField label="Stage" icon={Rocket}>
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
      </FilterField>

      {activeCount > 0 && (
        <button
          type="button"
          onClick={() => {
            onClearAll();
            setIsOpen(false);
            triggerRef.current?.focus();
          }}
          className="w-full h-8 rounded-lg text-[11px] font-semibold text-red-500 dark:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          Clear Filters
        </button>
      )}
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggleOpen}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-controls="startup-radar-filters-popover"
        aria-label={activeCount > 0 ? `Filters (${activeCount} active)` : 'Filters'}
        className={cn(
          'relative flex items-center gap-1.5 h-7 lg:h-8.5 px-2.5 lg:px-3 rounded-lg text-[11px] lg:text-xs font-medium border transition-all whitespace-nowrap shrink-0 cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1',
          activeCount > 0
            ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
            : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground dark:hover:bg-white/5'
        )}
      >
        <SlidersHorizontal
          className={cn('w-3.5 h-3.5 flex-shrink-0', activeCount > 0 ? 'text-primary' : 'text-muted-foreground dark:text-[#D7DCE5]')}
        />
        <span>Filters</span>
        <ChevronDown
          className={cn(
            'w-3 h-3 lg:w-3.5 lg:h-3.5 flex-shrink-0 transition-transform duration-150 text-muted-foreground dark:text-[#D7DCE5]',
            isOpen && 'rotate-180'
          )}
        />
        {activeCount > 0 && (
          <span
            className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-primary text-white text-[9px] font-bold leading-[15px] text-center ring-2 ring-background"
            aria-hidden="true"
          >
            {activeCount}
          </span>
        )}
      </button>

      {panel}
    </div>
  );
}

function FilterField({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: React.ElementType;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground dark:text-[#D7DCE5]">
        <Icon className="w-3 h-3 text-primary" />
        {label}
      </p>
      {children}
    </div>
  );
}