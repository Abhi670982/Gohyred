'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { MapPin, Zap, Globe, X, Check, ExternalLink, Briefcase, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Startup } from './startup-card';
import { formatFundingStage } from './startup-utils';
import StartupLogo from './startup-logo';

interface PopupJob {
  id: string;
  title: string;
  company?: string;
  location: string | null;
  locationType?: string;
  source: string | null;
  postedAt?: string | null;
  postedAtDate?: string | null;
  applyUrl?: string | null;
  sourceUrl?: string | null;
}

interface StartupPopupProps {
  startup: Startup;
  onClose: () => void;
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return '';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffHours / 24);
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return '';
}

export default function StartupPopup({ startup, onClose }: StartupPopupProps) {
  const [jobs, setJobs] = useState<PopupJob[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setJobs([]);
    setJobsLoading(true);

    fetch(`/api/map/startups/${startup.slug}/jobs?page=1&limit=5`)
      .then(r => r.json())
      .then(data => {
        if (!cancelled && data.success) {
          setJobs(data.data.jobs || []);
        }
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setJobsLoading(false); });

    return () => { cancelled = true; };
  }, [startup.slug]);

  return (
    <div className="absolute bottom-4 left-2 right-2 sm:left-auto sm:right-4 sm:bottom-4 sm:w-[380px] z-30">
      <div className="card-premium p-4 shadow-2xl border-border/80">
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
            <StartupLogo
              logoUrl={startup.logoUrl}
              domain={startup.domain}
              website={startup.website}
              name={startup.name}
              size="lg"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-foreground truncate">{startup.name}</h3>
                {startup.verified && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {startup.area || startup.location || startup.city || 'Delhi NCR'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/50 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Badges */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {startup.sector && <Badge variant="secondary" className="text-[9px] rounded-full">{startup.sector}</Badge>}
          {startup.fundingStage && startup.fundingStage !== 'unknown' && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{formatFundingStage(startup.fundingStage)}</Badge>
          )}
          {(startup.currentlyHiring || startup.hiring) && (
            <Badge className="text-[9px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1 font-semibold">
              <Zap className="w-2.5 h-2.5 fill-current" />
              Currently Hiring · {startup.hiringRoleCount ?? startup.activeJobCount} Delhi NCR {((startup.hiringRoleCount ?? startup.activeJobCount) === 1) ? 'Role' : 'Roles'}
            </Badge>
          )}
        </div>

        {/* Recent Jobs */}
        {(jobsLoading || jobs.length > 0 || (startup.hiringRoles && startup.hiringRoles.length > 0)) && (
          <div className="mb-3">
            <div className="flex items-center gap-1.5 mb-2">
              <Briefcase className="w-3 h-3 text-emerald-500" />
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Delhi NCR Hiring Roles</span>
            </div>
            {jobsLoading && jobs.length === 0 ? (
              <div className="flex items-center gap-2 py-2">
                <Loader2 className="w-3 h-3 text-primary animate-spin" />
                <span className="text-[10px] text-muted-foreground">Loading hiring roles...</span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {(jobs.length > 0 ? jobs : (startup.hiringRoles || [])).map(job => (
                  <div key={job.id} className="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-muted/30 transition-colors group">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-medium text-foreground truncate group-hover:text-primary transition-colors">
                        {job.title}
                      </p>
                      <p className="text-[9px] text-muted-foreground">
                        {job.location && `${job.location} · `}
                        {job.postedAtDate ? formatRelativeTime(job.postedAtDate) : (job.postedAt || 'Recently')}
                      </p>
                    </div>
                    {job.source && (
                      <Badge className="text-[8px] px-1 py-0 rounded-full bg-muted/50 text-muted-foreground flex-shrink-0">
                        {job.source}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border/40">
          <Link href={`/startup-radar/${startup.slug}`} onClick={(e) => e.stopPropagation()}>
            <Button size="sm" className="h-7 px-3 text-[11px] rounded-full gradient-brand text-white border-0 gap-1">
              View Startup
              <ExternalLink className="w-3 h-3" />
            </Button>
          </Link>
          {startup.website && (
            <a href={startup.website} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
              <Button variant="outline" size="sm" className="h-7 px-3 text-[11px] rounded-full gap-1">
                <Globe className="w-3 h-3" />
                Website
              </Button>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
