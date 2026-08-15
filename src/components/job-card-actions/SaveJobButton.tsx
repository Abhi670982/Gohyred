'use client';

import { useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import { saveJob, unsaveJob } from '@/lib/api-helper';
import { trackGAEvent } from '@/lib/analytics';

interface SaveJobButtonProps {
  jobId: string;
  userId?: string;
  initialIsSaved?: boolean;
  onSavedToggle?: (jobId: string, nowSaved: boolean) => void;
  onLimitReached?: (code?: string, message?: string) => void;
  className?: string;
  jobTitle?: string;
  company?: string;
}

export default function SaveJobButton({
  jobId,
  userId,
  initialIsSaved = false,
  onSavedToggle,
  onLimitReached,
  className,
  jobTitle = '',
  company = ''
}: SaveJobButtonProps) {
  const [saved, setSaved] = useState(initialIsSaved);
  const [loading, setLoading] = useState(false);
  const { requireAuth } = useAuthGuard();

  const handleSaveToggle = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    requireAuth(async () => {
      if (!userId || loading) return;
      setLoading(true);
      const nextSaved = !saved;
      setSaved(nextSaved);
      try {
        if (nextSaved) {
          const result = await saveJob(userId, jobId);
          if (!result) { 
            setSaved(saved); 
          } else {
            trackGAEvent('save_job', { job_id: jobId, job_title: jobTitle, company: company });
            if (onSavedToggle) {
              onSavedToggle(jobId, true);
            }
          }
        } else {
          const success = await unsaveJob(userId, jobId);
          if (!success) { 
            setSaved(saved); 
          } else {
            trackGAEvent('unsave_job', { job_id: jobId, job_title: jobTitle, company: company });
            if (onSavedToggle) {
              onSavedToggle(jobId, false);
            }
          }
        }
      } catch (err: any) {
        setSaved(saved);
        // Free saved-jobs limit → surface the friendly upgrade experience.
        if (err?.code === 'FREE_SAVED_JOBS_LIMIT_REACHED' && onLimitReached) {
          onLimitReached(err.code, err.message);
        }
      } finally { 
        setLoading(false); 
      }
    }, "Please sign in or create an account to save jobs.");
  };

  return (
    <button
      onClick={handleSaveToggle}
      disabled={loading}
      className={cn(
        'rounded-xl p-2 transition-all duration-200 flex-shrink-0 z-10 touch-auto',
        saved
          ? 'text-primary bg-primary/12 hover:bg-primary/20'
          : 'text-muted-foreground hover:text-primary hover:bg-primary/8',
        loading && 'opacity-50 cursor-not-allowed',
        className
      )}
      aria-label={saved ? 'Unsave job' : 'Save job'}
    >
      {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
    </button>
  );
}
