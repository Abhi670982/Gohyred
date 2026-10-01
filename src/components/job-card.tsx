'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  MapPin, Clock, Building2, Wifi, Home, Users, ArrowRight
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DbJob, logActivity } from '@/lib/api-helper';
import { trackVisitedJob } from '@/lib/visited-jobs';
import { openJob } from '@/lib/open-job';

import { trackMonetizationEvent, trackGAEvent } from '@/lib/analytics';
import { useAuth } from '@clerk/nextjs';
import SaveJobButton from '@/components/job-card-actions/SaveJobButton';
import ShareJobButton from '@/components/job-card-actions/ShareJobButton';
import EmailCompanyButton from '@/components/job-card-actions/EmailCompanyButton';
import { ApplyResumeWarningModal } from '@/components/apply-resume-warning-modal';
import { SourceLogo } from '@/components/source-logo';
import { hasSourceLogo } from '@/lib/source-config';
import { CompanyLogo } from '@/components/company-logo';

interface JobCardProps {
  job: DbJob;
  index?: number;
  variant?: 'default' | 'compact';
  userId?: string;
  initialIsSaved?: boolean;
  initialIsApplied?: boolean;
  hasUploadedResume?: boolean;
  onSavedToggle?: (jobId: string, nowSaved: boolean) => void;
  onLimitReached?: (code?: string, message?: string) => void;
}

