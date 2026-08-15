'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Sparkles, CheckCircle2, Clock, Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { trackGAEvent } from '@/lib/analytics';

interface ProComingSoonModalProps {
  open: boolean;
  onClose: () => void;
  planName?: string | null;
}

export function ProComingSoonModal({
  open,
  onClose,
  planName = 'Pro Plan',
}: ProComingSoonModalProps) {
  const [mounted, setMounted] = useState(false);
  const [isWaitlisted, setIsWaitlisted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Close on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (open) {
      document.addEventListener('keydown', handleKey);
    }
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // Prevent body scroll and scrollbar layout shift when open
  useEffect(() => {
    if (!mounted || !open) return;

    const originalOverflow = document.body.style.overflow;
    const originalPaddingRight = document.body.style.paddingRight;

    // Measure scrollbar width to prevent page content shift
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.paddingRight = originalPaddingRight;
    };
  }, [open, mounted]);

  const handleJoinWaitlist = async () => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/pro-waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planName }),
      });
      const data = await res.json();

      if (res.status === 401 || data.code === "AUTHENTICATION_REQUIRED") {
        toast.error("Sign in required", {
          description: "Please sign in to join the Pro waitlist.",
        });
        return;
      }

      if (data.success) {
        setIsWaitlisted(true);
        if (data.alreadyJoined) {
          toast.info("You're already on the waitlist!", {
            description: "We'll notify you when Pro launches.",
          });
        } else {
          trackGAEvent('pro_waitlist_join');
          toast.success("Successfully joined the waitlist!", {
            description: "You're on the list. We'll notify you when Pro launches.",
            duration: 5000,
          });
        }
      } else {
        toast.error("Unable to join waitlist", {
          description: data.error || data.message || "Failed to join waitlist.",
        });
      }
    } catch (err) {
      console.error(err);
      toast.error("Unable to join waitlist", {
        description: "Failed to join waitlist.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleModalExitComplete = () => {
    // Safely reset state after exit animation finishes
    setIsWaitlisted(false);
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence onExitComplete={handleModalExitComplete}>
      {open && (
        <div className="relative z-[9999]">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Modal Container */}
          <div
            className="fixed inset-0 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="coming-soon-modal-title"
            onClick={onClose}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className={cn(
                'relative w-full max-w-[420px] bg-card rounded-2xl border border-border shadow-2xl overflow-hidden my-auto pointer-events-auto'
              )}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Gradient */}
              <div className="gradient-cta px-6 pt-6 pb-5 text-white text-center relative overflow-hidden flex-shrink-0">
                <div
                  className="absolute top-0 right-0 w-32 h-32 bg-white/10 rounded-full blur-2xl -translate-y-1/2 translate-x-1/2 pointer-events-none"
                  aria-hidden="true"
                />

                {/* Close Button */}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close modal"
                  className="absolute top-3.5 right-3.5 w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors z-20 touch-auto text-white"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>

                <div className="relative z-10 flex flex-col items-center">
                  <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center mb-3 shadow-sm">
                    {isWaitlisted ? (
                      <CheckCircle2 className="w-6 h-6 text-white" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-6 h-6 text-white" aria-hidden="true" />
                    )}
                  </div>

                  {/* Plan Badge */}
                  {planName && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-white text-[11px] font-semibold tracking-wide uppercase mb-2 backdrop-blur-sm border border-white/20">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {planName}
                    </span>
                  )}

                  <h2
                    id="coming-soon-modal-title"
                    className="text-xl font-bold leading-tight"
                  >
                    {isWaitlisted ? "You're on the list!" : "Pro Plans Are Coming Soon"}
                  </h2>
                </div>
              </div>

              {/* Body Content */}
              <div className="p-6 text-center space-y-4">
                {!isWaitlisted ? (
                  <>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      We're fine-tuning our Pro features to give you the ultimate job search advantage. Pro plans are launching in the upcoming weeks!
                    </p>

                    <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/15 text-xs text-foreground/90 space-y-1">
                      <p className="font-semibold flex items-center justify-center gap-1.5 text-primary">
                        <Bell className="w-3.5 h-3.5" aria-hidden="true" />
                        Want early access &amp; exclusive launch offers?
                      </p>
                      <p className="text-muted-foreground text-[11px]">
                        Join our priority waitlist to be notified first when Pro launches.
                      </p>
                    </div>

                    <div className="space-y-2 pt-2">
                      <Button
                        onClick={handleJoinWaitlist}
                        disabled={submitting}
                        className="w-full rounded-xl gradient-brand text-white border-0 font-semibold shadow-md hover:opacity-90 h-11 text-sm btn-press"
                      >
                        <Sparkles className="w-4 h-4 mr-2" aria-hidden="true" />
                        {submitting ? "Joining..." : "Join the Waitlist"}
                      </Button>

                      <Button
                        variant="ghost"
                        onClick={onClose}
                        className="w-full rounded-xl text-muted-foreground text-xs h-9"
                      >
                        Maybe Later
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="py-2 space-y-2">
                      <p className="text-sm font-medium text-foreground">
                        Thank you for your interest!
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed max-w-xs mx-auto">
                        We've registered your interest for <span className="font-semibold text-foreground">{planName || 'Pro'}</span>. We'll let you know as soon as Pro plans are available.
                      </p>
                    </div>

                    <div className="pt-2">
                      <Button
                        onClick={onClose}
                        className="w-full rounded-xl gradient-brand text-white border-0 font-semibold shadow-md hover:opacity-90 h-10 text-sm"
                      >
                        Got it, thanks!
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
