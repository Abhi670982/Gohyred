'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, MapPin, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export const AREAS = [
  { label: 'All Areas', value: 'All Areas' },
  { label: 'Delhi', value: 'Delhi' },
  { label: 'Gurugram', value: 'Gurugram' },
  { label: 'Noida', value: 'Noida' },
  { label: 'Ghaziabad', value: 'Ghaziabad' },
  { label: 'Faridabad', value: 'Faridabad' },
];

interface LocationDropdownProps {
  selectedArea: string;
  onAreaChange: (value: string) => void;
}

export default function LocationDropdown({ selectedArea, onAreaChange }: LocationDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedLabel = AREAS.find(a => a.value === selectedArea)?.label || 'All Areas';
  const isFiltered = selectedArea !== 'All Areas';

  // Compute menu position from trigger button with viewport bounds protection
  const updateMenuPos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = 165;
    const safeLeft = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    setMenuPos({
      top: rect.bottom + 4,
      left: safeLeft,
    });
  }, []);

  // Open / close
  const toggleOpen = useCallback(() => {
    setIsOpen(prev => {
      const next = !prev;
      if (next) {
        // Defer so the menu DOM exists before measuring
        requestAnimationFrame(() => updateMenuPos());
      }
      return next;
    });
  }, [updateMenuPos]);

  // Recalculate position on scroll / resize while open
  useEffect(() => {
    if (!isOpen) return;
    const recalc = () => updateMenuPos();
    window.addEventListener('scroll', recalc, { passive: true });
    window.addEventListener('resize', recalc);
    return () => {
      window.removeEventListener('scroll', recalc);
      window.removeEventListener('resize', recalc);
    };
  }, [isOpen, updateMenuPos]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) return;
      setIsOpen(false);
    };
    // Use mousedown so it fires before the button's onClick
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen]);

  // Keyboard navigation inside menu
  const handleMenuKeyDown = useCallback((e: React.KeyboardEvent) => {
    const items = menuRef.current?.querySelectorAll('[role="option"]');
    if (!items || items.length === 0) return;

    const currentIndex = Array.from(items).findIndex(item => item === document.activeElement);

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = currentIndex < items.length - 1 ? currentIndex + 1 : 0;
      (items[next] as HTMLElement).focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = currentIndex > 0 ? currentIndex - 1 : items.length - 1;
      (items[prev] as HTMLElement).focus();
    }
  }, []);

  const handleSelect = useCallback((value: string) => {
    onAreaChange(value);
    setIsOpen(false);
    triggerRef.current?.focus();
  }, [onAreaChange]);

  const menu = isOpen ? createPortal(
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Select location"
      onKeyDown={handleMenuKeyDown}
      className={cn(
        'fixed z-[99999] min-w-[160px]',
        'bg-card dark:bg-[#0B0F17] border border-border/80 dark:border-white/10 rounded-xl shadow-xl',
        'py-1 animate-in fade-in-0 zoom-in-95',
        '[animation-duration:150ms]'
      )}
      style={{ top: menuPos.top, left: menuPos.left }}
    >
      {AREAS.map(area => {
        const isSelected = selectedArea === area.value;
        return (
          <button
            key={area.value}
            role="option"
            aria-selected={isSelected}
            onClick={() => handleSelect(area.value)}
            className={cn(
              'w-full flex items-center gap-2 px-3 py-2 text-[11px] font-medium text-left transition-colors',
              'hover:bg-muted/60 dark:hover:bg-white/5 focus-visible:bg-muted/60 focus-visible:outline-none',
              isSelected ? 'text-primary dark:text-[#38bdf8] font-semibold' : 'text-foreground dark:text-[#F5F7FA]'
            )}
          >
            <div className={cn(
              'w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors',
              isSelected
                ? 'bg-primary border-primary text-primary-foreground'
                : 'border-border/60 dark:border-white/20'
            )}>
              {isSelected && <Check className="w-2.5 h-2.5" />}
            </div>
            <span>{area.label}</span>
          </button>
        );
      })}
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        onClick={toggleOpen}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={cn(
          'flex items-center gap-1.5 px-2.5 h-7 rounded-md text-[11px] font-medium border transition-all',
          'max-sm:px-2 max-sm:gap-1',
          'lg:h-8.5 lg:px-3 lg:text-xs lg:rounded-lg',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1',
          isFiltered
            ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
            : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground'
        )}
      >
        <MapPin className="w-3 h-3 lg:w-3.5 lg:h-3.5 flex-shrink-0 text-primary" />
        <span className="truncate max-w-[80px] max-sm:max-w-[64px] lg:max-w-[100px]">{selectedLabel}</span>
        <ChevronDown className={cn(
          'w-3 h-3 lg:w-3.5 lg:h-3.5 flex-shrink-0 transition-transform duration-150 text-muted-foreground dark:text-[#D7DCE5]',
          isOpen && 'rotate-180'
        )} />
      </button>

      {menu}
    </div>
  );
}
