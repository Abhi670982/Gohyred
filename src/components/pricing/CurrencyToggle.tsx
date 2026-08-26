'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { useCurrency } from '@/hooks/use-currency';
import { cn } from '@/lib/utils';

interface CurrencyToggleProps {
  className?: string;
  size?: 'sm' | 'md';
}

export function CurrencyToggle({ className, size = 'md' }: CurrencyToggleProps) {
  const { currency, setCurrency } = useCurrency();

  const options = [
    { id: 'INR' as const, label: 'INR', symbol: '₹' },
    { id: 'USD' as const, label: 'USD', symbol: '$' },
  ];

  return (
    <div
      className={cn(
        'relative inline-flex items-center p-1 rounded-full select-none',
        'bg-slate-200/90 dark:bg-zinc-900 border border-slate-300 dark:border-zinc-800 shadow-inner',
        size === 'sm' ? 'h-9 text-xs' : 'h-10 sm:h-11 text-xs sm:text-sm',
        className
      )}
      role="radiogroup"
      aria-label="Currency selection"
    >
      {options.map((opt) => {
        const isActive = currency === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => setCurrency(opt.id)}
            className={cn(
              'relative z-10 flex items-center justify-center gap-1.5 sm:gap-2 px-4.5 sm:px-5 py-1.5 rounded-full font-semibold transition-colors duration-200 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
              isActive
                ? 'text-slate-950 dark:text-zinc-950 font-black'
                : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100'
            )}
          >
            {isActive && (
              <motion.div
                layoutId="currency-active-pill"
                className="absolute inset-0 rounded-full bg-white shadow-md border border-slate-200 dark:border-white/80"
                transition={{ type: 'spring', stiffness: 450, damping: 32 }}
              />
            )}

            <span
              className={cn(
                'relative z-10 w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full flex items-center justify-center text-[10px] sm:text-[11px] font-black transition-all duration-200',
                isActive
                  ? 'bg-zinc-900 text-white dark:bg-zinc-950 dark:text-white'
                  : 'bg-slate-300/80 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400 dark:border dark:border-zinc-700/60'
              )}
            >
              {opt.symbol}
            </span>

            <span className="relative z-10 tracking-tight text-xs sm:text-sm font-black">
              {opt.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
