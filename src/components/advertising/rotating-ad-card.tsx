'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { ExternalLink, Building2, ArrowRight, Star, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import AdRequestForm from './ad-request-form';

interface Ad {
  id: string;
  companyName: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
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
  onClose?: () => void;
}

const DEFAULT_ROTATION_INTERVAL = 7000;
const DEFAULT_FADE_DURATION = 400;

export default function RotatingAdCard({
  ads,
  placement,
  rotationInterval = DEFAULT_ROTATION_INTERVAL,
  fadeDuration = DEFAULT_FADE_DURATION,
  className,
  onClose,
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

  const renderAdContent = (ad: Ad) => {
    if (placement === 'startup-radar') {
      return (
        <div className="relative group/ad w-full max-w-[280px] sm:max-w-[300px] max-sm:max-w-[360px] mx-auto rounded-xl max-sm:rounded-[22px] border border-border/70 bg-card/95 dark:bg-zinc-950/95 backdrop-blur-md shadow-lg hover:shadow-xl transition-all duration-200 p-2.5 sm:p-3 max-sm:p-3">
          {onClose && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="absolute top-2 right-2 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors z-20"
              title="Dismiss sponsored card"
              aria-label="Dismiss sponsored card"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <a
            href={ad.destinationUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="block"
          >
            <div className="flex items-center gap-1.5 mb-1.5 pr-6">
              <Badge className="text-[7px] font-bold uppercase tracking-wider rounded px-1 py-0 bg-primary/10 text-primary border-primary/20">
                Sponsored
              </Badge>
            </div>
            {ad.bannerUrl && (
              <div className="w-full h-20 max-sm:h-16 rounded-lg overflow-hidden mb-2 max-sm:mb-1.5 border border-border/40">
                <img src={ad.bannerUrl} alt={ad.adTitle} className="w-full h-full object-cover" />
              </div>
            )}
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
            <p className="text-[10px] text-muted-foreground mt-2 line-clamp-2 leading-relaxed max-sm:text-[11px] max-sm:mt-1.5">
              {ad.adDescription}
            </p>
            <div className="mt-2 flex items-center justify-end max-sm:mt-1.5">
              <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5 max-sm:text-[11px]">
                {ad.ctaText || 'Learn More'} <ExternalLink className="w-2.5 h-2.5" />
              </span>
            </div>
          </a>
        </div>
      );
    }

    return (
      <div className="relative group/ad rounded-xl border border-border/60 bg-card hover:border-primary/30 transition-all duration-200 p-4 group">
        <a
          href={ad.destinationUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="block"
        >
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
        </a>
      </div>
    );
  };

  const renderFallbackCard = () => {
    if (placement === 'startup-radar') {
      return (
        <div className="relative group/ad w-full max-w-[280px] sm:max-w-[300px] max-sm:max-w-[360px] mx-auto rounded-xl max-sm:rounded-[22px] border border-primary/25 bg-card/95 dark:bg-zinc-950/95 bg-gradient-to-br from-primary/[0.06] via-primary/[0.10] to-primary/[0.06] shadow-lg backdrop-blur-md p-2.5 sm:p-3 max-sm:p-3 transition-all duration-200 hover:shadow-xl hover:border-primary/40">
          {onClose && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              className="absolute top-2 right-2 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors z-20"
              title="Dismiss card"
              aria-label="Dismiss card"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="w-full text-left block cursor-pointer"
          >
            <div className="flex items-center gap-1.5 mb-1 pr-6 max-sm:mb-1.5">
              <p className="text-[10px] font-bold text-foreground uppercase tracking-wider max-sm:text-[13px] max-sm:leading-tight">
                Promote Your Startup
              </p>
            </div>
            <p className="text-[9px] text-muted-foreground leading-relaxed mb-1.5 pr-4 max-sm:text-[11px] max-sm:leading-snug max-sm:line-clamp-2">
              Put your company in front of professionals exploring Gohyred.
            </p>
            <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5 max-sm:text-[11px] max-sm:mt-0.5">
              Get Featured <ArrowRight className="w-2.5 h-2.5" />
            </span>
          </button>
        </div>
      );
    }

    return (
      <div className="relative group/ad rounded-xl border border-dashed border-primary/25 bg-gradient-to-r from-primary/[0.03] via-primary/[0.06] to-primary/[0.03] p-4 sm:p-5 hover:border-primary/40 transition-all duration-200">
        <button
          type="button"
          onClick={() => setFormOpen(true)}
          className="w-full text-left block cursor-pointer"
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
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                Promote Your Company <ArrowRight className="w-3 h-3" />
              </span>
            </div>
          </div>
        </button>
      </div>
    );
  };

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
