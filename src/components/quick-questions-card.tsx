'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@clerk/nextjs';
import { X, Check, Loader2, Send, Lock } from 'lucide-react';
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

/** Campaign version key: bumping it (admin OFF → ON) makes dismissed users eligible again. */
const DISMISS_KEY_PREFIX = 'gohyred_quick_q_dismissed_v';

/** After dismissing, the card stays hidden for this long (unless a new campaign starts). */
const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface FeedbackConfig {
  enabled: boolean;
  campaignVersion: number;
}

/** Read the versioned dismissal record from localStorage. */
function readDismissal(version: number): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY_PREFIX + version);
    if (!raw) return false;
    if (raw === '1') return true; // legacy value: permanent dismiss for this version
    const { at } = JSON.parse(raw) as { at?: number };
    // Expired cooldown → treat as not dismissed
    return typeof at === 'number' && Date.now() - at < DISMISS_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/* ─── Component ─────────────────────────────────────────────────────────── */

interface QuickQuestionsCardProps {
  page: 'jobs' | 'startup-radar';
}

export default function QuickQuestionsCard({ page }: QuickQuestionsCardProps) {
  const config = PAGE_CONFIGS[page];
  // Auth gate: existing Clerk client auth state. Anonymous users render
  // nothing and never trigger the config fetch or any eligibility logic.
  const { isLoaded, isSignedIn } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [configState, setConfigState] = useState<FeedbackConfig | null>(null);
  const [open, setOpen] = useState(false);
  const [usage, setUsage] = useState('');
  const [purposes, setPurposes] = useState<string[]>([]);
  const [wish, setWish] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setMounted(true); }, []);

  // Load admin-gated feedback config once: one cached request per page visit,
  // no polling. Server cache (s-maxage=300) means most hits never touch the DB.
  useEffect(() => {
    // Signed-out (or auth not yet loaded): no config request at all.
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    fetch('/api/feedback-config')
      .then(res => res.json())
      .then(json => {
        if (!cancelled && json?.success && json.data) setConfigState(json.data as FeedbackConfig);
      })
      .catch(() => {
        // Fail closed: if config can't be loaded, don't render the card.
      });
    return () => { cancelled = true; };
  }, [isLoaded, isSignedIn]);

  // Auto-open the FULL card when the visitor becomes eligible (feature ON +
  // not dismissed within the current campaign's cooldown). One-shot: no timers
  // beyond this single 800ms delay, no polling, no extra API calls. On dismiss
  // or cooldown the card simply never opens — nothing renders (fail closed).
  useEffect(() => {
    if (!mounted || !isLoaded || !isSignedIn || !configState?.enabled) return;
    try {
      if (!readDismissal(configState.campaignVersion)) {
        const t = setTimeout(() => setOpen(true), 800);
        return () => clearTimeout(t);
      }
    } catch {
      const t = setTimeout(() => setOpen(true), 800);
      return () => clearTimeout(t);
    }
  }, [mounted, configState, isLoaded, isSignedIn]);

  // Escape to close

  const togglePurpose = useCallback((opt: string) => {
    setPurposes(prev => prev.includes(opt) ? prev.filter(p => p !== opt) : [...prev, opt]);
  }, []);

  /** Mark the current campaign as handled locally (cooldown). No API call. */
  const persistDismissal = useCallback(() => {
    try {
      const version = configState?.campaignVersion ?? 1;
      localStorage.setItem(
        DISMISS_KEY_PREFIX + version,
        JSON.stringify({ at: Date.now() })
      );
    } catch {}
  }, [configState]);

  const canSubmit = usage && purposes.length > 0 && !submitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: config.source, usageFrequency: usage, purposes, featureWish: wish }),
      });
      const data = await res.json();
      if (data.success) {
        setSubmitted(true);
        persistDismissal();
      }
      else setError(data.error || 'Failed to send feedback.');
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDismiss = useCallback(() => {
    // Persist locally only — no API request for dismissal.
    persistDismissal();
    setOpen(false);
  }, [persistDismissal]);

  const handleClose = useCallback(() => {
    handleDismiss();
    setTimeout(() => {
      setUsage(''); setPurposes([]); setWish('');
      setSubmitted(false); setError('');
    }, 200);
  }, [handleDismiss]);

  // Escape to close (panel open only)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, handleClose]);

  if (!mounted || !isLoaded || !isSignedIn || !configState?.enabled) return null;

  const widget = (
    <>
      {/* ═══ FEEDBACK CARD ═════════════════════════════════════════════════ */}
      {open && (
        <>
          {/* Mobile backdrop */}
          <div
            className="md:hidden fixed inset-0 z-[8999] bg-black/20 backdrop-blur-sm animate-fade-in"
            onClick={handleClose}
          />

          <div
            ref={panelRef}
            tabIndex={-1}
            className={cn(
              'fixed z-[9000] pointer-events-auto outline-none',
              'bg-card dark:bg-zinc-950',
              'border border-border/80 dark:border-zinc-800/80',
              'shadow-2xl rounded-2xl',
              'w-[340px] max-w-[calc(100vw-24px)]',
              // Smooth entrance: existing fade+scale utility (0.35s ease-out)
              'animate-scale-in',
              'transition-all duration-200 ease-out',
              open
                ? 'opacity-100 scale-100 translate-x-0'
                : 'opacity-0 scale-95 translate-x-2',
              // Desktop: bottom-right corner
              'md:bottom-6 md:right-6',
              // Mobile: centered bottom
              'bottom-5 right-3 left-3 md:left-auto md:w-[340px]'
            )}
          >
            <div className="flex flex-col max-h-[min(80vh,520px)]">
              {/* ── Header ─────────────────────────────────────────── */}
              <div className="px-4 pt-3.5 pb-2.5 border-b border-border/40 flex-shrink-0">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[9px] font-bold uppercase tracking-widest text-primary mb-0.5">
                      3 Quick Questions
                    </p>
                    <h3 className="text-[13px] font-bold text-foreground leading-tight">
                      Help us make Gohyred better
                    </h3>
                  </div>
                  <button
                    onClick={handleClose}
                    aria-label="Close feedback"
                    className="p-1 -mr-1 -mt-0.5 rounded-md hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer flex-shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1 leading-relaxed">
                  Short form — about 20 seconds, and completely anonymous.
                </p>
              </div>

              {/* ── Body ───────────────────────────────────────────── */}
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3.5">
                {submitted ? (
                  <div className="flex flex-col items-center justify-center py-8 space-y-2">
                    <div className="w-9 h-9 rounded-full bg-emerald-500/10 flex items-center justify-center">
                      <Check className="w-4.5 h-4.5 text-emerald-500" />
                    </div>
                    <p className="text-[13px] font-semibold text-foreground text-center">
                      {config.successMsg}
                    </p>
                    <p className="text-[10px] text-muted-foreground text-center">
                      Your response helps us improve Gohyred.
                    </p>
                    <Button variant="outline" size="sm" onClick={handleClose} className="rounded-lg text-[11px] h-7 mt-1">
                      Close
                    </Button>
                  </div>
                ) : (
                  <>
                    {/* Q1 */}
                    <div className="space-y-1.5">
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
                              'px-2.5 py-1 rounded-md text-[10px] font-medium border transition-all duration-150',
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
                    <div className="space-y-1.5">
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
                              'w-full text-left px-2.5 py-1.5 rounded-md text-[10px] font-medium border transition-all duration-150 flex items-center gap-2',
                              purposes.includes(opt)
                                ? 'bg-primary/10 text-primary border-primary/30'
                                : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
                            )}
                          >
                            <div className={cn(
                              'w-3 h-3 rounded flex-shrink-0 flex items-center justify-center transition-all duration-150 border',
                              purposes.includes(opt)
                                ? 'bg-primary border-primary'
                                : 'border-border/60'
                            )}>
                              {purposes.includes(opt) && <Check className="w-2 h-2 text-primary-foreground" />}
                            </div>
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Q3 */}
                    <div className="space-y-1.5">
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
                          'w-full px-2.5 py-1.5 rounded-md text-[10px] resize-none',
                          'bg-background/50 dark:bg-zinc-900/60',
                          'border border-border/50 dark:border-zinc-800/60',
                          'text-foreground placeholder:text-muted-foreground/50',
                          'focus:outline-none focus:ring-1 focus:ring-primary/30 focus:border-primary/30',
                          'transition-all duration-150'
                        )}
                      />
                    </div>

                    {error && <p className="text-[10px] text-red-500 font-medium">{error}</p>}
                  </>
                )}
              </div>

              {/* ── Footer ─────────────────────────────────────────── */}
              {!submitted && (
                <div className="px-4 py-2.5 border-t border-border/40 flex-shrink-0">
                  <Button
                    onClick={handleSubmit}
                    disabled={!canSubmit}
                    className={cn(
                      'w-full h-8 rounded-lg text-[11px] font-semibold gap-1.5',
                      'bg-primary text-primary-foreground',
                      'hover:opacity-90 transition-all duration-150',
                      'disabled:opacity-40 disabled:cursor-not-allowed'
                    )}
                  >
                    {submitting ? (
                      <><Loader2 className="w-3 h-3 animate-spin" />Sending...</>
                    ) : (
                      <><Send className="w-3 h-3" />Send Feedback</>
                    )}
                  </Button>
                  <div className="flex items-center justify-center gap-1 mt-1.5">
                    <Lock className="w-2.5 h-2.5 text-muted-foreground/50" />
                    <p className="text-[8px] text-muted-foreground/60">
                      Your feedback is completely anonymous.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );

  return createPortal(widget, document.body);
}
