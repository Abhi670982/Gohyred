'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft, Building2, MapPin, Globe, Zap, ExternalLink, Check,
  Bookmark, BookmarkCheck, Loader2, MapPinOff, Clock, Briefcase,
  ChevronLeft, ChevronRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { openJob } from '@/lib/open-job';
import type { Startup } from '@/components/startup-radar/startup-card';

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
  experienceLevel: string;
  type: string;
  skills: string[];
  postedAt: string;
  postedAtDate: string | null;
  category: string;
  source: string | null;
  applyUrl: string | null;
  sourceId: string | null;
  sourceUrl: string | null;
  city: string | null;
  country: string | null;
  isRemote: boolean;
  salary: string | null;
  salaryMin: number;
  salaryMax: number;
  salaryCurrency: string | null;
  salaryPeriod: string | null;
  description: string | null;
}

interface PulseJob {
  id: string;
  title: string;
  company: string;
  companyLogo: string | null;
  location: string | null;
  locationType: string;
  postedAt: string;
  postedAtDate: string | null;
  source: string | null;
  applyUrl: string | null;
  sourceId: string | null;
  sourceUrl: string | null;
  category: string;
  type: string;
  skills: string[];
  startup: { name: string; slug: string; sector: string | null; area: string | null; logoUrl: string | null } | null;
}

/* ─── Helpers ───────────────────────────────────────────────────────────── */

