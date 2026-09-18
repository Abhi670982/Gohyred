'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Megaphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface FindJobsPromotionPlaceholderProps {
  onOpenRequestForm: () => void;
  index?: number;
  className?: string;
}

export default function FindJobsPromotionPlaceholder({
  onOpenRequestForm,
  index = 0,
  className,
}: FindJobsPromotionPlaceholderProps) {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    onOpenRequestForm();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenRequestForm();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '50px' }}
      transition={{ duration: 0.25, delay: Math.min(index, 10) * 0.03, ease: 'easeOut' }}
      whileHover={{ y: -2 }}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="button"
      aria-label="Promote your brand on Find Jobs. Free slot for promotion — Get your brand here"
      className={cn(
        'card-premium group relative overflow-hidden rounded-2xl cursor-pointer select-none',
        'border border-dashed border-primary/30 dark:border-primary/25',
        'bg-gradient-to-br from-primary/[0.04] via-card/95 dark:via-[#0c0f18]/95 to-primary/[0.06] backdrop-blur-md shadow-sm',
        'hover:border-primary/60 dark:hover:border-primary/50 transition-all duration-200 flex flex-col justify-between',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
        className
      )}
      style={{ transition: 'box-shadow 0.25s ease, border-color 0.25s ease, transform 0.25s ease' }}
    >
      {/* Subtle interactive glow on hover */}
      <div
        className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at top left, rgba(99, 102, 241, 0.1), transparent 70%)',
        }}
      />

      <div className="p-5 relative z-10 flex flex-col h-full justify-between gap-4">
        <div>
          {/* Header Row: Icon + Badge */}
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-primary/15 dark:bg-primary/20 border border-primary/30 flex items-center justify-center shrink-0 shadow-inner group-hover:scale-105 transition-transform duration-200">
                <Megaphone className="w-5 h-5 text-primary dark:text-[#38bdf8]" />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-sm sm:text-base text-foreground leading-tight group-hover:text-primary dark:group-hover:text-[#38bdf8] transition-colors truncate">
                  Free slot for promotion
                </h3>
                <p className="text-xs sm:text-sm font-medium text-muted-foreground dark:text-[#D7DCE5] leading-tight truncate mt-0.5">
                  Get your brand here
                </p>
              </div>
            </div>

            {/* Available Badge with smooth pulsing dot indicator */}
            <div className="shrink-0 flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary dark:text-[#38bdf8] border border-primary/20">
                <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary dark:bg-[#38bdf8] opacity-60 duration-1000" />
                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-primary dark:bg-[#38bdf8]" />
                </span>
                Available Slot
              </span>
            </div>
          </div>

          {/* Promotional Value Proposition */}
          <p className="text-xs sm:text-sm text-muted-foreground/90 dark:text-[#D7DCE5]/80 leading-relaxed line-clamp-2">
            Reach thousands of engineers, designers, and top professionals actively browsing career opportunities.
          </p>
        </div>

        {/* Footer: Learn More / Apply CTA */}
        <div className="pt-3 border-t border-border/50 dark:border-white/10 flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground/80 dark:text-[#D7DCE5]/60 font-medium truncate block">
            Sponsored placement
          </span>

          <Button
            size="sm"
            onClick={handleClick}
            className="h-8 px-3.5 sm:px-4 text-xs font-semibold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground dark:text-white flex items-center gap-1.5 shadow-sm shrink-0 z-10 transition-transform active:scale-95 group-hover:translate-x-0.5"
          >
            <span className="text-primary-foreground dark:text-white font-semibold">Promote now</span>
            <ArrowRight className="w-3.5 h-3.5 text-primary-foreground dark:text-white" />
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
