'use client';

import { ExternalLink, Building2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

interface SponsoredCompanyCardProps {
  companyName: string;
  logoUrl?: string | null;
  adTitle: string;
  adDescription: string;
  ctaText?: string;
  destinationUrl: string;
  industry?: string | null;
  location?: string | null;
  variant?: 'map' | 'jobs';
}

export default function SponsoredCompanyCard({
  companyName,
  logoUrl,
  adTitle,
  adDescription,
  ctaText = 'Learn More',
  destinationUrl,
  industry,
  location,
  variant = 'jobs',
}: SponsoredCompanyCardProps) {
  if (variant === 'map') {
    return (
      <a
        href={destinationUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          'block rounded-xl border border-border/60 bg-card/95 dark:bg-zinc-950/95 backdrop-blur-md',
          'shadow-lg hover:shadow-xl transition-all duration-200',
          'p-3 w-[280px]'
        )}
      >
        <div className="flex items-center gap-1.5 mb-1.5">
          <Badge className="text-[7px] font-bold uppercase tracking-wider rounded px-1 py-0 bg-primary/10 text-primary border-primary/20">
            Sponsored
          </Badge>
        </div>
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-muted/50 flex items-center justify-center flex-shrink-0 overflow-hidden">
            {logoUrl ? (
              <img src={logoUrl} alt={companyName} className="w-full h-full object-cover" />
            ) : (
              <Building2 className="w-4 h-4 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-foreground truncate">{companyName}</p>
            <p className="text-[9px] text-muted-foreground truncate">
              {industry && `${industry} `}
              {industry && location && '· '}
              {location || 'Delhi NCR'}
            </p>
          </div>
        </div>
        <p className="text-[10px] text-muted-foreground mt-2 line-clamp-2 leading-relaxed">
          {adDescription}
        </p>
        <div className="mt-2 flex items-center justify-end">
          <span className="text-[9px] font-semibold text-primary flex items-center gap-0.5">
            {ctaText} <ExternalLink className="w-2.5 h-2.5" />
          </span>
        </div>
      </a>
    );
  }

  // Jobs variant
  return (
    <a
      href={destinationUrl}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        'block rounded-xl border border-border/60 bg-card hover:border-primary/30',
        'transition-all duration-200 p-4 group'
      )}
    >
      <div className="flex items-center gap-1.5 mb-2">
        <Badge className="text-[8px] font-bold uppercase tracking-wider rounded px-1.5 py-0 bg-primary/10 text-primary border-primary/20">
          Sponsored
        </Badge>
      </div>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center flex-shrink-0 overflow-hidden">
          {logoUrl ? (
            <img src={logoUrl} alt={companyName} className="w-full h-full object-cover" />
          ) : (
            <Building2 className="w-5 h-5 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
            {adTitle}
          </h3>
          <p className="text-xs text-muted-foreground truncate">{companyName}</p>
          <p className="text-[11px] text-muted-foreground mt-1 line-clamp-2 leading-relaxed">
            {adDescription}
          </p>
          <div className="flex items-center gap-2 mt-2">
            {industry && (
              <Badge variant="secondary" className="text-[9px] rounded-full px-1.5 py-0">{industry}</Badge>
            )}
            {location && (
              <Badge variant="secondary" className="text-[9px] rounded-full px-1.5 py-0">{location}</Badge>
            )}
          </div>
        </div>
        <div className="flex-shrink-0">
          <span className="text-[10px] font-semibold text-primary flex items-center gap-0.5 whitespace-nowrap">
            {ctaText} <ExternalLink className="w-2.5 h-2.5" />
          </span>
        </div>
      </div>
    </a>
  );
}