function formatFundingStage(stage: string): string {
  return stage.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatRelativeTime(dateStr: string | null): string {
  if (!dateStr) return 'Recently';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatJobType(type: string): string {
  const map: Record<string, string> = {
    full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract',
    internship: 'Internship', freelance: 'Freelance',
    'full-time': 'Full-time', 'part-time': 'Part-time',
  };
  return map[type] || type;
}

function getSourceBadgeColor(source: string | null): string {
  if (!source) return 'bg-muted text-muted-foreground';
  const s = source.toLowerCase();
  if (s === 'linkedin') return 'bg-blue-500/10 text-blue-500 border-blue-500/20';
  if (s === 'indeed') return 'bg-blue-600/10 text-blue-400 border-blue-600/20';
  if (s === 'naukri') return 'bg-blue-400/10 text-blue-300 border-blue-400/20';
  if (s === 'foundit') return 'bg-orange-500/10 text-orange-400 border-orange-500/20';
  if (s === 'internshala') return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
  if (s === 'wellfound') return 'bg-violet-500/10 text-violet-400 border-violet-500/20';
  if (s === 'glassdoor') return 'bg-green-500/10 text-green-400 border-green-500/20';
  return 'bg-muted text-muted-foreground';
}

function getLocationTypeIcon(type: string): string {
  if (type === 'remote') return '🌐 Remote';
  if (type === 'hybrid') return '🔄 Hybrid';
  return '🏢 Onsite';
}

/* ─── Component ─────────────────────────────────────────────────────────── */

export default function StartupDetailPage() {
  const params = useParams();
  const slug = params.slug as string;
  const { isSignedIn, isLoaded, requireAuth } = useAuthGuard();

  const [startup, setStartup] = useState<Startup | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [jobPagination, setJobPagination] = useState({ page: 1, totalPages: 1, totalCount: 0 });
  const [pulseJobs, setPulseJobs] = useState<PulseJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [jobsLoading, setJobsLoading] = useState(true);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);

  /* ─── Fetch startup ──────────────────────────────────────────────────── */
  const fetchStartup = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/map/startups/${slug}`);
      const data = await res.json();
      if (data.success) {
        setStartup(data.data);
      } else {
        setError(data.error || 'Startup not found');
      }
    } catch {
      setError('Unable to load startup details.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  /* ─── Fetch jobs ─────────────────────────────────────────────────────── */
  const fetchJobs = useCallback(async (page = 1) => {
    setJobsLoading(true);
    try {
      const res = await fetch(`/api/map/startups/${slug}/jobs?page=${page}&limit=10`);
      const data = await res.json();
      if (data.success) {
        setJobs(data.data.jobs);
        setJobPagination(data.pagination);
      }
    } catch {
      // silent
    } finally {
      setJobsLoading(false);
    }
  }, [slug]);

  /* ─── Fetch job pulse ────────────────────────────────────────────────── */
  const fetchPulse = useCallback(async () => {
    setPulseLoading(true);
    try {
      const res = await fetch('/api/map/job-pulse?limit=10');
      const data = await res.json();
      if (data.success) {
        setPulseJobs(data.data);
      }
    } catch {
      // silent
    } finally {
      setPulseLoading(false);
    }
  }, []);

  /* ─── Fetch saved status ─────────────────────────────────────────────── */
  const fetchSavedStatus = useCallback(async () => {
    if (!isSignedIn || !startup) return;
    try {
      const res = await fetch('/api/saved-jobs');
      // We check if any saved job matches this startup's name
      // For simplicity, we'll track save state via the save/unsave toggle
    } catch {
      // silent
    }
  }, [isSignedIn, startup]);

  useEffect(() => { fetchStartup(); }, [fetchStartup]);
  useEffect(() => { if (!loading && startup) { fetchJobs(); fetchPulse(); } }, [loading, startup, fetchJobs, fetchPulse]);
  useEffect(() => { fetchSavedStatus(); }, [fetchSavedStatus]);

  /* ─── Save/Unsave ────────────────────────────────────────────────────── */
  const handleSaveToggle = async () => {
    if (!isSignedIn) {
      requireAuth(() => {}, 'Sign in to save startups and follow hiring activity.');
      return;
    }
    if (!startup || saveLoading) return;

    setSaveLoading(true);
    try {
      const method = isSaved ? 'DELETE' : 'POST';
      const res = await fetch(`/api/map/startups/${startup.id}/save`, { method });
      const data = await res.json();
      if (data.success) {
        setIsSaved(!isSaved);
      }
    } catch {
      // silent
    } finally {
      setSaveLoading(false);
    }
  };

  /* ─── Loading state ──────────────────────────────────────────────────── */
  if (loading) {
    return (
      <main className="min-h-screen bg-background">
        <div className="max-w-5xl mx-auto px-4 py-8">
          <div className="animate-pulse space-y-6">
            <div className="h-8 w-48 bg-muted rounded-xl" />
            <div className="h-48 bg-muted/50 rounded-2xl" />
            <div className="space-y-4">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-24 bg-muted/30 rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      </main>
    );
  }

  /* ─── Error state ────────────────────────────────────────────────────── */
  if (error || !startup) {
    return (
      <main className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center card-premium p-8 max-w-md mx-4">
          <MapPinOff className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
          <h2 className="text-lg font-bold text-foreground mb-2">
            {error || 'Startup not found'}
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            The startup you&apos;re looking for doesn&apos;t exist or has been removed.
          </p>
          <Link href="/startup-radar">
            <Button className="gradient-brand text-white rounded-xl gap-2">
              <ArrowLeft className="w-4 h-4" />
              Back to Startup Radar
            </Button>
          </Link>
        </div>
      </main>
    );
  }

  /* ─── Render ─────────────────────────────────────────────────────────── */
  return (
    <main className="min-h-screen bg-background">
      {/* Back Nav */}
      <div className="border-b border-border/60 bg-card/40 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-4 py-3">
          <Link href="/startup-radar">
            <Button variant="ghost" size="sm" className="h-8 px-2.5 rounded-xl text-xs gap-1.5 text-muted-foreground hover:text-foreground -ml-2">
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Startup Radar
            </Button>
          </Link>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* ─── Profile Header ──────────────────────────────────────────── */}
        <div className="card-premium p-6">
          <div className="flex flex-col sm:flex-row gap-5">
            {/* Logo */}
            <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden border border-border/40">
              {startup.logoUrl ? (
                <img src={startup.logoUrl} alt={startup.name} className="w-full h-full object-cover" />
              ) : (
                <Building2 className="w-10 h-10 text-primary" />
              )}
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <h1 className="text-2xl font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  {startup.name}
                </h1>
                {startup.verified && (
                  <Badge className="text-[10px] rounded-full bg-primary/10 text-primary border-primary/20 gap-1 px-2 py-0">
                    <Check className="w-3 h-3" />
                    Verified
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground mb-3">
                {startup.sector && (
                  <span className="flex items-center gap-1">
                    <Briefcase className="w-3.5 h-3.5" />
                    {startup.sector}
                  </span>
                )}
                {startup.fundingStage && startup.fundingStage !== 'unknown' && (
                  <Badge variant="secondary" className="text-xs rounded-full">
                    {formatFundingStage(startup.fundingStage)}
                  </Badge>
                )}
                <span className="flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {startup.area || startup.location || startup.city || 'Delhi NCR'}
                </span>
                {startup.employeeCountRange && (
                  <span className="text-xs">{startup.employeeCountRange} employees</span>
                )}
              </div>

              {startup.description && (
                <p className="text-sm text-muted-foreground leading-relaxed mb-4 max-w-2xl">
                  {startup.description}
                </p>
              )}

              {/* Action buttons */}
              <div className="flex flex-wrap items-center gap-3">
                {startup.hiring ? (
                  <Badge className="text-sm rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1.5 px-3 py-1">
                    <Zap className="w-3.5 h-3.5" />
                    {startup.activeJobCount} Open {startup.activeJobCount === 1 ? 'Position' : 'Positions'}
                  </Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">No open positions</span>
                )}

                <button
                  onClick={handleSaveToggle}
                  disabled={saveLoading}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all',
                    isSaved
                      ? 'bg-primary/10 text-primary border-primary/30'
                      : 'bg-muted/40 text-muted-foreground border-border/60 hover:bg-muted hover:text-foreground'
                  )}
                >
                  {saveLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : isSaved ? (
                    <BookmarkCheck className="w-3.5 h-3.5" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )}
                  {!isLoaded ? '...' : isSaved ? 'Saved' : 'Save Company'}
                </button>

                {startup.website && (
                  <a href={startup.website} target="_blank" rel="noopener noreferrer">
                    <Button variant="outline" size="sm" className="h-8 px-3 text-xs rounded-full gap-1.5">
                      <Globe className="w-3.5 h-3.5" />
                      Visit Website
                      <ExternalLink className="w-3 h-3" />
                    </Button>
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* ─── Open Positions ──────────────────────────────────────────── */}
        <div>
          <div className="flex items-center gap-2 mb-4">
            <Briefcase className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Open Positions
            </h2>
            {jobPagination.totalCount > 0 && (
              <Badge variant="secondary" className="text-xs rounded-full">
                {jobPagination.totalCount}
              </Badge>
            )}
          </div>

          {jobsLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-28 bg-muted/30 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : jobs.length === 0 ? (
            <div className="card-premium p-8 text-center">
              <Briefcase className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <h3 className="text-sm font-semibold text-foreground mb-1">No open roles right now</h3>
              <p className="text-xs text-muted-foreground">Check back later for new opportunities.</p>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {jobs.map(job => (
                  <div key={job.id} className="card-premium p-4 hover:border-border/80 transition-all group">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden" style={{ backgroundColor: `${job.companyColor}15` }}>
                          {job.companyLogo ? (
                            <img src={job.companyLogo} alt={job.company} className="w-full h-full object-cover" />
                          ) : (
                            <Building2 className="w-5 h-5" style={{ color: job.companyColor }} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-bold text-foreground group-hover:text-primary transition-colors truncate">
                            {job.title}
                          </h3>
                          <p className="text-xs text-muted-foreground truncate">
                            {job.company}
                            {job.location && ` · ${job.location}`}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            <Badge variant="secondary" className="text-[10px] rounded-full">
                              {formatJobType(job.type)}
                            </Badge>
                            {job.experience && (
                              <Badge variant="secondary" className="text-[10px] rounded-full">
                                {job.experience}
                              </Badge>
                            )}
                            <span className="text-[10px] text-muted-foreground">
                              {getLocationTypeIcon(job.locationType)}
                            </span>
                            {job.source && (
                              <Badge className={cn('text-[10px] rounded-full border', getSourceBadgeColor(job.source))}>
                                {job.source}
                              </Badge>
                            )}
                          </div>
                          {job.skills.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-2">
                              {job.skills.slice(0, 5).map(skill => (
                                <Badge key={skill} variant="outline" className="text-[9px] rounded-full px-1.5 py-0">
                                  {skill}
                                </Badge>
                              ))}
                              {job.skills.length > 5 && (
                                <span className="text-[9px] text-muted-foreground">+{job.skills.length - 5}</span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2 flex-shrink-0">
                        <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {formatRelativeTime(job.postedAtDate)}
                        </span>
                        <Button
                          size="sm"
                          className="h-7 px-3 text-[11px] rounded-full gradient-brand text-white border-0 gap-1"
                          onClick={() => openJob(job.applyUrl || job.sourceUrl, job.source || undefined)}
                        >
                          Apply
                          <ExternalLink className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {jobPagination.totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-4">
                  <Button
                    variant="outline" size="sm"
                    className="h-8 px-3 text-xs rounded-xl gap-1"
                    disabled={jobPagination.page <= 1}
                    onClick={() => fetchJobs(jobPagination.page - 1)}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Page {jobPagination.page} of {jobPagination.totalPages}
                  </span>
                  <Button
                    variant="outline" size="sm"
                    className="h-8 px-3 text-xs rounded-xl gap-1"
                    disabled={jobPagination.page >= jobPagination.totalPages}
                    onClick={() => fetchJobs(jobPagination.page + 1)}
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        {/* ─── Job Pulse ───────────────────────────────────────────────── */}
        <div className="pb-12">
          <div className="flex items-center gap-2 mb-4">
            <Zap className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Job Pulse
            </h2>
            <span className="text-xs text-muted-foreground">Recent from Delhi NCR startups</span>
          </div>

          {pulseLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-20 bg-muted/30 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : pulseJobs.length === 0 ? (
            <div className="card-premium p-6 text-center">
              <Zap className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-xs text-muted-foreground">No recent startup jobs found</p>
            </div>
          ) : (
            <div className="space-y-2">
              {pulseJobs.map(job => (
                <div key={job.id} className="card-premium p-3 hover:border-border/80 transition-all group">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
                        {job.startup?.logoUrl ? (
                          <img src={job.startup.logoUrl} alt={job.company} className="w-full h-full object-cover" />
                        ) : job.companyLogo ? (
                          <img src={job.companyLogo} alt={job.company} className="w-full h-full object-cover" />
                        ) : (
                          <Building2 className="w-4 h-4 text-primary" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                          {job.title}
                        </h4>
                        <p className="text-[10px] text-muted-foreground truncate">
                          {job.company}
                          {job.location && ` · ${job.location}`}
                          {job.startup?.sector && ` · ${job.startup.sector}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {job.source && (
                        <Badge className={cn('text-[9px] rounded-full border px-1.5 py-0', getSourceBadgeColor(job.source))}>
                          {job.source}
                        </Badge>
                      )}
                      <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                        {formatRelativeTime(job.postedAtDate)}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[10px] rounded-full gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={() => openJob(job.applyUrl || job.sourceUrl, job.source || undefined)}
                      >
                        Apply
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
