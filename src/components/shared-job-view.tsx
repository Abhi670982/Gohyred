'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  MapPin, Clock, Building2, Wifi, Home, Users,
  Zap, ArrowLeft, Share2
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
    salary: string | null;
    salaryMin: number;
    salaryMax: number;
    experience: string | null;
    experienceLevel: 'entry' | 'mid' | 'senior' | 'lead' | 'executive';
    type: 'full_time' | 'part_time' | 'contract' | 'internship' | 'freelance';
    skills: string[];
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
  remote: { icon: Wifi,  label: 'Remote',  className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' },
  hybrid: { icon: Home,  label: 'Hybrid',  className: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20' },
  onsite: { icon: Users, label: 'On-site', className: 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20' },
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

  const handleApply = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isSignedIn) {
      // Redirect to sign-in with return URL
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

  const getTimeAgo = () => {
    const d = job.postedAtDate ? new Date(job.postedAtDate) : null;
    if (!d || isNaN(d.getTime())) return typeof job.postedAt === 'string' ? job.postedAt : 'Just now';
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
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20">
      <div className="container mx-auto px-4 py-8 max-w-4xl">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8"
        >
          <Button
            variant="ghost"
            onClick={handleGoBack}
            className="gap-2 mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Jobs
          </Button>
          
          <div className="flex items-center gap-2 mb-2">
            <Badge className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20">
              Shared Job
            </Badge>
            {job.source && (
              <Badge variant="secondary" className="capitalize">
                {job.source}
              </Badge>
            )}
          </div>
        </motion.div>

        {/* Main Job Card */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="card-premium rounded-3xl overflow-hidden"
        >
          <div className="p-8">
            {/* Company Header */}
            <div className="flex items-start justify-between gap-6 mb-8">
              <div className="flex items-center gap-4">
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

                <div>
                  <h1 className="text-2xl font-bold mb-2">{job.title}</h1>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Building2 className="w-4 h-4" />
                    <span className="font-medium">{job.company}</span>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2">
                {isSignedIn && currentUser && (
                  <SaveJobButton
                    jobId={job.id}
                    userId={currentUser._id}
                    initialIsSaved={isSaved}
                    onSavedToggle={(jobId, nowSaved) => setIsSaved(nowSaved)}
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

            {/* Tags */}
            <div className="flex flex-wrap gap-2 mb-6">
              <Badge variant="secondary" className={cn('rounded-full text-sm border', locType.className)}>
                <LocIcon className="w-4 h-4 mr-1" />
                {locType.label}
              </Badge>
              <Badge variant="secondary" className="rounded-full text-sm capitalize">
                {job.type.replace('_', '-')}
              </Badge>
              {job.experience && (
                <Badge variant="secondary" className="rounded-full text-sm capitalize">{job.experience}</Badge>
              )}
              {job.category && (
                <Badge variant="secondary" className="rounded-full text-sm">{job.category}</Badge>
              )}
            </div>

            {/* Location & Salary */}
            <div className="flex items-center justify-between text-sm text-muted-foreground mb-6 p-4 bg-muted/30 rounded-2xl">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4" />
                <span>{job.location || 'Location not specified'}</span>
              </div>
              {job.salary && job.salary !== 'Not disclosed' && (
                <span className="font-semibold text-foreground">{job.salary}</span>
              )}
            </div>

            {/* Skills */}
            {job.skills && job.skills.length > 0 && (
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-3">Required Skills</h3>
                <div className="flex flex-wrap gap-2">
                  {job.skills.map((skill) => (
                    <span
                      key={skill}
                      className="text-sm px-3 py-1 rounded-full bg-accent text-accent-foreground border border-border/60 font-medium"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Description */}
            {job.description && (
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-3">Job Description</h3>
                <div className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground">
                  <p>{job.description}</p>
                </div>
              </div>
            )}

            {/* Responsibilities */}
            {job.responsibilities && job.responsibilities.length > 0 && (
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-3">Responsibilities</h3>
                <ul className="space-y-2">
                  {job.responsibilities.map((resp, index) => (
                    <li key={index} className="text-sm text-muted-foreground flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />
                      {resp}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Requirements */}
            {job.requirements && job.requirements.length > 0 && (
              <div className="mb-6">
                <h3 className="text-sm font-semibold mb-3">Requirements</h3>
                <ul className="space-y-2">
                  {job.requirements.map((req, index) => (
                    <li key={index} className="text-sm text-muted-foreground flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />
                      {req}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Benefits */}
            {job.benefits && job.benefits.length > 0 && (
              <div className="mb-8">
                <h3 className="text-sm font-semibold mb-3">Benefits</h3>
                <ul className="space-y-2">
                  {job.benefits.map((benefit, index) => (
                    <li key={index} className="text-sm text-muted-foreground flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />
                      {benefit}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Posted Time */}
            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-6">
              <Clock className="w-3 h-3" />
              <span>Posted {getTimeAgo()}</span>
            </div>

            {/* Apply Button */}
            <Button
              onClick={handleApply}
              size="lg"
              className="w-full gradient-brand text-white border-0 hover:opacity-90 transition-opacity shadow-lg"
            >
              <Zap className="w-5 h-5 mr-2" />
              {isSignedIn ? 'Apply Now' : 'Sign In to Apply'}
            </Button>

            {!isSignedIn && (
              <p className="text-center text-xs text-muted-foreground mt-3">
                Sign in to apply and save this job
              </p>
            )}
          </div>
        </motion.div>
      </div>
    </div>
  );
}
