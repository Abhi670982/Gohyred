'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { ExternalLink, Building2, Sparkles, ArrowRight, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import AdRequestForm from './ad-request-form';

interface Ad {
  id: string;
  companyName: string;
  logoUrl?: string | null;
  adTitle: string;
  adDescription: string;
  ctaText?: string | null;
  destinationUrl: string;
  industry?: string | null;
  location?: string | null;
}

interface RotatingAdCardProps {
  ads: Ad[];
  placement: 'jobs' | 'startup-radar';
  rotationInterval?: number;
  fadeDuration?: number;
  className?: string;
}

const DEFAULT_ROTATION_INTERVAL = 7000;
const DEFAULT_FADE_DURATION = 400;

export default function RotatingAdCard({
  ads,
  placement,
  rotationInterval = DEFAULT_ROTATION_INTERVAL,
  fadeDuration = DEFAULT_FADE_DURATION,
  className,
}: RotatingAdCardProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFading, setIsFading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const prefersReduced = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    prefersReduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const hasApprovedAds = ads.length > 0;
  const totalItems = hasApprovedAds ? ads.length + 1 : 0; // +1 for fallback card

  const advanceIndex = useCallback(() => {
    if (totalItems === 0) return;
    const dur = prefersReduced.current ? 50 : fadeDuration;
    setIsFading(true);
    setTimeout(() => {
      setCurrentIndex((prev) => (prev + 1) % totalItems);
      setIsFading(false);
    }, dur);
  }, [totalItems, fadeDuration]);

  useEffect(() => {
    if (totalItems <= 1) return;
    timerRef.current = setInterval(advanceIndex, rotationInterval);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [advanceIndex, rotationInterval, totalItems]);

  // Reset index when ads list changes
  useEffect(() => {
    setCurrentIndex(0);
    setIsFading(false);
  }, [ads.length]);

  const renderAdContent = (ad: Ad) => (
    <a
      href={ad.destinationUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="block"
    >
      {placement === 'startup-radar' ? (
        <div className="rounded-xl border border-border/60 bg-card/95 dark:bg-zinc-950/95 backdrop-blur-md shadow-lg hover:shadow-xl transition-all duration-200 p-3 w-[280px]">
          <div className="flex items-center gap-1.5 mb-1.5">
            <Badge className="text-[7px] font-bold uppercase tracking-wider rounded px-1 py-0 bg-primary/10 text-primary border-primary/20">
              Sponsored
            </Badge>
          </div>
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-muted/50 flex items-center justify-center flex-shrink-0 overflow-hidden">
              {ad.logoUrl ? (
                <img src={ad.logoUrl} alt={ad.companyName} className="w-full h-full object-cover" />
              ) : (
                <Building2 className="w-4 h-4 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-foreground truncate">{ad.companyName}</p>
              <p className="text-[9px] text-muted-foreground truncate">
                {ad.industry && `${ad.industry} `}
                {ad.industry && ad.location && '· '}
                {ad.location || 'Delhi NCR'}
              </p>
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground mt-2 line-clamp-2 leading-relaxed">
            {ad.adDescription}
          </p>
          <div className="mt-2 flex items-center justify-end">
            <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5">
              {ad.ctaText || 'Learn More'} <ExternalLink className="w-2.5 h-2.5" />
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border/60 bg-card hover:border-primary/30 transition-all duration-200 p-4 group">
          <div className="flex items-center gap-1.5 mb-2">
            <Badge className="text-[8px] font-bold uppercase tracking-wider rounded px-1.5 py-0 bg-primary/10 text-primary border-primary/20">
              Sponsored
            </Badge>
          </div>
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center flex-shrink-0 overflow-hidden">
              {ad.logoUrl ? (
                <img src={ad.logoUrl} alt={ad.companyName} className="w-full h-full object-cover" />
              ) : (
                <Building2 className="w-5 h-5 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                {ad.adTitle}
              </h3>
              <p className="text-xs text-muted-foreground truncate">{ad.companyName}</p>
              <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2 leading-relaxed">
                {ad.adDescription}
              </p>
              <div className="flex items-center gap-2 mt-2">
                {ad.industry && (
                  <Badge variant="secondary" className="text-[9px] rounded-full px-1.5 py-0">{ad.industry}</Badge>
                )}
                {ad.location && (
                  <Badge variant="secondary" className="text-[9px] rounded-full px-1.5 py-0">{ad.location}</Badge>
                )}
              </div>
            </div>
            <div className="flex-shrink-0">
              <span className="text-[10px] font-semibold text-primary flex items-center gap-0.5 whitespace-nowrap">
                {ad.ctaText || 'Learn More'} <ExternalLink className="w-2.5 h-2.5" />
              </span>
            </div>
          </div>
        </div>
      )}
    </a>
  );

  const renderFallbackCard = () => (
    <button
      onClick={() => setFormOpen(true)}
      className={cn(
        'w-full text-left transition-all duration-200',
        placement === 'startup-radar'
          ? 'rounded-xl border border-primary/25 bg-gradient-to-br from-primary/[0.06] via-primary/[0.10] to-primary/[0.06] p-3 shadow-lg'
          : 'rounded-xl border border-dashed border-primary/25 bg-gradient-to-r from-primary/[0.03] via-primary/[0.06] to-primary/[0.03] p-4 sm:p-5 hover:border-primary/40'
      )}
    >
      {placement === 'startup-radar' ? (
        <>
          <div className="flex items-center gap-1.5 mb-1.5">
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
          <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5">
            Get Featured <ArrowRight className="w-2.5 h-2.5" />
          </span>
        </>
      ) : (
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
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary">
              Promote Your Company <ArrowRight className="w-3 h-3" />
            </span>
          </div>
        </div>
      )}
    </button>
  );

  if (totalItems === 0) {
    return (
      <>
        {renderFallbackCard()}
        <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
      </>
    );
  }

  const currentItem = currentIndex < ads.length ? ads[currentIndex] : null;

  return (
    <>
      <div
        className={cn('relative', className)}
        role="region"
        aria-label="Sponsored content"
        aria-live="polite"
      >
        <div
          className={cn('transition-opacity', isFading ? 'opacity-0' : 'opacity-100')}
          style={{ transitionDuration: `${fadeDuration}ms` }}
        >
          {currentItem ? renderAdContent(currentItem) : renderFallbackCard()}
        </div>
      </div>
      <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}
