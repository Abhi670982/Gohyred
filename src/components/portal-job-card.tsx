'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { MapPin, Clock, Building2, Wifi, Zap } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PortalUnifiedJob as PortalJobDTOV1 } from '@/lib/portal-fetcher/adapters/base-adapter';
import { openJob, resolvePortalUrl } from '@/lib/open-job';
import { trackMonetizationEvent, trackGAEvent } from '@/lib/analytics';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { AuthRequiredModal } from '@/components/auth-required-modal';
import SaveJobButton from '@/components/job-card-actions/SaveJobButton';
import ShareJobButton from '@/components/job-card-actions/ShareJobButton';
import { ApplyResumeWarningModal } from '@/components/apply-resume-warning-modal';

interface PortalJobCardProps {
  job: PortalJobDTOV1;
  index?: number;
  userId?: string;
  initialIsSaved?: boolean;
  hasUploadedResume?: boolean;
  onLimitReached?: (code?: string, message?: string) => void;
  onSavedToggle?: (jobId: string, nowSaved: boolean) => void;
}

const portalSourceConfig: Record<string, { label: string; bg: string; text: string; border: string; dot: string }> = {
  linkedin:       { label: 'LinkedIn',    bg: 'bg-blue-500/10',   text: 'text-blue-600 dark:text-blue-400',   border: 'border-blue-500/20',   dot: 'bg-blue-500' },
  indeed:         { label: 'Indeed',      bg: 'bg-violet-500/10', text: 'text-violet-600 dark:text-violet-400', border: 'border-violet-500/20', dot: 'bg-violet-500' },
  internshala:    { label: 'Internshala', bg: 'bg-orange-500/10', text: 'text-orange-600 dark:text-orange-400', border: 'border-orange-500/20', dot: 'bg-orange-500' },
  wellfound:      { label: 'Wellfound',   bg: 'bg-teal-500/10',   text: 'text-teal-600 dark:text-teal-400',   border: 'border-teal-500/20',   dot: 'bg-teal-500' },
  naukri:         { label: 'Naukri',      bg: 'bg-emerald-500/10', text: 'text-emerald-600 dark:text-emerald-400', border: 'border-emerald-500/20', dot: 'bg-emerald-500' },
  foundit:        { label: 'Foundit',     bg: 'bg-rose-500/10',   text: 'text-rose-600 dark:text-rose-400',   border: 'border-rose-500/20',   dot: 'bg-rose-500' },
  careers:        { label: 'Careers',     bg: 'bg-gray-500/10',   text: 'text-gray-600 dark:text-gray-400',   border: 'border-gray-500/20',   dot: 'bg-gray-500' },
  company_career: { label: 'Careers',     bg: 'bg-gray-500/10',   text: 'text-gray-600 dark:text-gray-400',   border: 'border-gray-500/20',   dot: 'bg-gray-500' },
  aggregator:     { label: 'Aggregator',  bg: 'bg-slate-500/10',  text: 'text-slate-600 dark:text-slate-400', border: 'border-slate-500/20', dot: 'bg-slate-500' },
};

