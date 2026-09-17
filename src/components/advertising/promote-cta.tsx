'use client';

import { useState } from 'react';
import { ArrowRight, Building2, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import AdRequestForm from './ad-request-form';

interface PromoteCTAProps {
  variant: 'startup-radar' | 'jobs';
  className?: string;
}

export default function PromoteCTA({ variant, className }: PromoteCTAProps) {
  const [formOpen, setFormOpen] = useState(false);
  const isStartup = variant === 'startup-radar';

  // Startup Radar: compact floating card over map
  if (isStartup) {
    return (
      <>
        <button
          onClick={() => setFormOpen(true)}
          className={cn(
            'text-left rounded-2xl border transition-all duration-200',
            'bg-card/95 dark:bg-[#0B0F17]/95 backdrop-blur-md',
            'border-primary/25 shadow-xl hover:shadow-2xl hover:border-primary/40',
            'p-2.5 sm:p-3 group cursor-pointer pointer-events-auto w-full',
            className
          )}
        >
          <div className="flex items-center gap-1.5 mb-1.5">
            <Badge className="text-[7.5px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 bg-primary/15 text-primary dark:text-[#38bdf8] border-primary/25">
              Sponsored
            </Badge>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-primary/15 border border-primary/25 flex items-center justify-center shrink-0">
              <Building2 className="w-3.5 h-3.5 text-primary dark:text-[#38bdf8]" />
            </div>
            <div className="min-w-0 flex-1 pr-2">
              <p className="text-[12.5px] sm:text-[13px] font-bold text-foreground dark:text-[#F5F7FA] tracking-tight leading-tight truncate">
                Promote Your Startup
              </p>
              <p className="text-[10px] text-muted-foreground dark:text-[#D7DCE5] leading-tight truncate mt-0.5">
                Delhi NCR & Beyond
              </p>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground dark:text-[#D7DCE5] leading-snug line-clamp-2 mt-1.5 pr-2">
            Put your company in front of professionals and engineers exploring Gohyred.
          </p>
          <div className="mt-1.5 flex items-center justify-end">
            <span className="text-[11px] font-semibold text-primary dark:text-[#38bdf8] inline-flex items-center gap-1 group-hover:gap-1.5 transition-all">
              Get Featured <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </button>
        <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
      </>
    );
  }

  // Jobs: full-width inline card in the job feed
  return (
    <>
      <div
        className={cn(
          'rounded-xl border border-dashed border-primary/25',
          'bg-gradient-to-r from-primary/[0.03] via-primary/[0.06] to-primary/[0.03]',
          'p-4 sm:p-5 transition-all duration-200',
          'hover:border-primary/40 hover:from-primary/[0.05] hover:via-primary/[0.08] hover:to-primary/[0.05]',
          className
        )}
      >
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Building2 className="w-5 h-5 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-0.5">
              <Star className="w-3 h-3 text-primary fill-primary/20" />
              <p className="text-[10px] font-bold text-primary uppercase tracking-wider">
                Sponsored
              </p>
            </div>
            <h3 className="text-sm font-semibold text-foreground mb-0.5">
              Want your company in front of job seekers?
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed mb-3 max-w-lg">
              Promote your company on Gohyred and reach thousands of professionals actively exploring opportunities.
            </p>
            <Button
              onClick={() => setFormOpen(true)}
              size="sm"
              className="h-7 px-3.5 text-[11px] rounded-lg gap-1.5 bg-primary text-primary-foreground hover:opacity-90"
            >
              Promote Your Company
              <ArrowRight className="w-3 h-3" />
            </Button>
          </div>
        </div>
      </div>
      <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}
