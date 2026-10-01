'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { MapPin, Clock, Building2, Wifi, ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { PortalUnifiedJob as PortalJobDTOV1 } from '@/lib/portal-fetcher/adapters/base-adapter';
import { SourceLogo } from '@/components/source-logo';
import { getSourceConfig } from '@/lib/source-config';
import { CompanyLogo } from '@/components/company-logo';
import { openJob, resolvePortalUrl } from '@/lib/open-job';
import { trackMonetizationEvent, trackGAEvent } from '@/lib/analytics';
import { useAuth } from '@clerk/nextjs';
import SaveJobButton from '@/components/job-card-actions/SaveJobButton';
import ShareJobButton from '@/components/job-card-actions/ShareJobButton';
import EmailCompanyButton from '@/components/job-card-actions/EmailCompanyButton';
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
  const { isSignedIn: clerkSignedIn, isLoaded } = useAuth();
  const isGuest = isLoaded && !clerkSignedIn;
  const [showResumeWarningModal, setShowResumeWarningModal] = useState(false);

  const portalKey = (job.source || job.sourcePortal || 'linkedin').toLowerCase();
  const srcConfig = getSourceConfig(portalKey);

  const postedStr = formatRelativeTime(job.postedAtISO || job.postedDate);

  const executeApplyFlow = async () => {
    // Use database ID if available, otherwise use sourceId, otherwise generate temp ID
    const jobIdentifier = job.id || job.sourceId || `temp-${Date.now()}`;

    // For fresh external jobs without database ID, redirect directly
    if (!job.id && job.applyUrl) {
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

    // Anonymous users skip the subscription entitlement gate and apply directly
    // (entitlements only apply to signed-in account holders).
    if (isGuest) {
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
      openJob(job.applyUrl || job.sourceUrl, portalKey);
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
                }
                body {
                  font-family: system-ui, -apple-system, sans-serif;
                  display: flex;
                  flex-direction: column;
                  align-items: center;
                  justify-content: center;
                  min-height: 100vh;
                  min-height: 100dvh;
                  background: #09090b;
                  color: #f4f4f5;
                  text-align: center;
                  box-sizing: border-box;
                  padding: 24px;
                }
                .content-wrapper {
                  display: flex;
                  flex-direction: column;
                  align-items: center;
                  justify-content: center;
                  max-width: 480px;
                  width: 100%;
                }
                .loader {
                  border: 3px solid #27272a;
                  border-top: 3px solid #6366f1;
                  border-radius: 50%;
                  width: 42px;
                  height: 42px;
                  animation: spin 0.8s linear infinite;
                  margin-bottom: 24px;
                }
                @keyframes spin {
                  0% { transform: rotate(0deg); }
                  100% { transform: rotate(360deg); }
                }
                h2 {
                  font-size: 1.35rem;
                  font-weight: 600;
                  margin: 0 0 12px;
                  line-height: 1.4;
                }
                p {
                  font-size: 0.9rem;
                  color: #a1a1aa;
                  margin: 0;
                  line-height: 1.5;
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

      const res = await fetch('/api/jobs/apply-gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      // Signed-out visitor bounced by apply-gate's auth guard — apply directly.
      if (res.status === 401 || data?.code === 'AUTHENTICATION_REQUIRED') {
        openJob(data?.applyUrl || job.applyUrl || job.sourceUrl, portalKey);
        return;
      }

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

    executeApplyFlow();
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "50px" }}
      transition={{ duration: 0.2, delay: Math.min(index, 8) * 0.025, ease: 'easeOut' }}
      className="card-premium group relative rounded-xl overflow-hidden cursor-pointer
                 hover:border-primary/25 hover:shadow-md focus-within:border-primary/25
                 transition-[border-color,box-shadow] duration-200"
      onClick={handleApply}
      tabIndex={0}
      role="link"
      aria-label={`Apply to ${job.title} at ${job.company || 'Unknown Company'}`}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('button, a, input')) {
          e.preventDefault();
          handleApply();
        }
      }}
    >
      <div className="p-4 sm:p-3.5 grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 items-start">
        {/* Row 1: logo · title/company/meta · actions — identical grid to JobCard */}
          <CompanyLogo
            company={job.company}
            companyLogo={job.companyLogo}
            containerClassName="bg-white w-10 h-10 rounded-lg shadow-sm sm:row-span-2 sm:self-center"
            fallback={
              <div className={cn(
                'w-full h-full flex items-center justify-center font-semibold text-sm',
                srcConfig.tintBg ?? 'bg-muted',
                srcConfig.tintText ?? 'text-muted-foreground'
              )}>
                {job.company?.charAt(0)?.toUpperCase() || <Building2 className="w-4 h-4" />}
              </div>
            }
          />

          <div className="min-w-0">
            <div className="flex items-start gap-1.5 min-w-0">
              <h3 className="text-sm sm:text-[15px] font-semibold leading-snug text-foreground line-clamp-2 sm:line-clamp-1 group-hover:text-primary transition-colors" title={job.title}>
                {job.title}
              </h3>
              {/* Match Score Badge */}
              {(job as any).matchScore != null && (job as any).matchScore > 0 && (
                <span className={cn(
                  'inline-flex items-center text-[9px] h-4 px-1.5 font-bold rounded-full flex-shrink-0',
                  (job as any).matchScore >= 80 ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                  : (job as any).matchScore >= 60 ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                  : 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/20'
                )}>
                  {(job as any).matchScore}% Match
                </span>
              )}
            </div>

            {/* Mobile scan line: company · location · time — unchanged.
                Desktop moves company to its own row (with Apply) and
                location·time into the compact metadata row below. */}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground leading-5 sm:hidden">
              <span className="inline-flex items-center gap-1 min-w-0">
                <Building2 className="w-3 h-3 flex-shrink-0" />
                <span className="truncate max-w-[160px]">{job.company || 'Unknown Company'}</span>
              </span>
              {job.location && (
                <>
                  <span aria-hidden="true" className="text-border">·</span>
                  <span className="inline-flex items-center gap-1 min-w-0">
                    <MapPin className="w-3 h-3 flex-shrink-0" />
                    <span className="truncate max-w-[160px]">{job.location}</span>
                  </span>
                </>
              )}
              {postedStr && (
                <>
                  <span aria-hidden="true" className="text-border">·</span>
                  <span className="inline-flex items-center gap-1 flex-shrink-0">
                    <Clock className="w-3 h-3" />
                    {postedStr}
                  </span>
                </>
              )}
            </div>

            {/* Desktop: company directly beneath the title (reference) */}
            <div className="hidden sm:flex items-center gap-1 mt-0.5 text-xs text-muted-foreground leading-5">
              <Building2 className="w-3 h-3 flex-shrink-0" />
              <span className="truncate max-w-[240px]">{job.company || 'Unknown Company'}</span>
            </div>
          </div>

          {/* Right action stack — bookmark/share above Apply, bottom-right
              aligned with the metadata rows (reference) */}
          <div className="flex flex-col items-end gap-2 -mr-1 sm:row-span-2 sm:self-stretch sm:justify-end">
            <div className="flex items-center gap-0.5">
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
            <EmailCompanyButton
              company={job.company || ''}
              jobTitle={job.title}
              hasOutreachEmail={job.hasOutreachEmail}
            />
            </div>
            <Button
              onClick={(e) => handleApply(e)}
              size="sm"
              className="hidden sm:inline-flex h-7 px-3 text-xs font-semibold rounded-lg gradient-brand text-white border-0 hover:opacity-90 transition-opacity shrink-0 shadow-sm"
            >
              Apply
              <ArrowRight className="w-3 h-3 ml-0.5" />
            </Button>
          </div>

        {/* Metadata cell — badges, then location · posted time on desktop.
            Mobile keeps badges ··· Apply (unchanged). */}
        <div className="col-span-full sm:col-span-1 sm:col-start-2 sm:row-start-2 mt-3 sm:mt-2 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
            {job.employmentType && (
              <Badge variant="secondary" className="rounded-md text-[11px] h-5 px-1.5 font-medium capitalize truncate max-w-[120px]">{job.employmentType}</Badge>
            )}
            {job.experienceLevel && (
              <Badge variant="secondary" className="rounded-md text-[11px] h-5 px-1.5 font-medium capitalize truncate max-w-[120px]">{job.experienceLevel}</Badge>
            )}
            {job.isRemote && (
              <Badge variant="secondary" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 rounded-md text-[11px] h-5 px-1.5 gap-1 font-medium">
                <Wifi className="w-3 h-3" />
                Remote
              </Badge>
            )}
            {job.salaryText && job.salaryText !== 'Not disclosed' && (
              <span className="text-[11px] font-semibold text-foreground">{job.salaryText}</span>
            )}
            <span className="inline-flex items-center h-5">
              <SourceLogo source={portalKey} size={18} />
            </span>

            {/* Mobile Apply — right-aligned on the badges row (unchanged) */}
            <Button
              onClick={(e) => handleApply(e)}
              size="sm"
              className="sm:hidden ml-auto h-7 px-3 text-xs font-semibold rounded-lg gradient-brand text-white border-0 hover:opacity-90 transition-opacity shrink-0 shadow-sm"
            >
              Apply
            </Button>
          </div>

          {/* Desktop: location · posted time on their own compact line */}
          {(job.location || postedStr) && (
            <div className="hidden sm:flex items-center gap-x-2 mt-1 text-xs text-muted-foreground leading-5">
              {job.location && (
                <span className="inline-flex items-center gap-1 min-w-0">
                  <MapPin className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate max-w-[200px]">{job.location}</span>
                </span>
              )}
              {postedStr && (
                <span className="inline-flex items-center gap-1 flex-shrink-0">
                  <Clock className="w-3 h-3" />
                  {postedStr}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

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
    </motion.article>
  );
}