function formatRelativeTime(dateISO: string | null | undefined): string | null {
  if (!dateISO) return null;
  const d = new Date(dateISO);
  if (isNaN(d.getTime())) return null;
  
  const diffMs = Date.now() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHrs < 24) return `${diffHrs}h ago`;
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths}mo ago`;
}

export default function PortalJobCard({ 
  job, 
  index = 0, 
  userId,
  initialIsSaved = false,
  hasUploadedResume,
  onLimitReached,
  onSavedToggle 
}: PortalJobCardProps) {
  const { isSignedIn, isLoaded } = useAuthGuard();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showResumeWarningModal, setShowResumeWarningModal] = useState(false);
  const isUserAuthenticated = isLoaded ? isSignedIn : !!userId;

  const portalKey = (job.source || job.sourcePortal || 'linkedin').toLowerCase();
  const srcConfig = portalSourceConfig[portalKey] ?? {
    label: job.sourcePortal || job.source || 'LinkedIn',
    bg: 'bg-muted',
    text: 'text-muted-foreground',
    border: 'border-border',
    dot: 'bg-muted-foreground',
  };

  const postedStr = formatRelativeTime(job.postedAtISO);
  const displaySkills = job.matchedSkills?.slice(0, 4) ?? [];

  const executeApplyFlow = async () => {
    // Use database ID if available, otherwise use sourceId, otherwise generate temp ID
    const jobIdentifier = job.id || job.sourceId || `temp-${Date.now()}`;
    
    console.log("[Portal Apply Debug] Job object:", { 
      id: job.id, 
      sourceId: job.sourceId, 
      jobIdentifier,
      source: portalKey,
      title: job.title 
    });

    // For fresh external jobs without database ID, redirect directly
    if (!job.id && job.applyUrl) {
      console.log("[Portal Apply Debug] Fresh external job - direct redirect");
      try {
        trackMonetizationEvent('Portal Click Attempt', { portal: portalKey, allowed: true, direct: true });
      } catch (analyticsError) {
        console.warn('[Analytics Error]:', analyticsError);
      }
      trackGAEvent('apply_job', {
        job_id: jobIdentifier,
        job_title: job.title,
        company: job.company || 'Unknown Company',
        location: job.location || 'Unknown Location',
        application_source: portalKey
      });
      openJob(job.applyUrl, portalKey);
      return;
    }

    // Standard portal apply gate flow
    let newTab: Window | null = null;
    if (typeof window !== 'undefined') {
      newTab = window.open('about:blank', '_blank');
      if (newTab) {
        newTab.document.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <title>Redirecting to Job...</title>
              <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
              <style>
                html, body {
                  height: 100%;
                  margin: 0;
                  padding: 0;
                  background-color: #0b0f19;
                }
                body {
                  color: #f3f4f6;
                  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
                  display: flex;
                  flex-direction: column;
                  justify-content: center;
                  align-items: center;
                  min-height: 100vh;
                  box-sizing: border-box;
                  text-align: center;
                  padding: 24px;
                }
                .content-wrapper {
                  display: flex;
                  flex-direction: column;
                  justify-content: center;
                  align-items: center;
                  max-width: 480px;
                  width: 100%;
                }
                .loader {
                  width: 48px;
                  height: 48px;
                  border: 4px solid rgba(255, 255, 255, 0.1);
                  border-left-color: #6366f1;
                  border-radius: 50%;
                  animation: spin 0.8s linear infinite;
                  margin-bottom: 24px;
                }
                @keyframes spin {
                  to { transform: rotate(360deg); }
                }
                h2 {
                  margin: 0 0 12px;
                  font-size: 1.35rem;
                  font-weight: 600;
                  line-height: 1.4;
                  letter-spacing: -0.01em;
                }
                p {
                  margin: 0;
                  font-size: 0.9rem;
                  color: #9ca3af;
                  line-height: 1.5;
                }
                @media (max-width: 640px) {
                  h2 {
                    font-size: 1.2rem;
                  }
                  p {
                    font-size: 0.85rem;
                  }
                  .loader {
                    width: 42px;
                    height: 42px;
                    border-width: 3.5px;
                    margin-bottom: 20px;
                  }
                }
              </style>
            </head>
            <body>
              <div class="content-wrapper">
                <div class="loader"></div>
                <h2>Redirecting to Sourced Portal</h2>
                <p>Please wait while we verify your application link...</p>
              </div>
            </body>
          </html>
        `);
        newTab.document.close();
      }
    }

    try {
      const payload = { 
        jobId: jobIdentifier, 
        source: portalKey, 
        sourceCategory: 'JOB_PORTAL' 
      };
      console.log("[Portal Apply Debug] Request payload:", payload);

      const res = await fetch('/api/jobs/apply-gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      console.log("[Portal Apply Debug] Response:", { status: res.status, data });

      if (!res.ok || !data.allowed) {
        if (newTab) newTab.close();
        try {
          trackMonetizationEvent('Portal Click Attempt', { portal: portalKey, allowed: false });
        } catch (analyticsError) {
          console.warn('[Analytics Error]:', analyticsError);
        }
        if ((data.code === 'FREE_JOB_LIMIT_REACHED' || data.code === 'PRO_JOB_LIMIT_REACHED') && onLimitReached) {
          onLimitReached(data.code, data.message);
        }
        return;
      }

      try {
        trackMonetizationEvent('Portal Click Attempt', { portal: portalKey, allowed: true });
      } catch (analyticsError) {
        console.warn('[Analytics Error]:', analyticsError);
      }
      
      trackGAEvent('apply_job', {
        job_id: jobIdentifier,
        job_title: job.title,
        company: job.company || 'Unknown Company',
        location: job.location || 'Unknown Location',
        application_source: portalKey
      });
      
      const finalUrl = data.applyUrl || job.applyUrl || '';
      const resolvedUrl = resolvePortalUrl(finalUrl, portalKey);
      if (newTab) {
        newTab.location.href = resolvedUrl;
      } else {
        openJob(finalUrl, portalKey);
      }
    } catch (error) {
      console.warn('[Apply Gate Error]:', error);
      try {
        trackMonetizationEvent('Portal Click Attempt', { portal: portalKey, allowed: false, error: true });
      } catch (analyticsError) {
        console.warn('[Analytics Error]:', analyticsError);
      }
      trackGAEvent('apply_job', {
        job_id: jobIdentifier,
        job_title: job.title,
        company: job.company || 'Unknown Company',
        location: job.location || 'Unknown Location',
        application_source: portalKey
      });
      const resolvedApplyUrl = resolvePortalUrl(job.applyUrl || '', portalKey);
      if (newTab) {
        newTab.location.href = resolvedApplyUrl;
      } else {
        openJob(job.applyUrl, portalKey);
      }
    }
  };

  const handleApply = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    if (!isUserAuthenticated) {
      setShowAuthModal(true);
      return;
    }

    executeApplyFlow();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "50px" }}
      transition={{ duration: 0.25, delay: Math.min(index, 10) * 0.03, ease: 'easeOut' }}
      whileHover={{ y: -2 }}
      className="card-premium cursor-pointer group relative overflow-hidden"
      onClick={handleApply}
      style={{ transition: 'box-shadow 0.25s ease, border-color 0.25s ease, transform 0.25s ease' }}
    >
      {/* Hover glow */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none"
        style={{ background: `radial-gradient(ellipse at top left, #6366f108, transparent 70%)` }} />

      <div className="p-5 relative z-10">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            {/* Company Logo */}
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center text-white font-bold text-base shadow-md flex-shrink-0 overflow-hidden transition-transform group-hover:scale-105 duration-300 bg-white"
            >
              {job.companyLogo && (job.companyLogo.startsWith('http') || job.companyLogo.includes('/')) ? (
                <img
                  src={`/api/proxy-image?url=${encodeURIComponent(job.companyLogo)}&company=${encodeURIComponent(job.company || 'Company')}&color=${encodeURIComponent('#6366f1')}`}
                  alt={job.company}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div className={cn(
                  'w-full h-full flex items-center justify-center font-bold text-base',
                  srcConfig.bg, srcConfig.text
                )}>
                  {job.company?.charAt(0)?.toUpperCase() || <Building2 className="w-5 h-5" />}
                </div>
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="font-semibold text-sm leading-tight group-hover:text-primary transition-colors line-clamp-1" title={job.title}>
                  {job.title}
                </h3>

                {/* Portal Badge */}
                <span className={cn(
                  'inline-flex items-center gap-1 text-[9px] h-4 font-bold uppercase tracking-wide px-1.5 rounded-full border flex-shrink-0',
                  srcConfig.bg, srcConfig.text, srcConfig.border
                )}>
                  <span className={cn('w-1.5 h-1.5 rounded-full', srcConfig.dot)} />
                  {srcConfig.label}
                </span>
                {/* Match Score Badge */}
                {(job as any).matchScore != null && (job as any).matchScore > 0 && (
                  <span className={cn(
                    'inline-flex items-center text-[9px] h-4 font-bold px-1.5 rounded-full flex-shrink-0',
                    (job as any).matchScore >= 80 ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                    : (job as any).matchScore >= 60 ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                    : 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/20'
                  )}>
                    {(job as any).matchScore}% Match
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <Building2 className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground truncate">{job.company || 'Unknown Company'}</span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1">
            {job.id && (
              <SaveJobButton
                jobId={job.id}
                userId={userId}
                initialIsSaved={initialIsSaved}
                onSavedToggle={onSavedToggle}
                onLimitReached={onLimitReached}
                jobTitle={job.title}
                company={job.company || 'Unknown Company'}
              />
            )}
            <ShareJobButton
              jobId={job.id || job.sourceId || `temp-${Date.now()}`}
              jobTitle={job.title}
              company={job.company || 'Unknown Company'}
              location={job.location || undefined}
            />
          </div>
        </div>

        {/* Tags */}
        <div className="flex flex-wrap gap-1.5 mb-3.5">
          {job.isRemote && (
            <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 rounded-full text-xs border">
              <Wifi className="w-3 h-3 mr-1" />
              Remote
            </Badge>
          )}
          {job.employmentType && (
            <Badge variant="secondary" className="rounded-full text-xs capitalize">{job.employmentType}</Badge>
          )}
          {job.experienceLevel && (
            <Badge variant="secondary" className="rounded-full text-xs capitalize">{job.experienceLevel}</Badge>
          )}
        </div>

        {/* Location & Salary */}
        <div className="flex items-center justify-between text-xs text-muted-foreground mb-3.5">
          <div className="flex items-center gap-1">
            <MapPin className="w-3 h-3" />
            <span className="truncate max-w-[140px]">{job.location || 'Location not specified'}</span>
          </div>
          {job.salaryText && job.salaryText !== 'Not disclosed' && (
            <span className="font-semibold text-foreground text-xs">{job.salaryText}</span>
          )}
        </div>

        {/* Skills */}
        {displaySkills.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-4">
            {displaySkills.map((skill: string) => (
              <span
                key={skill}
                className="text-[10px] px-2 py-0.5 rounded-full bg-accent text-accent-foreground border border-border/60 font-medium capitalize"
              >
                {skill}
              </span>
            ))}
            {(job.matchedSkills?.length ?? 0) > 4 && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
                +{(job.matchedSkills?.length ?? 0) - 4} more
              </span>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border/50">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="w-3 h-3" />
            <span>{job.isDateless || !postedStr ? "Date unknown" : postedStr}</span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={(e) => handleApply(e)}
              size="sm"
              className="h-7 px-3 text-xs rounded-full gradient-brand text-white border-0 hover:opacity-90 transition-opacity z-10 shadow-sm"
            >
              <Zap className="w-3 h-3 mr-1" />
              Apply
            </Button>
          </div>
        </div>
      </div>

      <AuthRequiredModal
        open={showAuthModal}
        onOpenChange={setShowAuthModal}
        redirectUrl={job.applyUrl || undefined}
      />

      <ApplyResumeWarningModal
        open={showResumeWarningModal}
        onClose={() => setShowResumeWarningModal(false)}
        onConfirmApply={() => {
          executeApplyFlow();
        }}
        onUploadResume={() => {
          if (typeof window !== 'undefined') {
            window.location.href = '/resume';
          }
        }}
      />
    </motion.div>
  );
}