const locationTypeConfig = {
  remote: { icon: Wifi,  label: 'Remote',  className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  hybrid: { icon: Home,  label: 'Hybrid',  className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' },
  onsite: { icon: Users, label: 'On-site', className: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
};

export default function JobCard({
  job, index = 0, userId,
  initialIsSaved = false, initialIsApplied = false, hasUploadedResume, onSavedToggle, onLimitReached
}: JobCardProps) {
  const router = useRouter();
  const { isSignedIn: clerkSignedIn, isLoaded } = useAuth();
  const isGuest = isLoaded && !clerkSignedIn;
  const [showResumeWarningModal, setShowResumeWarningModal] = useState(false);
  const [pendingApplyEvent, setPendingApplyEvent] = useState<React.MouseEvent | null>(null);

  const processJobApply = async (e: React.MouseEvent) => {
    e.stopPropagation();
    trackVisitedJob(job);
    if (userId) {
      logActivity({ type: 'viewed', jobId: job._id, jobTitle: job.title, company: job.company }).catch(() => {});
    }

    // Open loading tab immediately to bypass popup blocker and improve user responsiveness
    const newTab = window.open('about:blank', '_blank');
    if (newTab) {
      newTab.document.write(`
        <html>
          <head>
            <title>Loading Application...</title>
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
                min-height: 100dvh;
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
                border-left-color: #3b82f6;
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
              }
              p {
                margin: 0;
                font-size: 0.9rem;
                color: #9ca3af;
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

    // Always validate on backend apply-gate for security
    try {
      const payload = { jobId: job._id, source: job.source, sourceCategory: job.sourceCategory };

      if (isGuest) {
        // Anonymous users apply directly — skip the subscription entitlement
        // gate (entitlements only apply to signed-in account holders).
        trackGAEvent('apply_job', {
          job_id: job._id,
          job_title: job.title,
          company: job.company,
          location: job.location,
          application_source: job.source || 'careers'
        });
        if (job.applyUrl) {
          if (newTab) {
            newTab.location.href = job.applyUrl || '';
          } else {
            openJob(job.applyUrl);
          }
        } else {
          if (newTab) newTab.close();
          router.push(`/jobs/${job._id}`);
        }
        return;
      }

      const res = await fetch('/api/jobs/apply-gate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      // Signed-out visitor bounced by apply-gate's auth guard — redirect
      // straight to the source instead of denying.
      if (res.status === 401 || data?.code === 'AUTHENTICATION_REQUIRED') {
        const guestFallbackUrl = data?.applyUrl || job.applyUrl;
        trackGAEvent('apply_job', {
          job_id: job._id,
          job_title: job.title,
          company: job.company,
          location: job.location,
          application_source: job.source || 'careers'
        });
        if (guestFallbackUrl) {
          if (newTab) newTab.location.href = guestFallbackUrl || '';
          else openJob(guestFallbackUrl);
        } else {
          if (newTab) newTab.close();
          router.push(`/jobs/${job._id}`);
        }
        return;
      }

      if (!res.ok || !data.allowed) {
        if (newTab) newTab.close(); // Close immediately on denial
        // Analytics failures should not block the error handling
        try {
          trackMonetizationEvent('Portal Click Attempt', { jobId: job._id, portal: job.source, allowed: false });
        } catch (analyticsError) {
          console.warn('[Analytics Error]:', analyticsError);
        }

        if ((data.code === 'FREE_JOB_LIMIT_REACHED' || data.code === 'PRO_JOB_LIMIT_REACHED') && onLimitReached) {
          onLimitReached(data.code, data.message);
        }
        return;
      }

      // Analytics success tracking - should not block redirect
      try {
        trackMonetizationEvent('Portal Click Attempt', { jobId: job._id, portal: job.source, allowed: true });
      } catch (analyticsError) {
        console.warn('[Analytics Error]:', analyticsError);
      }

      if (data.applyUrl || job.applyUrl) {
        trackGAEvent('apply_job', {
          job_id: job._id,
          job_title: job.title,
          company: job.company,
          location: job.location,
          application_source: job.source || 'careers'
        });
        if (newTab) {
          newTab.location.href = data.applyUrl || job.applyUrl || '';
        } else {
          openJob(data.applyUrl || job.applyUrl);
        }
      } else {
        if (newTab) newTab.close();
        router.push(`/jobs/${job._id}`);
      }
    } catch (error) {
      console.warn('[Apply Gate Error]:', error);
      // Analytics error tracking - should not block fallback redirect
      try {
        trackMonetizationEvent('Portal Click Attempt', { jobId: job._id, portal: job.source, allowed: false, error: true });
      } catch (analyticsError) {
        console.warn('[Analytics Error]:', analyticsError);
      }
      if (job.applyUrl) {
        trackGAEvent('apply_job', {
          job_id: job._id,
          job_title: job.title,
          company: job.company,
          location: job.location,
          application_source: job.source || 'careers'
        });
        if (newTab) {
          newTab.location.href = job.applyUrl || '';
        } else {
          openJob(job.applyUrl);
        }
      } else {
        if (newTab) newTab.close();
        router.push(`/jobs/${job._id}`);
      }
    }
  };

  const handleCardClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('a') || target.closest('input')) return;
    processJobApply(e);
  };

  const handleApplyClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    processJobApply(e);
  };

  const locType = locationTypeConfig[job.locationType] || locationTypeConfig.remote;
  const LocIcon = locType.icon;

  const showTime = (() => {
    const src = (job.source || '').toLowerCase();
    const hasDate = job.postedAtDate && !isNaN(new Date(job.postedAtDate).getTime());
    if ((src === 'indeed' || src === 'wellfound') && !hasDate) {
      return false;
    }
    return true;
  })();

  // Relative time
  const getTimeAgo = () => {
    const d = job.postedAtDate ? new Date(job.postedAtDate) : null;
    if (!d || isNaN(d.getTime())) return (typeof job.postedAt === 'string' && job.postedAt) ? job.postedAt : 'Recently listed';
    const mins = Math.floor((Date.now() - d.getTime()) / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    if (days < 30) return `${days}d ago`;
    return `${Math.floor(days / 30)}mo ago`;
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
      onClick={handleCardClick}
      tabIndex={0}
      role="link"
      aria-label={`Apply to ${job.title} at ${job.company}`}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('button, a, input')) {
          e.preventDefault();
          handleApplyClick(e as unknown as React.MouseEvent);
        }
      }}
    >
      <div className="p-4 sm:p-3.5 grid grid-cols-[40px_minmax(0,1fr)_auto] gap-x-3 items-start">
          <CompanyLogo
            company={job.company}
            companyLogo={job.companyLogo}
            companyColor={job.companyColor}
            className="w-10 h-10 rounded-lg shadow-sm sm:row-span-2 sm:self-center"
            fallback={
              <span className="text-white font-semibold text-sm">
                {job.companyLogo || job.company.charAt(0)}
              </span>
            }
          />

          <div className="min-w-0">
            {/* Title + Featured/Visited badges — 2-line clamp maximizes title
                visibility on mobile without growing card height */}
            <div className="flex items-start gap-1.5 min-w-0">
              <h3 className="text-sm sm:text-[15px] font-semibold leading-snug text-foreground line-clamp-2 sm:line-clamp-1 group-hover:text-primary transition-colors" title={job.title}>
                {job.title}
              </h3>
              {job.featured && (
                <Badge className="text-[9px] h-4 px-1.5 gradient-brand text-white border-0 flex-shrink-0 rounded-full font-semibold">Featured</Badge>
              )}
              {initialIsApplied && (
                <Badge className="text-[9px] h-4 px-1.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 flex-shrink-0 rounded-full font-semibold">Visited</Badge>
              )}
            </div>

            {/* Mobile scan line: company · location · time — unchanged.
                Desktop moves company to its own row (with Apply) and
                location·time into the compact metadata row below. */}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground leading-5 sm:hidden">
              <span className="inline-flex items-center gap-1 min-w-0">
                <Building2 className="w-3 h-3 flex-shrink-0" />
                <span className="truncate max-w-[160px]">{job.company}</span>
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
              {showTime && (
                <>
                  <span aria-hidden="true" className="text-border">·</span>
                  <span className="inline-flex items-center gap-1 flex-shrink-0">
                    <Clock className="w-3 h-3" />
                    {getTimeAgo()}
                  </span>
                </>
              )}
            </div>

            {/* Desktop: company directly beneath the title (reference) */}
            <div className="hidden sm:flex items-center gap-1 mt-0.5 text-xs text-muted-foreground leading-5">
              <Building2 className="w-3 h-3 flex-shrink-0" />
              <span className="truncate max-w-[240px]">{job.company}</span>
            </div>
          </div>

          {/* Right action stack — bookmark/share above Apply, bottom-right
              aligned with the metadata rows (reference) */}
          <div className="flex flex-col items-end gap-2 -mr-1 sm:row-span-2 sm:self-stretch sm:justify-end">
            <div className="flex items-center gap-0.5">
            <SaveJobButton
              jobId={job._id}
              userId={userId}
              initialIsSaved={initialIsSaved}
              onSavedToggle={onSavedToggle}
              onLimitReached={onLimitReached}
              jobTitle={job.title}
              company={job.company}
            />
            <ShareJobButton
              jobId={job._id}
              jobTitle={job.title}
              company={job.company}
              location={job.location || undefined}
            />
            <EmailCompanyButton
              company={job.company}
              jobTitle={job.title}
              hasOutreachEmail={job.hasOutreachEmail}
            />
            </div>
            <Button
              onClick={handleApplyClick}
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
            {job.type && (
              <Badge variant="secondary" className="rounded-md text-[11px] h-5 px-1.5 font-medium capitalize truncate max-w-[120px]">{job.type}</Badge>
            )}
            {job.experience && (
              <Badge variant="secondary" className="rounded-md text-[11px] h-5 px-1.5 font-medium capitalize truncate max-w-[120px]">{job.experience}</Badge>
            )}
            <Badge variant="secondary" className={cn('rounded-md text-[11px] h-5 px-1.5 gap-1 font-medium', locType.className)}>
              <LocIcon className="w-3 h-3" />
              {locType.label}
            </Badge>
            {typeof job.matchScore === 'number' && job.matchScore > 0 && (
              <span className={cn(
                'inline-flex items-center text-[10px] h-5 px-1.5 font-bold rounded-md',
                job.matchScore >= 80
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : job.matchScore >= 60
                    ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                    : 'bg-orange-500/10 text-orange-600 dark:text-orange-400'
              )}>
                {job.matchScore}% match
              </span>
            )}
            {job.salary && job.salary !== 'Not disclosed' && (
              <span className="text-[11px] font-semibold text-foreground">{job.salary}</span>
            )}
            {hasSourceLogo(job.source) && (
              <span className="inline-flex items-center h-5">
                <SourceLogo source={job.source} size={18} />
              </span>
            )}

            {/* Mobile Apply — right-aligned on the badges row (unchanged) */}
            <Button
              onClick={handleApplyClick}
              size="sm"
              className="sm:hidden ml-auto h-7 px-3 text-xs font-semibold rounded-lg gradient-brand text-white border-0 hover:opacity-90 transition-opacity shrink-0 shadow-sm"
            >
              Apply
            </Button>
          </div>

          {/* Desktop: location · posted time on their own compact line */}
          {(job.location || showTime) && (
            <div className="hidden sm:flex items-center gap-x-2 mt-1 text-xs text-muted-foreground leading-5">
              {job.location && (
                <span className="inline-flex items-center gap-1 min-w-0">
                  <MapPin className="w-3 h-3 flex-shrink-0" />
                  <span className="truncate max-w-[200px]">{job.location}</span>
                </span>
              )}
              {showTime && (
                <span className="inline-flex items-center gap-1 flex-shrink-0">
                  <Clock className="w-3 h-3" />
                  {getTimeAgo()}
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
          if (pendingApplyEvent) {
            processJobApply(pendingApplyEvent);
          } else {
            router.push(job.applyUrl || `/jobs/${job._id}`);
          }
        }}
        onUploadResume={() => {
          router.push('/resume');
        }}
      />
    </motion.article>
  );
}
