'use client';

/**
 * ShareJobButton
 *
 * Generates a short gohyred.com/j/<slug> URL for the job by calling
 * POST /api/share-job.  Falls back to the long /shared-job/<id> URL
 * if the API fails (network error, job not in DB, etc.) so sharing
 * always works even in degraded conditions.
 *
 * If a `shareSlug` prop is provided (by the /j/[slug] page which already
 * knows the slug), no API call is made — the short URL is built immediately.
 */

import { useState, useCallback, useRef } from 'react';
import { Share2, Copy, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface ShareJobButtonProps {
  jobId: string;
  jobTitle: string;
  company: string;
  location?: string;
  className?: string;
  /** Pre-computed slug — skips the /api/share-job call when already known. */
  shareSlug?: string;
}

export default function ShareJobButton({
  jobId,
  jobTitle,
  company,
  location,
  className,
  shareSlug: initialSlug,
}: ShareJobButtonProps) {
  const [showMenu,    setShowMenu]    = useState(false);
  const [copied,      setCopied]      = useState(false);
  const [copiedMsg,   setCopiedMsg]   = useState(false);
  const [isLoading,   setIsLoading]   = useState(false);

  // Resolved short URL — populated lazily on first share interaction
  const resolvedUrlRef = useRef<string | null>(
    initialSlug
      ? `${typeof window !== 'undefined' ? window.location.origin : 'https://gohyred.com'}/j/${initialSlug}`
      : null,
  );

  /** Returns the short URL, fetching it from the API if not yet cached. */
  const getShareUrl = useCallback(async (): Promise<string> => {
    if (resolvedUrlRef.current) return resolvedUrlRef.current;

    const longUrl = `${window.location.origin}/shared-job/${jobId}`;

    // Only attempt the short-URL API for jobs with a UUID-shaped id
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(jobId)) {
      resolvedUrlRef.current = longUrl;
      return longUrl;
    }

    try {
      const res = await fetch('/api/share-job', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.success && data.shortUrl) {
          resolvedUrlRef.current = data.shortUrl;
          return data.shortUrl;
        }
      }
    } catch {
      // Network failure — fall back silently
    }

    // Fallback: long URL
    resolvedUrlRef.current = longUrl;
    return longUrl;
  }, [jobId]);

  const getFormattedMessage = (url: string) =>
    `Job Opportunity:\n\nRole: ${jobTitle}\nCompany: ${company}\nLocation: ${location || 'Not Specified'}\nApply Link: ${url}\n\nShared via Gohyred.`;

  const handleShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsLoading(true);
    const url = await getShareUrl();
    setIsLoading(false);

    if (navigator.share) {
      try {
        await navigator.share({ title: `${jobTitle} at ${company}`, text: getFormattedMessage(url) });
        return;
      } catch {
        // User cancelled or native share unavailable — show fallback menu
      }
    }

    setShowMenu((v) => !v);
  };

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = await getShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard permission denied */ }
  };

  const handleCopyMessage = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = await getShareUrl();
    try {
      await navigator.clipboard.writeText(getFormattedMessage(url));
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch { /* clipboard permission denied */ }
  };

  const handleWhatsApp = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = await getShareUrl();
    window.open(`https://wa.me/?text=${encodeURIComponent(getFormattedMessage(url))}`, '_blank');
  };

  const handleLinkedIn = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = await getShareUrl();
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`, '_blank');
  };

  const handleEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = await getShareUrl();
    const subject = encodeURIComponent(`Job Opportunity: ${jobTitle} at ${company}`);
    const body    = encodeURIComponent(getFormattedMessage(url));
    window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
  };

  return (
    <div className="relative">
      <button
        onClick={handleShare}
        disabled={isLoading}
        className={cn(
          'rounded-xl p-2 transition-all duration-200 flex-shrink-0 z-10 touch-auto',
          'text-muted-foreground hover:text-primary hover:bg-primary/8',
          isLoading && 'opacity-60 cursor-wait',
          className,
        )}
        aria-label="Share job"
      >
        <Share2 className="w-4 h-4" />
      </button>

      {showMenu && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setShowMenu(false)} />
          <div className="absolute right-0 top-full mt-2 z-30 w-48 rounded-xl bg-card border border-border shadow-lg p-2 space-y-1">
            <Button variant="ghost" size="sm" onClick={handleCopyLink}    className="w-full justify-start gap-2 h-9 text-xs">
              {copied    ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied    ? 'Link copied'    : 'Copy link'}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleCopyMessage} className="w-full justify-start gap-2 h-9 text-xs">
              {copiedMsg ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedMsg ? 'Message copied' : 'Copy message'}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleWhatsApp}   className="w-full justify-start gap-2 h-9 text-xs">WhatsApp</Button>
            <Button variant="ghost" size="sm" onClick={handleLinkedIn}   className="w-full justify-start gap-2 h-9 text-xs">LinkedIn</Button>
            <Button variant="ghost" size="sm" onClick={handleEmail}      className="w-full justify-start gap-2 h-9 text-xs">Email</Button>
          </div>
        </>
      )}
    </div>
  );
}
