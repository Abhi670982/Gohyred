'use client';

import Link from 'next/link';
import { MapPin, Zap, ExternalLink, Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { formatFundingStage } from './startup-utils';
import StartupLogo from './startup-logo';
import EmailCompanyButton from '@/components/job-card-actions/EmailCompanyButton';

export interface Startup {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  website?: string | null;
  domain?: string | null;
  description?: string | null;
  sector?: string | null;
  fundingStage: string;
  location?: string | null;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  employeeCountRange?: string | null;
  verified: boolean;
  dataSource: string;
  activeJobCount: number;
  hiring: boolean;
  currentlyHiring?: boolean;
  hiringRoleCount?: number;
  hiringRoles?: Array<{
    id: string;
    title: string;
    company: string;
    location: string | null;
    city?: string | null;
    postedAt?: string | null;
    postedAtDate?: string | null;
    createdAt?: string;
    source: string | null;
    jobUrl: string | null;
    department?: string | null;
    type?: string | null;
  }>;
  createdAt: string;
  /**
   * Server-computed availability of an outreach-eligible company address for
   * this startup. Included in PUBLIC_STARTUP_SELECT; the address itself is
   * fetched on demand from /api/outreach/contact.
   */
  hasOutreachEmail?: boolean;
}

interface StartupCardProps {
  startup: Startup;
  isSelected?: boolean;
  onClick?: () => void;
  variant?: 'sidebar' | 'grid';
}

import { useEffect, useRef } from 'react';

export default function StartupCard({ startup, isSelected, onClick, variant = 'sidebar' }: StartupCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isSelected && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [isSelected]);

  if (variant === 'grid') {
    return (
      <Link
        ref={cardRef as any}
        href={`/startup-radar/${startup.slug}`}
        className={cn(
          'card-premium card-hover p-4 text-left w-full transition-all block',
          isSelected && 'ring-2 ring-primary/40 border-primary/30'
        )}
      >
        <div className="flex items-start gap-3 mb-3">
          <StartupLogo
            logoUrl={startup.logoUrl}
            domain={startup.domain}
            website={startup.website}
            name={startup.name}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-bold text-foreground truncate">{startup.name}</h3>
              {startup.verified && (
                <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
              )}
            </div>
            <p className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              {startup.area || startup.city || 'Delhi NCR'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-3">
          {startup.sector && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{startup.sector}</Badge>
          )}
          {startup.fundingStage && startup.fundingStage !== 'unknown' && (
            <Badge variant="secondary" className="text-[9px] rounded-full">
              {formatFundingStage(startup.fundingStage)}
            </Badge>
          )}
          {startup.employeeCountRange && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{startup.employeeCountRange}</Badge>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border/40">
          {(startup.currentlyHiring || startup.hiring) ? (
            <Badge className="text-[9px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1 font-semibold">
              <Zap className="w-2.5 h-2.5 fill-current" />
              Currently Hiring ({startup.hiringRoleCount ?? startup.activeJobCount})
            </Badge>
          ) : (
            <span className="text-[10px] text-muted-foreground">No open roles</span>
          )}
          {startup.website && (
            <ExternalLink className="w-3 h-3 text-muted-foreground" />
          )}
          {startup.hasOutreachEmail && (
            <EmailCompanyButton
              company={startup.name}
              hasOutreachEmail
              className="p-1 h-auto w-auto"
            />
          )}
        </div>
      </Link>
    );
  }

  // Sidebar variant — selects on map and opens detail panel
  return (
    <button
      ref={cardRef as any}
      onClick={onClick}
      className={cn(
        'w-full p-3 rounded-xl border transition-all text-left group',
        isSelected
          ? 'bg-primary/10 border-primary/30 shadow-sm'
          : 'border-border/40 bg-card/50 hover:bg-card hover:border-border/70'
      )}
    >
      <div className="flex items-start gap-2.5">
        <StartupLogo
          logoUrl={startup.logoUrl}
          domain={startup.domain}
          website={startup.website}
          name={startup.name}
          size="md"
          className={isSelected ? 'bg-primary/20' : ''}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <p className={cn(
              'text-xs font-semibold truncate transition-colors',
              isSelected ? 'text-primary' : 'text-foreground group-hover:text-primary'
            )}>
              {startup.name}
            </p>
            {startup.verified && (
              <Check className="w-3 h-3 text-primary flex-shrink-0" />
            )}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">
            {startup.area || startup.city || 'Delhi NCR'}
            {startup.sector && ` · ${startup.sector}`}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 mt-2 ml-[46px]">
        {(startup.currentlyHiring || startup.hiring) ? (
          <Badge className="text-[9px] px-1.5 py-0 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-0.5 font-semibold">
            <Zap className="w-2.5 h-2.5 fill-current" />
            Hiring ({startup.hiringRoleCount ?? startup.activeJobCount})
          </Badge>
        ) : (
          <span className="text-[9px] text-muted-foreground">No open roles</span>
        )}
        {startup.fundingStage && startup.fundingStage !== 'unknown' && (
          <span className="text-[9px] text-muted-foreground truncate">
            {formatFundingStage(startup.fundingStage)}
          </span>
        )}
        {startup.hasOutreachEmail && (
          <span className="ml-auto">
            <EmailCompanyButton
              company={startup.name}
              hasOutreachEmail
              className="p-1 h-auto w-auto"
            />
          </span>
        )}
      </div>
    </button>
  );
}
