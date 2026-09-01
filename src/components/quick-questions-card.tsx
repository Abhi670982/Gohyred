'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, X, Check, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/* ─── Page-specific config ──────────────────────────────────────────────── */

interface PageConfig {
  q1Label: string;
  q2Label: string;
  q2Options: string[];
  q3Label: string;
  q3Hint: string;
  successMsg: string;
  source: string;
}

const PAGE_CONFIGS: Record<string, PageConfig> = {
  jobs: {
    q1Label: 'How often do you use Gohyred?',
    q2Label: 'What brings you to Gohyred?',
    q2Options: ['Finding jobs', 'Exploring companies', 'Tracking new opportunities', 'Managing applications', 'Other'],
    q3Label: 'What would you love to see on Gohyred?',
    q3Hint: 'Anything goes — features, jobs, insights, or improvements.',
    successMsg: 'Thanks for your feedback!',
    source: 'jobs',
  },
  'startup-radar': {
    q1Label: 'How often do you use Delhi NCR Startup Radar?',
    q2Label: 'What brings you to the map?',
    q2Options: ['Exploring Delhi NCR\'s startup ecosystem', 'Looking for jobs', 'Tracking funding & new startups', 'Other'],
    q3Label: 'What would you love to see on the map?',
    q3Hint: 'Anything goes — features, data, companies, filters, insights.',
    successMsg: 'Thanks for helping us improve Startup Radar.',
    source: 'startup_radar',
  },
};

const USAGE_OPTIONS = ['First time', '2–5 times', 'Almost daily'];
const DISMISS_KEY_PREFIX = 'gohyred_quick_q_dismissed_';

/* ─── Component ─────────────────────────────────────────────────────────── */

interface QuickQuestionsCardProps {
  page: 'jobs' | 'startup-radar';
}

