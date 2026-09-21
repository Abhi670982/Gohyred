'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { trackAdClick } from '@/lib/ad-tracker';

export interface FindJobsPromotion {
  id: string;
  companyName: string;
  companyWebsite?: string | null;
  logoUrl?: string | null;
  adTitle: string;
  adDescription: string;
  ctaText?: string | null;
  destinationUrl: string;
  bannerUrl?: string | null;
  placement?: string | null;
  slot?: string | null;
}

interface FindJobsPromotionCardProps {
  promotion: FindJobsPromotion;
  slot?: 'JOBS_1' | 'JOBS_2' | string;
  index?: number;
  isPreview?: boolean;
  className?: string;
}

function extractDomain(urlOrDomain?: string | null): string {
  if (!urlOrDomain) return '';
  try {
    const raw = urlOrDomain.trim();
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      const url = new URL(raw);
      return url.hostname.replace(/^www\./, '');
    }
    return raw.replace(/^www\./, '').split('/')[0];
  } catch {
    return urlOrDomain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
}

function getMonogram(name: string): string {
  if (!name) return 'SP';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export default function FindJobsPromotionCard({
  promotion,
  slot,
  index = 0,
  isPreview = false,
  className,
}: FindJobsPromotionCardProps) {
  const domain = extractDomain(promotion.companyWebsite || promotion.destinationUrl);
  const ctaLabel = promotion.ctaText?.trim() || 'Learn more';

  const handleClick = (e: React.MouseEvent) => {
    if (isPreview) {
      e.preventDefault();
      return;
    }
    // Explicit slot prop takes strict priority; fallback normalizes slot name
    const slotName =
      slot ||
      (promotion.slot === 'FIND_JOBS_2' || promotion.slot === 'JOBS_2'
        ? 'JOBS_2'
        : 'JOBS_1');

    trackAdClick({
      adId: promotion.id,
      placement: 'JOBS',
      slot: slotName,
    });
    if (promotion.destinationUrl) {
      window.open(promotion.destinationUrl, '_blank', 'noopener,noreferrer');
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
      role="region"
      aria-label={`Sponsored promotion by ${promotion.companyName}`}
      className={cn(
        'card-premium group relative overflow-hidden rounded-2xl cursor-pointer select-none',
        'border border-primary/20 dark:border-primary/25 bg-card/95 dark:bg-[#0c0f18]/95 backdrop-blur-md shadow-sm',
        'hover:border-primary/40 dark:hover:border-primary/45 transition-all duration-200 flex flex-col justify-between',
        className
      )}
      style={{ transition: 'box-shadow 0.25s ease, border-color 0.25s ease, transform 0.25s ease' }}
    >
      {/* Subtle brand glow on hover */}
      <div
        className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at top left, rgba(99, 102, 241, 0.08), transparent 70%)',
        }}
      />

      <div className="p-5 relative z-10 flex flex-col h-full justify-between gap-4">
        <div>
          {/* Header Row: Logo + Brand Name / Headline + AD Badge */}
          <div className="flex items-start justify-between gap-3 mb-3">
            <div className="flex items-center gap-3 min-w-0">
              {/* Brand Logo Container */}
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-muted/60 dark:bg-white/5 border border-border/50 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden shadow-inner">
                {promotion.logoUrl ? (
                  // Direct load from Cloudinary CDN
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={promotion.logoUrl}
                    alt={`${promotion.companyName} logo`}
                    className="w-full h-full object-contain p-1 rounded-xl"
                    loading="lazy"
                  />
                ) : (
                  <span className="text-xs sm:text-sm font-bold text-foreground">
                    {getMonogram(promotion.companyName)}
                  </span>
                )}
              </div>

              {/* Brand Name & Headline */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3
                    className="font-bold text-sm sm:text-base text-foreground leading-tight group-hover:text-primary transition-colors truncate max-w-full"
                    title={promotion.companyName}
                  >
                    {promotion.companyName}
                  </h3>
                </div>
                {promotion.adTitle && (
                  <p
                    className="text-xs sm:text-sm text-muted-foreground line-clamp-1 mt-0.5"
                    title={promotion.adTitle}
                  >
                    {promotion.adTitle}
                  </p>
                )}
              </div>
            </div>

            {/* AD Badge */}
            <div className="shrink-0 flex items-center gap-1.5">
              {isPreview && (
                <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Preview — Not Live
                </span>
              )}
              <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase bg-primary/10 text-primary dark:bg-white/10 dark:text-gray-300 border border-primary/20 dark:border-white/15">
                AD
              </span>
            </div>
          </div>

          {/* Promotional Description */}
          <p className="text-xs sm:text-sm text-muted-foreground/90 dark:text-gray-300 leading-relaxed line-clamp-3">
            {promotion.adDescription}
          </p>
        </div>

        {/* Footer: Domain/Website + CTA Button */}
        <div className="pt-3 border-t border-border/50 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {domain && (
              <span className="text-xs text-muted-foreground/80 font-mono truncate block max-w-[140px] sm:max-w-[200px]">
                {domain}
              </span>
            )}
          </div>

          <Button
            size="sm"
            onClick={handleClick}
            className="h-8 px-3.5 sm:px-4 text-xs font-semibold rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground dark:text-white flex items-center gap-1.5 shadow-sm shrink-0 z-10 transition-transform active:scale-95"
          >
            <span className="dark:text-white">{ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-90 text-primary-foreground dark:text-white" />
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
