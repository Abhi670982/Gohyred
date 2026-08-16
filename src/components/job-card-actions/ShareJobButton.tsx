'use client';

import { useState } from 'react';
import { Share2, Copy, Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface ShareJobButtonProps {
  jobId: string;
  jobTitle: string;
  company: string;
  location?: string;
  className?: string;
}

export default function ShareJobButton({
  jobId,
  jobTitle,
  company,
  location,
  className
}: ShareJobButtonProps) {
  const [showMenu, setShowMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/shared-job/${jobId}`;

  const getFormattedMessage = () => {
    return `Job Opportunity:\n\nRole: ${jobTitle}\nCompany: ${company}\nLocation: ${location || 'Not Specified'}\nApply Link: ${shareUrl}\n\nShared via Gohyred.`;
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Try native share first
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${jobTitle} at ${company}`,
          text: getFormattedMessage(),
          url: shareUrl,
        });
        return;
      } catch (err) {
        // User cancelled or native share failed, fall back to menu
        console.log('Native share failed, showing menu');
      }
    }

    // Show fallback menu
    setShowMenu(!showMenu);
  };

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy link:', err);
    }
  };

  const handleCopyMessage = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    try {
      await navigator.clipboard.writeText(getFormattedMessage());
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch (err) {
      console.error('Failed to copy message:', err);
    }
  };

  const handleWhatsApp = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const text = encodeURIComponent(getFormattedMessage());
    window.open(`https://wa.me/?text=${text}`, '_blank');
  };

  const handleLinkedIn = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url = encodeURIComponent(shareUrl);
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${url}`, '_blank');
  };

  const handleEmail = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const subject = encodeURIComponent(`Job Opportunity: ${jobTitle} at ${company}`);
    const body = encodeURIComponent(getFormattedMessage());
    window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
  };

  return (
    <div className="relative">
      <button
        onClick={handleShare}
        className={cn(
          'rounded-xl p-2 transition-all duration-200 flex-shrink-0 z-10 touch-auto',
          'text-muted-foreground hover:text-primary hover:bg-primary/8',
          className
        )}
        aria-label="Share job"
      >
        <Share2 className="w-4 h-4" />
      </button>

      {showMenu && (
        <>
          <div 
            className="fixed inset-0 z-20" 
            onClick={() => setShowMenu(false)}
          />
          <div className="absolute right-0 top-full mt-2 z-30 w-48 rounded-xl bg-card border border-border shadow-lg p-2 space-y-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCopyLink}
              className="w-full justify-start gap-2 h-9 text-xs"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Link copied' : 'Copy link'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCopyMessage}
              className="w-full justify-start gap-2 h-9 text-xs"
            >
              {copiedMsg ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedMsg ? 'Message copied' : 'Copy message'}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleWhatsApp}
              className="w-full justify-start gap-2 h-9 text-xs"
            >
              WhatsApp
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLinkedIn}
              className="w-full justify-start gap-2 h-9 text-xs"
            >
              LinkedIn
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleEmail}
              className="w-full justify-start gap-2 h-9 text-xs"
            >
              Email
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
