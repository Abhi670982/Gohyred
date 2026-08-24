'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  X, MapPin, Globe, Zap, ExternalLink, Check, Briefcase,
  Loader2, Clock, Building2, ChevronLeft, ChevronRight, ArrowUpRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { Startup } from './startup-card';
import { formatFundingStage } from './startup-utils';
import StartupLogo from './startup-logo';

/* ─── Types ─────────────────────────────────────────────────────────────── */

interface Job {
  id: string;
  title: string;
  company: string;
  companyLogo: string | null;
  companyColor: string;
  location: string | null;
  locationType: string;
  experience: string | null;
  type: string;
  source: string | null;
  postedAtDate: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  skills: string[];
}

interface DetailPanelProps {
  startup: Startup;
  onClose: () => void;
}

/* ─── Helpers ───────────────────────────────────────────────────────────── */

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return 'Recently';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffHours / 24);
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return '';
}

function getSourceColor(source: string | null): string {
  if (!source) return 'bg-muted text-muted-foreground';
  const s = source.toLowerCase();
  if (s === 'linkedin') return 'bg-blue-500/10 text-blue-500';
  if (s === 'naukri') return 'bg-blue-400/10 text-blue-300';
  if (s === 'indeed') return 'bg-blue-600/10 text-blue-400';
  if (s === 'wellfound') return 'bg-violet-500/10 text-violet-400';
  return 'bg-muted text-muted-foreground';
}

/* ─── Component ─────────────────────────────────────────────────────────── */

export default function StartupDetailPanel({ startup, onClose }: DetailPanelProps) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [jobPage, setJobPage] = useState(1);
  const [jobTotalPages, setJobTotalPages] = useState(1);
  const [jobTotalCount, setJobTotalCount] = useState(0);

  const fetchJobs = useCallback(async (page = 1) => {
    setJobsLoading(true);
    try {
      const res = await fetch(`/api/map/startups/${startup.slug}/jobs?page=${page}&limit=10`);
      const data = await res.json();
      if (data.success) {
        setJobs(data.data.jobs || []);
        setJobPagination(data.pagination);
      }
    } catch {
      // silent
    } finally {
      setJobsLoading(false);
    }
  }, [startup.slug]);

  const setJobPagination = (p: { page: number; totalPages: number; totalCount: number }) => {
    setJobPage(p.page);
    setJobTotalPages(p.totalPages);
    setJobTotalCount(p.totalCount);
  };

  useEffect(() => {
    fetchJobs(1);
  }, [fetchJobs]);

  const openJob = (applyUrl: string | null, sourceUrl: string | null) => {
    const url = applyUrl || sourceUrl;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="absolute inset-y-0 right-0 z-40 w-full sm:w-[420px] flex flex-col bg-background border-l border-border/60 shadow-2xl animate-slide-in-right">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 bg-card/40 backdrop-blur-md flex-shrink-0">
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
              <h2 className="text-sm font-bold text-foreground truncate">{startup.name}</h2>
              {startup.verified && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              {startup.area || startup.location || startup.city || 'Delhi NCR'}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded-xl hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        {/* Company info */}
        <div className="p-4 border-b border-border/30">
          {/* Badges */}
          <div className="flex flex-wrap gap-1.5 mb-3">
            {startup.sector && (
              <Badge variant="secondary" className="text-[10px] rounded-full">{startup.sector}</Badge>
            )}
            {startup.fundingStage && startup.fundingStage !== 'unknown' && (
              <Badge variant="secondary" className="text-[10px] rounded-full">{formatFundingStage(startup.fundingStage)}</Badge>
            )}
            {startup.employeeCountRange && (
              <Badge variant="secondary" className="text-[10px] rounded-full">{startup.employeeCountRange}</Badge>
            )}
            {startup.hiring ? (
              <Badge className="text-[10px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1">
                <Zap className="w-2.5 h-2.5" />
                {startup.activeJobCount} Open Jobs
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-[10px] rounded-full text-muted-foreground">
                Not hiring
              </Badge>
            )}
          </div>

          {/* Description */}
          {startup.description && (
            <p className="text-xs text-muted-foreground leading-relaxed mb-3">
              {startup.description}
            </p>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/startup-radar/${startup.slug}`}>
              <Button size="sm" variant="outline" className="h-7 px-3 text-[11px] rounded-full gap-1.5">
                Full Profile
                <ArrowUpRight className="w-3 h-3" />
              </Button>
            </Link>
            {startup.website && (
              <a href={startup.website} target="_blank" rel="noopener noreferrer">
                <Button size="sm" variant="outline" className="h-7 px-3 text-[11px] rounded-full gap-1.5">
                  <Globe className="w-3 h-3" />
                  Website
                </Button>
              </a>
            )}
          </div>
        </div>

        {/* Open Positions */}
        <div className="p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-primary" />
              <h3 className="text-xs font-bold">Open Positions</h3>
              {jobTotalCount > 0 && (
                <Badge variant="secondary" className="text-[9px] rounded-full">{jobTotalCount}</Badge>
              )}
            </div>
          </div>

          {jobsLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-16 bg-muted/30 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <div className="text-center py-6">
              <Building2 className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-xs text-muted-foreground">No open positions right now</p>
              <p className="text-[10px] text-muted-foreground mt-1">Check back later for new opportunities.</p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {jobs.map(job => (
                  <div
                    key={job.id}
                    className="p-3 rounded-xl border border-border/40 bg-card/50 hover:bg-card hover:border-border/70 transition-all cursor-pointer group"
                    onClick={() => openJob(job.applyUrl, job.sourceUrl)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                          {job.title}
                        </p>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {job.location || 'Delhi NCR'}
                          {job.locationType === 'remote' && ' · Remote'}
                          {job.locationType === 'hybrid' && ' · Hybrid'}
                        </p>
                        <div className="flex items-center gap-1.5 mt-1.5">
                          {job.type && (
                            <Badge variant="secondary" className="text-[8px] rounded-full px-1.5 py-0">
                              {job.type.replace('_', '-')}
                            </Badge>
                          )}
                          {job.source && (
                            <Badge className={cn('text-[8px] rounded-full px-1.5 py-0 border-0', getSourceColor(job.source))}>
                              {job.source}
                            </Badge>
                          )}
                          {job.postedAtDate && (
                            <span className="text-[9px] text-muted-foreground flex items-center gap-0.5">
                              <Clock className="w-2.5 h-2.5" />
                              {formatRelativeTime(job.postedAtDate)}
                            </span>
                          )}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="h-6 px-2 text-[9px] rounded-full gradient-brand text-white border-0 gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0"
                        onClick={(e) => { e.stopPropagation(); openJob(job.applyUrl, job.sourceUrl); }}
                      >
                        Apply
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Job pagination */}
              {jobTotalPages > 1 && (
                <div className="flex items-center justify-center gap-2 mt-4">
                  <Button
                    variant="outline" size="sm"
                    className="h-6 px-2 text-[10px] rounded-lg"
                    disabled={jobPage <= 1}
                    onClick={() => fetchJobs(jobPage - 1)}
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </Button>
                  <span className="text-[10px] text-muted-foreground">
                    {jobPage} / {jobTotalPages}
                  </span>
                  <Button
                    variant="outline" size="sm"
                    className="h-6 px-2 text-[10px] rounded-lg"
                    disabled={jobPage >= jobTotalPages}
                    onClick={() => fetchJobs(jobPage + 1)}
                  >
                    <ChevronRight className="w-3 h-3" />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
