'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import {
  MapPin, Clock, Building2,
  Wifi, Home, Users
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

    console.log("[Job Apply Debug] Job object:", { 
      _id: job._id, 
      source: job.source, 
      sourceCategory: job.sourceCategory,
      title: job.title 
    });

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
                letter-spacing: -0.01em;
              }
              p {
                margin: 0;
                font-size: 0.9rem;
                color: #9ca3af;
                line-height: 1.5;
              }
              @media (max-width: 640px) {
                body {
                  padding: 32px 24px;
                }
                h2 {
                  font-size: 1.4rem;
                }
                p {
                  font-size: 0.95rem;
                }
                .loader {
                  width: 56px;
                  height: 56px;
                  border-width: 4px;
                  margin-bottom: 28px;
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

    // Always validate on backend apply-gate for security
    try {
      const payload = { jobId: job._id, source: job.source, sourceCategory: job.sourceCategory };
      console.log("[Job Apply Debug] Request payload:", payload);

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

      console.log("[Job Apply Debug] Response:", { status: res.status, data });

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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "50px" }}
      transition={{ duration: 0.25, delay: Math.min(index, 10) * 0.03, ease: 'easeOut' }}
      whileHover={{ y: -2 }}
      className="card-premium cursor-pointer group relative overflow-hidden"
      onClick={handleCardClick}
      style={{ transition: 'box-shadow 0.25s ease, border-color 0.25s ease, transform 0.25s ease' }}
    >
      {/* Hover glow */}
      <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-2xl pointer-events-none"
        style={{ background: `radial-gradient(ellipse at top left, ${job.companyColor || '#6366f1'}08, transparent 70%)` }} />

      <div className="p-5 relative z-10">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            {/* Company Logo */}
            <CompanyLogo
              company={job.company}
              companyLogo={job.companyLogo}
              companyColor={job.companyColor}
              fallback={
                <span className="text-white font-bold text-base">
                  {job.companyLogo || job.company.charAt(0)}
                </span>
              }
            />


            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="font-semibold text-sm leading-tight group-hover:text-primary transition-colors line-clamp-1" title={job.title}>
                  {job.title}
                </h3>
                {job.featured && (
                  <Badge className="text-[10px] h-4 px-1.5 gradient-brand text-white border-0 flex-shrink-0 rounded-full">Featured</Badge>
                )}

                {initialIsApplied && (
                  <Badge className="text-[10px] h-4 px-1.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 flex-shrink-0 rounded-full">Visited</Badge>
                )}
              </div>
              {hasSourceLogo(job.source) && (
                <div className="flex items-center gap-1.5 mt-1.5">
                  <SourceLogo source={job.source} size={20} />
                </div>
              )}
              <div className="flex items-center gap-1 mt-0.5">
                <Building2 className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">{job.company}</span>
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-1">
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
          </div>
        </div>

        {/* Tags */}
        <div className="flex flex-wrap gap-1.5 mb-3.5">
          <Badge variant="secondary" className={cn('rounded-full text-xs border', locType.className)}>
            <LocIcon className="w-3 h-3 mr-1" />
            {locType.label}
          </Badge>
          <Badge variant="secondary" className="rounded-full text-xs">{job.type}</Badge>
          {job.experience && (
            <Badge variant="secondary" className="rounded-full text-xs">{job.experience}</Badge>
          )}
        </div>

        {/* Location & Salary */}
        <div className="flex items-center justify-between text-xs text-muted-foreground mb-3.5">
          <div className="flex items-center gap-1">
            <MapPin className="w-3 h-3" />
            <span className="truncate max-w-[140px]">{job.location}</span>
          </div>
          {job.salary && job.salary !== 'Not disclosed' && (
            <span className="font-semibold text-foreground text-xs">{job.salary}</span>
          )}
        </div>

        {/* Skills */}
        <div className="flex flex-wrap gap-1.5 mb-4">
          {job.skills.slice(0, 4).map((skill) => (
            <span
              key={skill}
              className="text-[10px] px-2 py-0.5 rounded-full bg-accent text-accent-foreground border border-border/60 font-medium"
            >
              {skill}
            </span>
          ))}
          {job.skills.length > 4 && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground font-medium">
              +{job.skills.length - 4} more
            </span>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border/50">
          {showTime && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="w-3 h-3" />
              <span>{getTimeAgo()}</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            {typeof job.matchScore === 'number' && job.matchScore > 0 ? (
              <div className={cn(
                'text-xs font-bold px-2 py-0.5 rounded-full',
                job.matchScore >= 80
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : job.matchScore >= 60
                    ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                    : 'bg-orange-500/10 text-orange-600 dark:text-orange-400'
              )}>
                {job.matchScore}% match
              </div>
            ) : null}
            <Button
              onClick={handleApplyClick}
              size="sm"
              className="h-7 px-3 text-xs rounded-full gradient-brand text-white border-0 hover:opacity-90 transition-opacity z-10 shadow-sm"
            >
              Apply
            </Button>
          </div>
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
    </motion.div>
  );
}
