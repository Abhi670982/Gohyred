'use client';

import { useState } from 'react';
import { Sparkles, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import AdRequestForm from './ad-request-form';

interface PromoteCTAProps {
  variant: 'startup-radar' | 'jobs';
  className?: string;
}

export default function PromoteCTA({ variant, className }: PromoteCTAProps) {
  const [formOpen, setFormOpen] = useState(false);

  const isStartup = variant === 'startup-radar';

  return (
    <>
      <button
        onClick={() => setFormOpen(true)}
        className={cn(
          'text-left rounded-xl border transition-all duration-200',
          'bg-gradient-to-br from-primary/5 to-primary/10 border-primary/20',
          'hover:border-primary/40 hover:shadow-md',
          'p-3.5 group cursor-pointer',
          className
        )}
      >
        <div className="flex items-center gap-2 mb-1.5">
          <div className="w-6 h-6 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
          </div>
          <p className="text-[11px] font-bold text-foreground uppercase tracking-wider">
            {isStartup ? 'Promote Your Startup' : 'Promote Your Company'}
          </p>
        </div>
        <p className="text-[10px] text-muted-foreground leading-relaxed mb-2">
          {isStartup
            ? 'Put your company in front of professionals exploring Gohyred.'
            : 'Reach job seekers actively looking for opportunities on Gohyred.'}
        </p>
        <span className="text-[10px] font-semibold text-primary flex items-center gap-1 group-hover:gap-1.5 transition-all">
          Get Featured <ArrowRight className="w-3 h-3" />
        </span>
      </button>

      <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}
