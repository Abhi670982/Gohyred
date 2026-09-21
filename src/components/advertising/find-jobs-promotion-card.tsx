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
    <motion.aside
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '50px' }}
      transition={{ duration: 0.2, delay: Math.min(index, 8) * 0.025, ease: 'easeOut' }}
      onClick={handleClick}
      role="region"
      aria-label={`Sponsored promotion by ${promotion.companyName}`}
      className={cn(
        'group relative rounded-xl overflow-hidden cursor-pointer select-none',
        // Distinct premium purple/lilac sponsored treatment — must never be
        // confused with an organic job card (which uses card-premium neutrals).
        'border border-purple-500/25 dark:border-purple-400/25 bg-purple-50/60 dark:bg-purple-500/[0.07]',
        'hover:border-purple-500/50 dark:hover:border-purple-400/45 hover:shadow-md',
        'transition-[border-color,box-shadow] duration-200',
        className
      )}
    >
      {/* Decorative lilac orb — subtle brand identity, no layout impact */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full bg-purple-400/15 blur-2xl"
      />

      <div className="p-3.5 sm:p-4 relative">
        {/* Row 1: logo · brand/headline · Sponsored badge */}
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-white/80 dark:bg-white/10 border border-purple-500/20 dark:border-purple-400/20 flex items-center justify-center shrink-0 overflow-hidden">
            {promotion.logoUrl ? (
              // Direct load from Cloudinary CDN
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={promotion.logoUrl}
                alt={`${promotion.companyName} logo`}
                className="w-full h-full object-contain p-1"
                loading="lazy"
              />
            ) : (
              <span className="text-xs font-bold text-purple-700 dark:text-purple-300">
                {getMonogram(promotion.companyName)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold text-foreground leading-snug truncate group-hover:text-purple-700 dark:group-hover:text-purple-300 transition-colors" title={promotion.companyName}>
              {promotion.companyName}
            </h3>
            {promotion.adTitle && (
              <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5" title={promotion.adTitle}>
                {promotion.adTitle}
              </p>
            )}
          </div>

          <span className="inline-flex items-center justify-center px-2 h-5 rounded-full text-[9px] font-bold tracking-wider uppercase bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/30 shrink-0">
            Sponsored
          </span>
        </div>

        {/* Row 2: description · CTA — same compact rhythm as job cards */}
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground/90 dark:text-gray-300 leading-snug line-clamp-2 min-w-0">
            {promotion.adDescription}
          </p>

          <Button
            size="sm"
            onClick={handleClick}
            className="h-7 px-3 text-xs font-semibold rounded-lg gradient-brand text-white border-0 flex items-center gap-1.5 shrink-0 shadow-sm transition-transform active:scale-95"
          >
            <span className="dark:text-white">{ctaLabel}</span>
            <ExternalLink className="w-3 h-3 opacity-90 text-primary-foreground dark:text-white" />
          </Button>
        </div>

        {domain && (
          <span className="sr-only">{domain}</span>
        )}
      </div>
    </motion.aside>
  );
}
