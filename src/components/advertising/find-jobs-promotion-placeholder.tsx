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
    <motion.aside
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '50px' }}
      transition={{ duration: 0.2, delay: Math.min(index, 8) * 0.025, ease: 'easeOut' }}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      tabIndex={0}
      role="button"
      aria-label="Promote your brand on Find Jobs. Free slot for promotion — Get your brand here"
      className={cn(
        // Distinct premium purple/lilac free-slot treatment — matches the
        // Sponsored card family, never confusable with organic job cards.
        'group relative rounded-xl overflow-hidden cursor-pointer select-none',
        'border border-dashed border-purple-500/35 dark:border-purple-400/30',
        'bg-gradient-to-br from-purple-500/[0.06] via-purple-50/50 dark:via-purple-500/[0.04] to-purple-500/[0.08]',
        'hover:border-purple-500/60 dark:hover:border-purple-400/55 hover:shadow-md',
        'transition-[border-color,box-shadow] duration-200',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 focus-visible:ring-offset-2',
        className
      )}
    >
      {/* Decorative lilac orb — subtle identity, no layout impact */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full bg-purple-400/15 blur-2xl"
      />

      <div className="p-3.5 sm:p-4 relative">
        {/* Row 1: icon · title/subtitle · Available badge */}
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-purple-500/15 dark:bg-purple-400/15 border border-purple-500/30 flex items-center justify-center shrink-0">
            <Megaphone className="w-4.5 h-4.5 text-purple-600 dark:text-purple-300" />
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold text-foreground leading-snug truncate group-hover:text-purple-700 dark:group-hover:text-purple-300 transition-colors">
              Free slot for promotion
            </h3>
            <p className="text-xs font-medium text-muted-foreground dark:text-[#D7DCE5] truncate mt-0.5">
              Get your brand here
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2 h-5 rounded-full text-[10px] font-semibold bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 shrink-0">
            <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-purple-500 dark:bg-purple-300 opacity-60 duration-1000" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-purple-500 dark:bg-purple-300" />
            </span>
            Available Slot
          </span>
        </div>

        {/* Row 2: value proposition · CTA — matches compact job-card rhythm */}
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground/90 dark:text-[#D7DCE5]/80 leading-snug line-clamp-2 min-w-0">
            Reach thousands of engineers, designers, and top professionals actively browsing career opportunities.
          </p>

          <Button
            size="sm"
            onClick={handleClick}
            className="h-7 px-3 text-xs font-semibold rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground dark:text-white flex items-center gap-1.5 shrink-0 shadow-sm transition-transform active:scale-95"
          >
            <span className="text-primary-foreground dark:text-white font-semibold">Promote now</span>
            <ArrowRight className="w-3 h-3 text-primary-foreground dark:text-white" />
          </Button>
        </div>
      </div>
    </motion.aside>
  );
}
