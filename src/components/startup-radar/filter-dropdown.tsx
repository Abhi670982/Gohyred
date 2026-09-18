'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import type { ElementType } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FilterDropdownProps {
  label: string;
  icon?: ElementType;
  options: { label: string; value: string }[];
  selectedValue: string;
  onChange: (value: string) => void;
  defaultLabel: string;
  defaultValue: string;
  className?: string;
}

export default function FilterDropdown({
  label,
  icon: Icon,
  options,
  selectedValue,
  onChange,
  defaultLabel,
  defaultValue,
  className,
}: FilterDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedDisplayLabel = options.find(o => o.value === selectedValue)?.label || defaultLabel;
  const isFiltered = selectedValue !== defaultValue;

  // Compute menu position from trigger button with viewport bounds protection.
  // Opens downward when there is room; flips upward near the bottom of the screen
  // so the menu is never clipped (important inside bottom sheets / lower toolbars).
  const updateMenuPos = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = 180;
    const safeLeft = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    const dropHeight = Math.min(280, options.length * 36 + 10);
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const top =
      spaceBelow >= dropHeight
        ? rect.bottom + 4
        : Math.max(8, rect.top - dropHeight - 4);
    setMenuPos({ top, left: safeLeft });
  }, [options.length]);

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
    onChange(value);
    setIsOpen(false);
    triggerRef.current?.focus();
  }, [onChange]);

  const menu = isOpen ? createPortal(
    <div
      ref={menuRef}
      role="listbox"
      aria-label={label}
      data-radar-nested="true"
      onKeyDown={handleMenuKeyDown}
      className={cn(
        'fixed z-[99999] min-w-[180px] max-h-[300px] overflow-y-auto scrollbar-thin',
        'bg-card dark:bg-[#0B0F17] border border-border/80 dark:border-white/10 rounded-xl shadow-xl',
        'py-1 animate-in fade-in-0 zoom-in-95',
        '[animation-duration:150ms]'
      )}
      style={{ top: menuPos.top, left: menuPos.left }}
    >
      {options.map(opt => {
        const isSelected = selectedValue === opt.value;
        return (
          <button
            key={opt.value}
            role="option"
            aria-selected={isSelected}
            onClick={() => handleSelect(opt.value)}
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
            <span className="truncate">{opt.label}</span>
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
          'flex items-center gap-1.5 px-2.5 h-7 rounded-md text-[11px] font-medium border transition-all w-full',
          'lg:h-8.5 lg:px-3 lg:text-xs lg:rounded-lg',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-1',
          isFiltered
            ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 shadow-xs font-semibold'
            : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground',
          className
        )}
      >
        {Icon && <Icon className="w-3 h-3 lg:w-3.5 lg:h-3.5 flex-shrink-0 text-primary" />}
        <span className="truncate flex-1 text-left">{selectedDisplayLabel}</span>
        <ChevronDown className={cn(
          'w-3 h-3 lg:w-3.5 lg:h-3.5 flex-shrink-0 transition-transform duration-150 text-muted-foreground dark:text-[#D7DCE5]',
          isOpen && 'rotate-180'
        )} />
      </button>

      {menu}
    </div>
  );
}