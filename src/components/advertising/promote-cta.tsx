'use client';

import { useState } from 'react';
import { Sparkles, ArrowRight, Building2, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
            'text-left rounded-xl border transition-all duration-200',
            'bg-card/95 dark:bg-zinc-950/95 backdrop-blur-md',
            'border-border/60 shadow-lg hover:shadow-xl hover:border-primary/30',
            'p-3 group cursor-pointer pointer-events-auto',
            className
          )}
        >
          <div className="flex items-center gap-2 mb-1">
            <div className="w-5 h-5 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
              <Sparkles className="w-3 h-3 text-primary" />
            </div>
            <p className="text-[10px] font-bold text-foreground uppercase tracking-wider">
              Promote Your Startup
            </p>
          </div>
          <p className="text-[9px] text-muted-foreground leading-relaxed mb-1.5">
            Put your company in front of professionals exploring Gohyred.
          </p>
          <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5 group-hover:gap-1 transition-all">
            Get Featured <ArrowRight className="w-2.5 h-2.5" />
          </span>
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
              Promote your company on Gohyred and reach thousands of professionals actively exploring opportunities in Delhi NCR.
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
