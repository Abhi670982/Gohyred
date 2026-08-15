'use client';

import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface IsGohyredFreeModalProps {
  open: boolean;
  onClose: () => void;
}

export function IsGohyredFreeModal({ open, onClose }: IsGohyredFreeModalProps) {
  // Close on Escape key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (open) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  // Prevent body scroll when open
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-black/70 backdrop-blur-md"
            onClick={onClose}
            aria-hidden="true"
          />

          {/* Modal Container */}
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="free-modal-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className={cn(
                'relative w-full max-w-md',
                'bg-card text-card-foreground rounded-2xl border border-border shadow-2xl overflow-hidden p-6 sm:p-7'
              )}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="absolute top-4 right-4 w-8 h-8 rounded-lg bg-muted/60 hover:bg-muted flex items-center justify-center transition-colors text-muted-foreground hover:text-foreground touch-auto z-20"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>

              {/* Title & Single Explanatory Paragraph */}
              <div className="mb-6 pr-6">
                <h2
                  id="free-modal-title"
                  className="text-xl sm:text-2xl font-bold mb-3 leading-snug text-foreground"
                >
                  Is Gohyred really free?
                </h2>
                <p className="text-muted-foreground text-sm leading-relaxed">
                  Yes! We offer a generous free tier that gives you access to basic job matching, resume uploads, jobs saves upto 20. You only pay when you want to unlock advanced features like unlimited matches, Job visits: upto 200–250 job visits per day, Resume uploads: 5–7 per week, Resume analysis: 5–7 per week
                </p>
              </div>

              {/* Action / Dismiss Button */}
              <div className="mt-6 pt-2">
                <Button
                  onClick={onClose}
                  className="w-full rounded-xl font-semibold shadow-md"
                >
                  Got it
                </Button>
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}

export default IsGohyredFreeModal;
