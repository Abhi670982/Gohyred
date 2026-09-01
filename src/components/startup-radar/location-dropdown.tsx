'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { ChevronDown, MapPin, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

const AREAS = [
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
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const selectedLabel = AREAS.find(a => a.value === selectedArea)?.label || 'All Areas';
  const isFiltered = selectedArea !== 'All Areas';

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  // Keyboard navigation
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      buttonRef.current?.focus();
    }
    if (e.key === 'ArrowDown' && isOpen) {
      e.preventDefault();
      const items = dropdownRef.current?.querySelectorAll('[role="option"]');
      const currentIndex = Array.from(items || []).findIndex(item => item === document.activeElement);
      const nextIndex = currentIndex < (items?.length || 0) - 1 ? currentIndex + 1 : 0;
      (items?.[nextIndex] as HTMLElement)?.focus();
    }
    if (e.key === 'ArrowUp' && isOpen) {
      e.preventDefault();
      const items = dropdownRef.current?.querySelectorAll('[role="option"]');
      const currentIndex = Array.from(items || []).findIndex(item => item === document.activeElement);
      const prevIndex = currentIndex > 0 ? currentIndex - 1 : (items?.length || 1) - 1;
      (items?.[prevIndex] as HTMLElement)?.focus();
    }
  }, [isOpen]);

  const handleSelect = useCallback((value: string) => {
    onAreaChange(value);
    setIsOpen(false);
    buttonRef.current?.focus();
  }, [onAreaChange]);

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        ref={buttonRef}
        onClick={() => setIsOpen(!isOpen)}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={cn(
          'flex items-center gap-1.5 px-2.5 h-7 rounded-md text-[11px] font-medium border transition-all',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1',
          isFiltered
            ? 'bg-primary/10 text-primary border-primary/30 shadow-xs'
            : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
        )}
      >
        <MapPin className="w-3 h-3 flex-shrink-0" />
        <span className="truncate max-w-[80px]">{selectedLabel}</span>
        <ChevronDown className={cn(
          'w-3 h-3 flex-shrink-0 transition-transform duration-150',
          isOpen && 'rotate-180'
        )} />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label="Select location"
          className={cn(
            'absolute top-full left-0 mt-1 z-50 min-w-[160px]',
            'bg-card border border-border/80 rounded-xl shadow-lg',
            'py-1 animate-in fade-in-0 zoom-in-95',
            '[animation-duration:150ms]',
            'pointer-events-auto'
          )}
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
                  'hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none',
                  isSelected ? 'text-primary' : 'text-foreground'
                )}
              >
                <div className={cn(
                  'w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors',
                  isSelected
                    ? 'bg-primary border-primary text-primary-foreground'
                    : 'border-border/60'
                )}>
                  {isSelected && <Check className="w-2.5 h-2.5" />}
                </div>
                <span>{area.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
