'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  MapPin, Building2, Wifi, Home, Users,
  ArrowLeft, ExternalLink, Briefcase, Shield
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import SaveJobButton from '@/components/job-card-actions/SaveJobButton';
import ShareJobButton from '@/components/job-card-actions/ShareJobButton';
import { openJob } from '@/lib/open-job';
import { fetchCurrentUser, fetchSavedJobs } from '@/lib/api-helper';

interface SharedJobViewProps {
  job: {
    id: string;
    title: string;
    company: string;
    companyLogo: string;
    companyColor: string;
    location: string | null;
    locationType: 'remote' | 'hybrid' | 'onsite';
    experience: string | null;
    experienceLevel: 'entry' | 'mid' | 'senior' | 'lead' | 'executive';
    type: 'full_time' | 'part_time' | 'contract' | 'internship' | 'freelance';
    skills: string[];
    salary: string | null;
    salaryMin: number;
    salaryMax: number;
    postedAt: string;
    postedAtDate?: string | Date | null;
    description: string | null;
    requirements: string[];
    responsibilities: string[];
    benefits: string[];
    category: string;
    source?: string | null;
    sourceCategory?: string | null;
    applyUrl?: string | null;
  };
}

const locationTypeConfig = {
  remote: { icon: Wifi, label: 'Remote', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  hybrid: { icon: Home, label: 'Hybrid', className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' },
  onsite: { icon: Users, label: 'On-site', className: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
};

const typeLabels: Record<string, string> = {
  full_time: 'Full-Time',
  part_time: 'Part-Time',
  contract: 'Contract',
  internship: 'Internship',
  freelance: 'Freelance',
};

export default function SharedJobView({ job }: SharedJobViewProps) {
  const router = useRouter();
  const { requireAuth, userId, isSignedIn } = useAuthGuard();
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    const loadUserData = async () => {
      if (isSignedIn && userId) {
        const user = await fetchCurrentUser();
        if (user) {
          setCurrentUser(user);
          const savedJobs = await fetchSavedJobs(user._id);
          const savedIds = new Set(savedJobs.map((sj: any) => sj.jobId._id));
          setIsSaved(savedIds.has(job.id));
        }
      }
    };
    loadUserData();
  }, [isSignedIn, userId, job.id]);

  const locType = locationTypeConfig[job.locationType] || locationTypeConfig.remote;
  const LocIcon = locType.icon;
  const typeLabel = typeLabels[job.type] || job.type.replace('_', '-');

  const handleApply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isSignedIn) {
      const currentPath = `/shared-job/${job.id}`;
      router.push(`/sign-in?redirect_url=${encodeURIComponent(currentPath)}`);
      return;
    }
    if (job.applyUrl) {
      openJob(job.applyUrl);
    } else {
      router.push(`/jobs/${job.id}`);
    }
  };

  const handleGoBack = () => {
    router.push('/');
  };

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
            onClick={handleGoBack}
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
          {/* ── Mobile Layout ──────────────────────────────────────────── */}
          <div className="p-5 sm:p-8 lg:hidden">
            {/* Top: Logo + Title + Actions */}
            <div className="flex items-start gap-3.5 mb-5">
              {/* Company Logo */}
              <div
                className="w-14 h-14 rounded-2xl flex items-center justify-center text-white font-bold text-lg shadow-md flex-shrink-0 overflow-hidden"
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

              <div className="flex-1 min-w-0">
                <h1 className="text-lg font-bold leading-snug mb-1 line-clamp-3">{job.title}</h1>
                <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Building2 className="w-3.5 h-3.5 flex-shrink-0" />
                  <span className="font-medium truncate">{job.company}</span>
                </div>
              </div>
            </div>

            {/* Badges */}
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

            {/* Location */}
            {job.location && (
              <div className="flex items-start gap-2 text-sm text-muted-foreground mb-5">
                <MapPin className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span className="break-words">{job.location}</span>
              </div>
            )}

            {/* Apply Button — full width on mobile */}
            <Button
              onClick={handleApply}
              size="lg"
              className="w-full rounded-xl gradient-brand text-white border-0 hover:opacity-90 transition-opacity shadow-md font-semibold h-12"
              aria-label={isSignedIn ? `Apply for ${job.title} at ${job.company}` : 'Sign in to apply'}
            >
              <ExternalLink className="w-4.5 h-4.5 mr-2" />
              {isSignedIn ? 'Apply Now' : 'Sign In to Apply'}
            </Button>

            {!isSignedIn && (
              <p className="text-center text-[11px] text-muted-foreground mt-2">
                Sign in to apply and save this job
              </p>
            )}

            {/* Save + Share row */}
            <div className="flex items-center justify-end gap-1.5 mt-3">
              {isSignedIn && currentUser && (
                <SaveJobButton
                  jobId={job.id}
                  userId={currentUser._id}
                  initialIsSaved={isSaved}
                  onSavedToggle={(_jobId, nowSaved) => setIsSaved(nowSaved)}
                />
              )}
              <ShareJobButton
                jobId={job.id}
                jobTitle={job.title}
                company={job.company}
                location={job.location || undefined}
              />
            </div>
          </div>

          {/* ── Desktop Layout ─────────────────────────────────────────── */}
          <div className="hidden lg:block p-8">
            <div className="flex items-start gap-6">
              {/* Company Logo */}
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-bold text-xl shadow-lg flex-shrink-0 overflow-hidden"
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

              {/* Title + Company + Badges */}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-4 mb-3">
                  <div className="min-w-0">
                    <h1 className="text-xl font-bold leading-snug mb-1 line-clamp-2">{job.title}</h1>
                    <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                      <Building2 className="w-4 h-4 flex-shrink-0" />
                      <span className="font-medium">{job.company}</span>
                    </div>
                  </div>

                  {/* Save + Share */}
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {isSignedIn && currentUser && (
                      <SaveJobButton
                        jobId={job.id}
                        userId={currentUser._id}
                        initialIsSaved={isSaved}
                        onSavedToggle={(_jobId, nowSaved) => setIsSaved(nowSaved)}
                      />
                    )}
                    <ShareJobButton
                      jobId={job.id}
                      jobTitle={job.title}
                      company={job.company}
                      location={job.location || undefined}
                    />
                  </div>
                </div>

                {/* Badges */}
                <div className="flex flex-wrap gap-2 mb-4">
                  <Badge variant="secondary" className={cn('rounded-full text-xs border', locType.className)}>
                    <LocIcon className="w-3.5 h-3.5 mr-1" />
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

                {/* Location */}
                {job.location && (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <MapPin className="w-4 h-4 flex-shrink-0" />
                    <span className="break-words">{job.location}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Apply Button — right-aligned on desktop */}
            <div className="flex justify-end mt-6 pt-6 border-t border-border/60">
              <Button
                onClick={handleApply}
                size="lg"
                className="rounded-xl gradient-brand text-white border-0 hover:opacity-90 transition-opacity shadow-md font-semibold h-11 px-8"
                aria-label={isSignedIn ? `Apply for ${job.title} at ${job.company}` : 'Sign in to apply'}
              >
                <ExternalLink className="w-4 h-4 mr-2" />
                {isSignedIn ? 'Apply Now' : 'Sign In to Apply'}
              </Button>
            </div>

            {!isSignedIn && (
              <p className="text-right text-xs text-muted-foreground mt-2">
                Sign in to apply and save this job
              </p>
            )}
          </div>
        </motion.div>

        {/* ── Shared Job Indicator ─────────────────────────────────────── */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.3 }}
          className="flex items-center justify-center gap-2 mt-6 text-xs text-muted-foreground"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>You&apos;re viewing a shared job.</span>
        </motion.div>

        {/* ── Discovery Section ────────────────────────────────────────── */}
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
            <h3 className="text-lg font-bold mb-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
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
    </div>
  );
}
