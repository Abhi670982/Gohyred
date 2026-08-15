'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { X, Sparkles, Check, Brain } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useState, useEffect } from 'react';
import { ProComingSoonModal } from '@/components/pricing/ProComingSoonModal';

interface PremiumAccessModalProps {
  open: boolean;
  onClose: () => void;
}

export function PremiumAccessModal({ open, onClose }: PremiumAccessModalProps) {
  const [comingSoonOpen, setComingSoonOpen] = useState(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    if (open) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  return (
    <>
      <AnimatePresence>
        {open && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
              onClick={onClose}
            />

            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6" role="dialog" aria-modal="true">
              <motion.div
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                className="relative w-full max-w-lg bg-card rounded-2xl border border-border shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="gradient-cta p-6 text-white text-center relative overflow-hidden">
                  <div className="absolute inset-0 overflow-hidden">
                    <div className="absolute top-0 right-0 w-40 h-40 bg-white/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/4" />
                    <div className="absolute bottom-0 left-0 w-32 h-32 bg-white/5 rounded-full blur-2xl translate-y-1/2 -translate-x-1/4" />
                  </div>
                  <div className="relative z-10">
                    <motion.div
                      initial={{ scale: 0.5, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ delay: 0.15, type: 'spring', stiffness: 300 }}
                      className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-3"
                    >
                      <Brain className="w-7 h-7 text-white" />
                    </motion.div>
                    <h2 className="text-xl font-bold mb-1">Unlock the Full Power of AI Resume Analysis</h2>
                    <p className="text-white/85 text-xs max-w-sm mx-auto leading-relaxed">
                      Upgrade to Pro to unlock deep AI resume reviews, target job description matching, ATS scoring, and actionable bullet rewrites.
                    </p>
                  </div>
                </div>

                {/* Close */}
                <button
                  type="button"
                  onClick={onClose}
                  className="absolute top-4 right-4 w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors z-20 touch-auto"
                  aria-label="Close"
                >
                  <X className="w-4 h-4 text-white" />
                </button>

                {/* Benefits */}
                <div className="p-6">
                  <div className="rounded-xl border border-primary/25 bg-gradient-to-br from-primary/8 via-primary/4 to-transparent p-4 mb-6">
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-5 h-5 rounded-full gradient-brand flex items-center justify-center">
                        <Sparkles className="w-3 h-3 text-white" />
                      </div>
                      <span className="text-xs font-bold text-primary uppercase tracking-wider">Included with Pro</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>Unlimited AI Resume Analysis</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>Target Job Description Matching</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>ATS Score & Recruiter Pass Insights</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>STAR Bullet Point Rewriter</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>Keyword Gap & Skills Analysis</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                        <span>Seniority & Career Benchmark</span>
                      </div>
                    </div>
                  </div>

                  {/* Price */}
                  <div className="text-center mb-5">
                    <div className="flex items-end justify-center gap-1">
                      <span className="text-3xl font-extrabold">₹117</span>
                      <span className="text-muted-foreground mb-1">/month</span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">or ₹1,179/year · Cancel anytime</p>
                  </div>

                  {/* CTAs */}
                  <div className="space-y-3">
                    <Button
                      onClick={() => {
                        onClose();
                        setComingSoonOpen(true);
                      }}
                      className="w-full rounded-xl gradient-brand text-white border-0 font-semibold shadow-md hover:opacity-90 h-11"
                      id="analyzer-upgrade-cta"
                    >
                      <Sparkles className="w-4 h-4 mr-2" />
                      Upgrade to Pro Now
                    </Button>
                  </div>
                </div>

              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>

      <ProComingSoonModal
        open={comingSoonOpen}
        onClose={() => setComingSoonOpen(false)}
        planName="Pro"
      />
    </>
  );
}

