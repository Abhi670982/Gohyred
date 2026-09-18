'use client';

/**
 * SharedJobView — Client Component rendered by both:
 *   /shared-job/[shareId]  (legacy long URL, backward-compat)
 *   /j/[slug]              (new short URL)
 *
 * UI-flash root-cause fix
 * ───────────────────────
 * SaveJobButton appeared late (popped in) because it was only rendered
 * after both `isSignedIn` AND `currentUser` (an async API call) were truthy.
 * Fix: render SaveJobButton unconditionally — it handles its own auth gate
 * via `requireAuth()`. Remove the `currentUser` API call entirely from the
 * render-blocking path. The save-state check (isSaved) is deferred to a
 * non-blocking effect that doesn't gate any visible element.
 *
 * Apply is always available (guests included). Guests who click Apply first
 * see a compact sign-in prompt, but can always continue straight to the
 * official application page via "Go to Job Link" without logging in.
 * Signed-in users apply directly. The button label is the constant
 * "Apply Now" so SSR and hydration never mismatch.
 *
 * Sidebar-flash fix lives in layout-wrapper.tsx (adding /j to public routes).
 */

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@clerk/nextjs';
import { motion } from 'framer-motion';
import {
  MapPin, Building2, Wifi, Home, Users,
  ArrowLeft, ExternalLink, Briefcase, Shield,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import SaveJobButton from '@/components/job-card-actions/SaveJobButton';
import ShareJobButton from '@/components/job-card-actions/ShareJobButton';
import { openJob } from '@/lib/open-job';
import { ApplyPromptDialog } from '@/components/apply-prompt-dialog';
import { fetchCurrentUser, fetchSavedJobs } from '@/lib/api-helper';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface SharedJobViewProps {
  job: {
    id: string;
    title: string;
    company: string;
    companyLogo: string;
    companyColor: string;
    location: string | null;
    locationType: 'remote' | 'hybrid' | 'onsite';
    experienceLevel: 'entry' | 'mid' | 'senior' | 'lead' | 'executive';
    type: 'full_time' | 'part_time' | 'contract' | 'internship' | 'freelance';
    category: string;
    applyUrl?: string | null;
    isRemote?: boolean;
  };
  /** Present when rendered from /j/[slug] — used for the sign-in redirect URL. */
  shareSlug?: string;
}

// ─── Static config maps ──────────────────────────────────────────────────────

const locationTypeConfig = {
  remote: { icon: Wifi,  label: 'Remote',  className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  hybrid: { icon: Home,  label: 'Hybrid',  className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' },
  onsite: { icon: Users, label: 'On-site', className: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
};

const typeLabels: Record<string, string> = {
  full_time:  'Full-Time',
  part_time:  'Part-Time',
  contract:   'Contract',
  internship: 'Internship',
  freelance:  'Freelance',
};

// ─── Component ───────────────────────────────────────────────────────────────

export default function SharedJobView({ job }: SharedJobViewProps) {
  const router = useRouter();
  const { isSignedIn, isLoaded, userId } = useAuthGuard();
  // Raw Clerk session state — used to decide whether this visitor is a guest.
  // (useAuthGuard folds email verification into its isSignedIn boolean, which
  // is stricter than we need here: an unverified signed-in user still applies
  // directly, exactly like before.)
  const { isSignedIn: hasClerkSession } = useAuth();

  // Guest sign-in prompt (only shown to unauthenticated Apply-Now clicks)
  const [showApplyPrompt, setShowApplyPrompt] = useState(false);

  // Save state — fetched asynchronously, never blocks rendering
  const [isSaved, setIsSaved]         = useState(false);
  const [dbUserId, setDbUserId]       = useState<string | null>(null);
  const loadedRef = useRef(false);

  // Load save-state once Clerk resolves (label is a constant — no flash)
  useEffect(() => {
    if (!isLoaded) return;
    if (loadedRef.current) return; // run once when Clerk first resolves
    loadedRef.current = true;

    // Non-blocking: load the save state for signed-in users
    if (isSignedIn && userId) {
      (async () => {
        const user = await fetchCurrentUser();
        if (!user) return;
        setDbUserId(user._id);
        const savedJobs = await fetchSavedJobs(user._id);
        const savedIds  = new Set(savedJobs.map((sj: any) => sj.jobId._id ?? sj.jobId));
        setIsSaved(savedIds.has(job.id));
      })();
    }
  }, [isLoaded, isSignedIn, userId, job.id]);

  // Derive display values
  const locType   = locationTypeConfig[job.locationType] ?? locationTypeConfig.remote;
  const LocIcon   = locType.icon;
  const typeLabel = typeLabels[job.type] ?? job.type.replace('_', '-');

  // Opens the existing external application URL (or falls back to the job
  // detail page when none exists). Reuses the exact previous behavior.
  const openApplyLink = () => {
    if (job.applyUrl) {
      openJob(job.applyUrl);
    } else {
      router.push(`/jobs/${job.id}`);
    }
  };

  const handleApply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    // While Clerk is still resolving, keep the old one-click behavior so we
    // never mislabel a signed-in user as a guest during hydration.
    if (!isLoaded) {
      openApplyLink();
      return;
    }
    if (!hasClerkSession) {
      setShowApplyPrompt(true);
      return;
    }
    openApplyLink();
  };

  // Prompt actions — reuse the existing Gohyred auth flow + job-link opening.
  const handlePromptLoginSignUp = () => {
    setShowApplyPrompt(false);
    const currentPath = typeof window !== 'undefined'
      ? window.location.pathname + window.location.search
      : '';
    router.push(`/sign-in?redirect_url=${encodeURIComponent(currentPath)}`);
  };

  const handlePromptGoToJobLink = () => {
    setShowApplyPrompt(false);
    openApplyLink();
  };

  // ── Company logo rendering ──────────────────────────────────────────────
  const renderLogo = (size: 'sm' | 'lg') => {
    const dim = size === 'sm' ? 'w-14 h-14 text-lg' : 'w-16 h-16 text-xl';
    return (
      <div
        className={`${dim} rounded-2xl flex items-center justify-center text-white font-bold shadow-md flex-shrink-0 overflow-hidden`}
        style={{ backgroundColor: job.companyColor || '#6366f1' }}
      >
        {job.companyLogo && (job.companyLogo.startsWith('http') || job.companyLogo.includes('/')) ? (
          <img
            src={`/api/proxy-image?url=${encodeURIComponent(job.companyLogo)}&company=${encodeURIComponent(job.company)}&color=${encodeURIComponent(job.companyColor || '#6366f1')}`}
            alt={job.company}
            className="w-full h-full object-cover"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        ) : (
          job.companyLogo || job.company.charAt(0)
        )}
      </div>
    );
  };

  // ── Shared badge strip ──────────────────────────────────────────────────
  const badges = (
    <div className="flex flex-wrap gap-1.5 mb-4">
      <Badge variant="secondary" className={cn('rounded-full text-xs border', locType.className)}>
        <LocIcon className="w-3 h-3 mr-1" />
        {locType.label}
      </Badge>
      <Badge variant="secondary" className="rounded-full text-xs capitalize">
        {typeLabel}
      </Badge>
      {job.experienceLevel && (
        <Badge variant="secondary" className="rounded-full text-xs capitalize">
          {job.experienceLevel}
        </Badge>
      )}
      {job.category && (
        <Badge variant="secondary" className="rounded-full text-xs">
          {job.category}
        </Badge>
      )}
    </div>
  );

  // ── Save + Share action strip ───────────────────────────────────────────
  // SaveJobButton is always rendered — it gates itself via requireAuth() so
  // it never pops in late. We pass dbUserId (null until loaded) and rely on
  // requireAuth to prompt sign-in for unauthenticated users.
  const actions = (
    <div className="flex items-center gap-1.5">
      <SaveJobButton
        jobId={job.id}
        userId={dbUserId ?? undefined}
        initialIsSaved={isSaved}
        onSavedToggle={(_id, nowSaved) => setIsSaved(nowSaved)}
      />
      <ShareJobButton
        jobId={job.id}
        jobTitle={job.title}
        company={job.company}
        location={job.location ?? undefined}
      />
    </div>
  );

  // ── Apply button (always available — guests included) ──────────────────
  const applyButton = (size: 'mobile' | 'desktop') => (
    <Button
      onClick={handleApply}
      size="lg"
      className={cn(
        'rounded-xl gradient-brand text-white border-0 hover:opacity-90 transition-opacity shadow-md font-semibold',
        size === 'mobile' ? 'w-full h-12' : 'h-11 px-8',
      )}
      aria-label={`Apply for ${job.title} at ${job.company}`}
    >
      <ExternalLink className="w-4 h-4 mr-2" />
      <span>Apply Now</span>
    </Button>
  );

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      <div className="container mx-auto px-4 py-6 sm:py-8 max-w-4xl">

        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6"
        >
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push('/')}
            className="gap-1.5 mb-4 rounded-xl text-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Jobs
          </Button>
        </motion.div>

        {/* Main Job Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="card-premium rounded-3xl overflow-hidden"
        >

          {/* ── Mobile Layout (< lg) ─────────────────────────────────── */}
          <div className="p-5 sm:p-8 lg:hidden">
            <div className="flex items-start gap-3.5 mb-5">
              {renderLogo('sm')}
              <div className="flex-1 min-w-0">
                <h1 className="text-lg font-bold leading-snug mb-1 line-clamp-3">{job.title}</h1>
                <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Building2 className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="font-medium truncate">{job.company}</span>
                </div>
              </div>
            </div>

            {badges}

            {job.location && (
              <div className="flex items-start gap-2 text-sm text-muted-foreground mb-5">
                <MapPin className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span className="break-words">{job.location}</span>
              </div>
            )}

            {applyButton('mobile')}

            <div className="flex items-center justify-end mt-3">
              {actions}
            </div>
          </div>

          {/* ── Desktop Layout (≥ lg) ────────────────────────────────── */}
          <div className="hidden lg:block p-8">
            <div className="flex items-start gap-6">
              {renderLogo('lg')}

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div className="min-w-0">
                    <h1 className="text-xl font-bold leading-snug mb-1 line-clamp-2">{job.title}</h1>
                    <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                      <Building2 className="w-4 h-4 flex-shrink-0" />
                      <span className="font-medium">{job.company}</span>
                    </div>
                  </div>
                  <div className="flex-shrink-0">{actions}</div>
                </div>

                {badges}

                {job.location && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <MapPin className="w-4 h-4 flex-shrink-0" />
                    <span className="break-words">{job.location}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end mt-6 pt-6 border-t border-border/60">
              {applyButton('desktop')}
            </div>
          </div>
        </motion.div>

        {/* Shared-job indicator */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          className="flex items-center justify-center gap-2 mt-6 text-xs text-muted-foreground"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>You&apos;re viewing a shared job.</span>
        </motion.div>

        {/* Discovery CTA */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.4 }}
          className="mt-12 mb-8 text-center"
        >
          <div className="card-premium rounded-3xl p-8 sm:p-10 max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-5">
              <Briefcase className="w-6 h-6 text-primary" />
            </div>
            <h3
              className="text-lg font-bold mb-2"
              style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
            >
              Discover more jobs from Gohyred
            </h3>
            <p className="text-sm text-muted-foreground mb-6 max-w-xs mx-auto leading-relaxed">
              Explore tailored opportunities that match your skills and career goals.
            </p>
            <Button
              onClick={() => router.push('/jobs')}
              className="rounded-xl gradient-brand text-white border-0 font-semibold shadow-md h-11 px-8 hover:opacity-90 transition-opacity"
            >
              Browse Jobs
              <ArrowLeft className="w-4 h-4 ml-2 rotate-180" />
            </Button>
          </div>
        </motion.div>

      </div>

      {/* Guest Apply-Now prompt — authenticated users never reach it */}
      <ApplyPromptDialog
        open={showApplyPrompt}
        onOpenChange={setShowApplyPrompt}
        onLoginSignUp={handlePromptLoginSignUp}
        onGoToJobLink={handlePromptGoToJobLink}
      />
    </div>
  );
}
