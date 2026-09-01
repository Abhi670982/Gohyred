'use client';

import { useState, useCallback } from 'react';
import { MessageCircle, X, Check, Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const USAGE_OPTIONS = ['First time', '2–5 times', 'Almost daily'];
const PURPOSE_OPTIONS = [
  'Exploring Delhi NCR\'s startup ecosystem',
  'Looking for jobs',
  'Tracking funding & new startups',
  'Other',
];

export default function MapFeedback() {
  const [isOpen, setIsOpen] = useState(false);
  const [usage, setUsage] = useState('');
  const [purposes, setPurposes] = useState<string[]>([]);
  const [wish, setWish] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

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
        body: JSON.stringify({ usageFrequency: usage, mapPurpose: purposes, featureWish: wish }),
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
    // Reset after close animation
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
      {/* ─── Trigger Tab ─────────────────────────────────────────────── */}
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className={cn(
            'absolute bottom-4 right-4 z-[1000]',
            'flex items-center gap-1.5 px-3 py-2 rounded-xl',
            'bg-background/90 dark:bg-slate-900/90 backdrop-blur-md',
            'border border-border/80 shadow-md',
            'text-xs font-semibold text-foreground',
            'hover:bg-accent hover:shadow-lg transition-all',
            'cursor-pointer pointer-events-auto',
            'md:bottom-4 md:right-4',
            'bottom-20 right-1/2 translate-x-1/2 lg:translate-x-0'
          )}
          title="Quick Questions"
        >
          <MessageCircle className="w-3.5 h-3.5 text-primary" />
          <span className="hidden sm:inline">Quick Questions</span>
        </button>
      )}

      {/* ─── Feedback Panel ──────────────────────────────────────────── */}
      {isOpen && (
        <div
          className={cn(
            'absolute z-[2000] pointer-events-auto',
            'bg-card/98 dark:bg-zinc-950/98 backdrop-blur-xl',
            'border border-border/80 dark:border-zinc-800/80',
            'shadow-2xl rounded-2xl',
            'transition-all animate-in fade-in zoom-in-95 duration-150',
            // Desktop: floating panel on the right
            'hidden md:block md:top-4 md:right-4 md:w-[380px] md:max-h-[calc(100%-32px)]',
            // Mobile: bottom sheet
            'md:hidden inset-x-3 bottom-3 max-h-[80vh]'
          )}
        >
          <div className="flex flex-col max-h-[80vh] md:max-h-[calc(100vh-120px)]">
            {/* Header */}
            <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-border/40 flex-shrink-0">
              <div>
                <h3 className="text-sm font-bold text-foreground">3 Quick Questions</h3>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  Short form — about 20 seconds, and completely anonymous.
                </p>
              </div>
              <button
                onClick={handleClose}
                className="p-1.5 rounded-lg hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {submitted ? (
                /* ─── Success State ──────────────────────────────────── */
                <div className="flex flex-col items-center justify-center py-10 space-y-3">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                    <Check className="w-5 h-5 text-emerald-500" />
                  </div>
                  <p className="text-sm font-semibold text-foreground text-center">
                    Thanks for helping us improve Startup Radar.
                  </p>
                  <Button variant="outline" size="sm" onClick={handleClose} className="rounded-xl text-xs">
                    Close
                  </Button>
                </div>
              ) : (
                <>
                  {/* ─── Q1: Usage Frequency ──────────────────────────── */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-foreground">
                      How often do you use Delhi NCR Startup Radar?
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

                  {/* ─── Q2: Map Purpose ─────────────────────────────── */}
                  <div className="space-y-2">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        What brings you to the map?
                      </p>
                      <p className="text-[10px] text-muted-foreground">Select all that apply</p>
                    </div>
                    <div className="space-y-1.5">
                      {PURPOSE_OPTIONS.map(opt => (
                        <button
                          key={opt}
                          onClick={() => togglePurpose(opt)}
                          className={cn(
                            'w-full text-left px-3 py-2 rounded-lg text-[11px] font-medium border transition-all flex items-center gap-2',
                            purposes.includes(opt)
                              ? 'bg-primary/10 text-primary border-primary/30'
                              : 'border-border/50 bg-background/50 dark:bg-zinc-900/60 dark:border-zinc-800/60 text-muted-foreground hover:border-border hover:text-foreground'
                          )}
                        >
                          <div className={cn(
                            'w-3.5 h-3.5 rounded border flex-shrink-0 flex items-center justify-center transition-all',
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

                  {/* ─── Q3: Feature Wish ────────────────────────────── */}
                  <div className="space-y-2">
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        What would you love to see on the map?
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        Anything goes — features, data, companies, filters, insights.
                      </p>
                    </div>
                    <textarea
                      value={wish}
                      onChange={e => setWish(e.target.value.slice(0, 2000))}
                      placeholder="Type your answer..."
                      rows={3}
                      className={cn(
                        'w-full px-3 py-2 rounded-lg text-[11px] resize-none',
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
      )}
    </>
  );
}
