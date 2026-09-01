'use client';

import { useState, useCallback, useEffect } from 'react';
import { MessageCircle, X, Check, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const USAGE_OPTIONS = ['First time', '2–5 times', 'Almost daily'];
const PURPOSE_OPTIONS = [
  'Finding jobs',
  'Exploring companies',
  'Tracking new opportunities',
  'Managing applications',
  'Other',
];

interface QuickQuestionsFeedbackProps {
  source?: string;
}

export default function QuickQuestionsFeedback({ source = 'jobs' }: QuickQuestionsFeedbackProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [usage, setUsage] = useState('');
  const [purposes, setPurposes] = useState<string[]>([]);
  const [wish, setWish] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen]);

  const togglePurpose = useCallback((opt: string) => {
    setPurposes(prev =>
      prev.includes(opt) ? prev.filter(p => p !== opt) : [...prev, opt]
    );
  }, []);

  const canSubmit = usage && purposes.length > 0 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, usageFrequency: usage, purposes, featureWish: wish }),
      });
      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
      } else {
        setError(data.error || 'Failed to send feedback.');
      }
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setIsOpen(false);
    setTimeout(() => {
      setUsage('');
      setPurposes([]);
      setWish('');
      setSubmitted(false);
      setError('');
    }, 200);
  };

  return (
    <>
      {/* ─── Trigger Tab (right edge) ─────────────────────────────── */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className={cn(
            'fixed z-[1000] cursor-pointer pointer-events-auto',
            'flex items-center gap-1.5 px-3 py-2 rounded-l-xl',
            'bg-background/90 dark:bg-slate-900/90 backdrop-blur-md',
            'border border-r-0 border-border/80 shadow-md',
            'text-xs font-semibold text-foreground',
            'hover:bg-accent hover:shadow-lg transition-all',
            // Desktop: right edge, vertically centered
            'hidden md:flex md:top-1/2 md:-translate-y-1/2 md:right-0',
            // Mobile: bottom-right corner
            'md:hidden bottom-24 right-0 rounded-l-xl rounded-r-none'
          )}
          title="Quick Questions"
        >
          <MessageCircle className="w-3.5 h-3.5 text-primary" />
          <span className="hidden lg:inline">Quick Questions</span>
        </button>
      )}

      {/* ─── Feedback Panel ──────────────────────────────────────── */}
      {isOpen && (
        <>
          {/* Backdrop (mobile only) */}
          <div
            className="md:hidden fixed inset-0 z-[1999] bg-black/20 backdrop-blur-sm"
            onClick={handleClose}
          />

          <div
            className={cn(
              'fixed z-[2000] pointer-events-auto',
              'bg-card/98 dark:bg-zinc-950/98 backdrop-blur-xl',
              'border border-border/80 dark:border-zinc-800/80',
              'shadow-2xl rounded-2xl',
              'transition-all animate-in fade-in zoom-in-95 duration-150',
              // Desktop: right edge panel
              'hidden md:block md:top-1/2 md:-translate-y-1/2 md:right-4 md:w-[400px]',
              // Mobile: bottom sheet
              'md:hidden inset-x-3 bottom-3 max-h-[85vh] rounded-2xl'
            )}
          >
            <div className="flex flex-col max-h-[85vh] md:max-h-[calc(100vh-80px)]">
              {/* Header */}
              <div className="px-5 pt-5 pb-4 border-b border-border/40 flex-shrink-0">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-primary mb-1">
                      3 Quick Questions
                    </p>
                    <h3 className="text-base font-bold text-foreground leading-tight">
                      Help us make Gohyred better
                    </h3>
                  </div>
                  <button
                    onClick={handleClose}
                    className="p-1.5 rounded-lg hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer flex-shrink-0"
                    aria-label="Close feedback"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Short form — about 20 seconds, and completely anonymous.
                </p>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                {submitted ? (
                  /* ─── Success State ──────────────────────────────── */
                  <div className="flex flex-col items-center justify-center py-12 space-y-3">
                    <div className="w-11 h-11 rounded-full bg-emerald-500/10 flex items-center justify-center">
                      <Check className="w-5 h-5 text-emerald-500" />
                    </div>
                    <p className="text-sm font-semibold text-foreground text-center">
                      Thanks for your feedback!
                    </p>
                    <p className="text-[11px] text-muted-foreground text-center">
                      Your response helps us improve Gohyred.
                    </p>
                    <Button variant="outline" size="sm" onClick={handleClose} className="rounded-xl text-xs mt-2">
                      Close
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* ─── Q1: Usage Frequency ──────────────────── */}
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-foreground">
                        <span className="text-primary mr-1">1.</span>
                        How often do you use Gohyred?
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {USAGE_OPTIONS.map(opt => (
                          <button
                            key={opt}
                            onClick={() => setUsage(usage === opt ? '' : opt)}
                            className={cn(
                              'px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-all',
                              usage === opt
                                ? 'bg-primary/10 text-primary border-primary/30 shadow-xs'
                                : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
                            )}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* ─── Q2: Map Purpose ─────────────────────── */}
                    <div className="space-y-2.5">
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          <span className="text-primary mr-1">2.</span>
                          What brings you to Gohyred?
                        </p>
                        <p className="text-[10px] text-muted-foreground">Select all that apply</p>
                      </div>
                      <div className="space-y-1.5">
                        {PURPOSE_OPTIONS.map(opt => (
                          <button
                            key={opt}
                            onClick={() => togglePurpose(opt)}
                            className={cn(
                              'w-full text-left px-3 py-2 rounded-lg text-[11px] font-medium border transition-all flex items-center gap-2.5',
                              purposes.includes(opt)
                                ? 'bg-primary/10 text-primary border-primary/30'
                                : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
                            )}
                          >
                            <div className={cn(
                              'w-3.5 h-3.5 rounded flex-shrink-0 flex items-center justify-center transition-all border',
                              purposes.includes(opt)
                                ? 'bg-primary border-primary'
                                : 'border-border/60'
                            )}>
                              {purposes.includes(opt) && (
                                <Check className="w-2.5 h-2.5 text-primary-foreground" />
                              )}
                            </div>
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* ─── Q3: Feature Wish ────────────────────── */}
                    <div className="space-y-2.5">
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          <span className="text-primary mr-1">3.</span>
                          What would you love to see on Gohyred?
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          Anything goes — features, jobs, insights, or improvements.
                        </p>
                      </div>
                      <textarea
                        value={wish}
                        onChange={e => setWish(e.target.value.slice(0, 2000))}
                        placeholder="Type your answer..."
                        rows={3}
                        className={cn(
                          'w-full px-3 py-2.5 rounded-lg text-[11px] resize-none',
                          'bg-background/50 dark:bg-zinc-900/60',
                          'border border-border/50 dark:border-zinc-800/60',
                          'text-foreground placeholder:text-muted-foreground/50',
                          'focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30',
                          'transition-all'
                        )}
                      />
                    </div>

                    {/* Error */}
                    {error && (
                      <p className="text-[11px] text-red-500 font-medium">{error}</p>
                    )}
                  </>
                )}
              </div>

              {/* Footer — Submit */}
              {!submitted && (
                <div className="px-5 py-3 border-t border-border/40 flex-shrink-0">
                  <Button
                    onClick={handleSubmit}
                    disabled={!canSubmit}
                    className={cn(
                      'w-full h-9 rounded-xl text-xs font-semibold gap-1.5',
                      'bg-primary text-primary-foreground',
                      'hover:opacity-90 transition-all',
                      'disabled:opacity-50 disabled:cursor-not-allowed'
                    )}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Sending...
                      </>
                    ) : (
                      <>
                        <Send className="w-3 h-3" />
                        Send Feedback
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