export default function QuickQuestionsCard({ page }: QuickQuestionsCardProps) {
  const config = PAGE_CONFIGS[page];
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false); // controls trigger tab
  const [open, setOpen] = useState(false);       // controls panel
  const [usage, setUsage] = useState('');
  const [purposes, setPurposes] = useState<string[]>([]);
  const [wish, setWish] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);

  // Mount check for portal
  useEffect(() => {
    setMounted(true);
  }, []);

  // Check sessionStorage — show trigger tab only if not dismissed this session
  useEffect(() => {
    if (!mounted) return;
    try {
      const dismissed = sessionStorage.getItem(DISMISS_KEY_PREFIX + page);
      if (!dismissed) {
        // Small delay before showing the trigger tab
        const t = setTimeout(() => setVisible(true), 600);
        return () => clearTimeout(t);
      }
    } catch {
      // sessionStorage unavailable — show anyway
      const t = setTimeout(() => setVisible(true), 600);
      return () => clearTimeout(t);
    }
  }, [mounted, page]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open]);

  // Focus trap — move focus into panel when opened
  useEffect(() => {
    if (open && panelRef.current) {
      panelRef.current.focus();
    }
  }, [open]);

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
        body: JSON.stringify({
          source: config.source,
          usageFrequency: usage,
          purposes,
          featureWish: wish,
        }),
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
    setOpen(false);
    setTimeout(() => {
      setUsage('');
      setPurposes([]);
      setWish('');
      setSubmitted(false);
      setError('');
    }, 200);
  };

  const handleDismiss = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY_PREFIX + page, '1');
    } catch { /* ignore */ }
    setVisible(false);
    setOpen(false);
  };

  if (!mounted) return null;

  const panel = (
    <>
      {/* ─── Trigger Tab ──────────────────────────────────────────── */}
      {visible && !open && (
        <button
          onClick={() => setOpen(true)}
          className={cn(
            'fixed z-[9000] cursor-pointer pointer-events-auto',
            'flex items-center gap-1.5 px-3 py-2',
            'rounded-l-xl rounded-r-none',
            'bg-background/95 dark:bg-slate-900/95 backdrop-blur-md',
            'border border-r-0 border-border/80 shadow-lg',
            'text-xs font-semibold text-foreground',
            'hover:bg-accent hover:shadow-xl transition-all duration-200',
            // Desktop: right edge, vertically centered
            'hidden md:flex md:top-1/2 md:-translate-y-1/2 md:right-0',
            // Mobile: bottom-right
            'md:hidden bottom-24 right-0'
          )}
          title="Quick Questions"
        >
          <MessageCircle className="w-3.5 h-3.5 text-primary" />
          <span className="hidden lg:inline">Quick Questions</span>
        </button>
      )}

      {/* ─── Panel (portal) ──────────────────────────────────────── */}
      {open && (
        <>
          {/* Mobile backdrop */}
          <div
            className="md:hidden fixed inset-0 z-[8999] bg-black/20 backdrop-blur-sm"
            onClick={handleClose}
          />

          <div
            ref={panelRef}
            tabIndex={-1}
            className={cn(
              'fixed z-[9000] pointer-events-auto outline-none',
              'bg-card dark:bg-zinc-950 backdrop-blur-xl',
              'border border-border/80 dark:border-zinc-800/80',
              'shadow-2xl rounded-2xl',
              'transition-all duration-200',
              open ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-2',
              // Desktop: bottom-right
              'hidden md:block md:bottom-4 md:right-4 md:w-[360px]',
              // Mobile: bottom sheet
              'md:hidden inset-x-3 bottom-3 max-h-[80vh]'
            )}
          >
            <div className="flex flex-col max-h-[80vh] md:max-h-[calc(100vh-100px)]">
              {/* Header */}
              <div className="px-4 pt-4 pb-3 border-b border-border/40 flex-shrink-0">
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-wider text-primary mb-0.5">
                      3 Quick Questions
                    </p>
                    <h3 className="text-sm font-bold text-foreground leading-tight">
                      Help us make Gohyred better
                    </h3>
                  </div>
                  <button
                    onClick={handleClose}
                    className="p-1 rounded-lg hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer flex-shrink-0"
                    aria-label="Close feedback"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  Short form — about 20 seconds, and completely anonymous.
                </p>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
                {submitted ? (
                  <div className="flex flex-col items-center justify-center py-10 space-y-2">
                    <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                      <Check className="w-5 h-5 text-emerald-500" />
                    </div>
                    <p className="text-sm font-semibold text-foreground text-center">
                      {config.successMsg}
                    </p>
                    <p className="text-[10px] text-muted-foreground text-center">
                      Your response helps us improve Gohyred.
                    </p>
                    <Button variant="outline" size="sm" onClick={handleClose} className="rounded-xl text-xs mt-1">
                      Close
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Q1 */}
                    <div className="space-y-2">
                      <p className="text-[11px] font-semibold text-foreground">
                        <span className="text-primary mr-1">1.</span>
                        {config.q1Label}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {USAGE_OPTIONS.map(opt => (
                          <button
                            key={opt}
                            onClick={() => setUsage(usage === opt ? '' : opt)}
                            className={cn(
                              'px-2.5 py-1 rounded-lg text-[10px] font-medium border transition-all',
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

                    {/* Q2 */}
                    <div className="space-y-2">
                      <div>
                        <p className="text-[11px] font-semibold text-foreground">
                          <span className="text-primary mr-1">2.</span>
                          {config.q2Label}
                        </p>
                        <p className="text-[9px] text-muted-foreground">Select all that apply</p>
                      </div>
                      <div className="space-y-1">
                        {config.q2Options.map(opt => (
                          <button
                            key={opt}
                            onClick={() => togglePurpose(opt)}
                            className={cn(
                              'w-full text-left px-2.5 py-1.5 rounded-lg text-[10px] font-medium border transition-all flex items-center gap-2',
                              purposes.includes(opt)
                                ? 'bg-primary/10 text-primary border-primary/30'
                                : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
                            )}
                          >
                            <div className={cn(
                              'w-3 h-3 rounded flex-shrink-0 flex items-center justify-center transition-all border',
                              purposes.includes(opt)
                                ? 'bg-primary border-primary'
                                : 'border-border/60'
                            )}>
                              {purposes.includes(opt) && (
                                <Check className="w-2 h-2 text-primary-foreground" />
                              )}
                            </div>
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Q3 */}
                    <div className="space-y-2">
                      <div>
                        <p className="text-[11px] font-semibold text-foreground">
                          <span className="text-primary mr-1">3.</span>
                          {config.q3Label}
                        </p>
                        <p className="text-[9px] text-muted-foreground">{config.q3Hint}</p>
                      </div>
                      <textarea
                        value={wish}
                        onChange={e => setWish(e.target.value.slice(0, 2000))}
                        placeholder="Type your answer..."
                        rows={2}
                        className={cn(
                          'w-full px-2.5 py-2 rounded-lg text-[10px] resize-none',
                          'bg-background/50 dark:bg-zinc-900/60',
                          'border border-border/50 dark:border-zinc-800/60',
                          'text-foreground placeholder:text-muted-foreground/50',
                          'focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30',
                          'transition-all'
                        )}
                      />
                    </div>

                    {error && (
                      <p className="text-[10px] text-red-500 font-medium">{error}</p>
                    )}
                  </>
                )}
              </div>

              {/* Footer */}
              {!submitted && (
                <div className="px-4 py-2.5 border-t border-border/40 flex-shrink-0">
                  <Button
                    onClick={handleSubmit}
                    disabled={!canSubmit}
                    className={cn(
                      'w-full h-8 rounded-xl text-[10px] font-semibold gap-1.5',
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
                  <p className="text-[8px] text-muted-foreground text-center mt-1.5">
                    Your feedback is completely anonymous.
                  </p>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );

  return createPortal(panel, document.body);
}
