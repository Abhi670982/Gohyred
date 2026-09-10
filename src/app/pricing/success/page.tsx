'use client';

import { useEffect, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle2, Home, LayoutDashboard, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

export default function PricingSuccessPage() {
  const [confirming, setConfirming] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [attempts, setAttempts] = useState(0);

  const MAX_ATTEMPTS = 15; // 15 × 2s = 30s max polling
  const POLL_INTERVAL = 2000; // 2 seconds

  const checkPlanStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/user-plan/status');
      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && contentType.includes("application/json")) {
        const data = await res.json();
        if (data?.status?.isPro) {
          setConfirmed(true);
          setConfirming(false);
          // Clear stale caches so UI reflects new plan
          if (typeof window !== 'undefined') {
            sessionStorage.removeItem('gohyred_user_plan_id');
            sessionStorage.removeItem('gohyred_is_pro');
            window.dispatchEvent(new Event('profile_updated'));
          }
          return true;
        }
      }
    } catch {
      // Silently retry
    }
    return false;
  }, []);

  useEffect(() => {
    let pollTimer: ReturnType<typeof setTimeout>;
    let cancelled = false;

    async function poll() {
      if (cancelled) return;
      const found = await checkPlanStatus();
      if (found || cancelled) return;

      setAttempts((prev) => {
        const next = prev + 1;
        if (next >= MAX_ATTEMPTS) {
          // Give up polling — webhook may be delayed
          setConfirming(false);
          return next;
        }
        pollTimer = setTimeout(poll, POLL_INTERVAL);
        return next;
      });
    }

    poll();
    return () => {
      cancelled = true;
      clearTimeout(pollTimer);
    };
  }, [checkPlanStatus]);

  return (
    <main className="min-h-screen bg-background relative flex items-center justify-center p-4">
      {/* Background decoration */}
      <div
        className="absolute inset-0 pointer-events-none"
        aria-hidden="true"
        style={{
          background: `
            radial-gradient(circle 500px at 50% 50%, oklch(0.62 0.17 150 / 0.08) 0%, transparent 80%)
          `,
        }}
      />

      <div className="relative z-10 max-w-md w-full text-center space-y-8">
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="flex flex-col items-center"
        >
          {/* Animated checkmark container */}
          <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center mb-6 shadow-[0_0_50px_rgba(16,185,129,0.15)]">
            {confirming ? (
              <Loader2 className="w-10 h-10 text-emerald-500 animate-spin" />
            ) : (
              <CheckCircle2 className="w-10 h-10 text-emerald-500" />
            )}
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight mb-3">
            {confirming ? 'Confirming Payment...' : confirmed ? 'Upgrade Complete!' : 'Upgrade Initiated!'}
          </h1>
          <p className="text-emerald-600 dark:text-emerald-400 font-semibold text-sm bg-emerald-500/8 border border-emerald-500/15 px-4 py-1.5 rounded-full mb-6">
            {confirming
              ? 'Waiting for payment confirmation from Dodo Payments...'
              : confirmed
                ? 'Payment completed successfully. You now have Pro access!'
                : 'Payment completed successfully.'
            }
          </p>

          <p className="text-muted-foreground text-sm leading-relaxed max-w-sm">
            {confirming
              ? 'This usually takes a few seconds. Please don\'t close this page.'
              : confirmed
                ? 'Your subscription is now active. Enjoy all Pro features!'
                : 'Your subscription activation will occur shortly after we receive payment confirmation from Dodo Payments.'
            }
          </p>
        </motion.div>

        {/* Action Buttons */}
        <motion.div
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.25, delay: 0.06 }}
          className="flex flex-col sm:flex-row gap-3 justify-center"
        >
          <Button asChild className="w-full sm:w-auto rounded-xl gradient-brand text-white border-0 shadow-md font-semibold gap-2 min-w-[160px]">
            <Link href="/dashboard" className="w-full sm:w-auto flex items-center justify-center">
              <LayoutDashboard className="w-4 h-4" />
              {confirmed ? 'Go to Dashboard' : 'Go to Dashboard'}
            </Link>
          </Button>
          <Button asChild variant="outline" className="w-full sm:w-auto rounded-xl font-semibold gap-2 min-w-[160px]">
            <Link href="/" className="w-full sm:w-auto flex items-center justify-center">
              <Home className="w-4 h-4" />
              Back to Home
            </Link>
          </Button>
        </motion.div>

        {/* Footer help note */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.12, duration: 0.2 }}
          className="text-xs text-muted-foreground pt-4"
        >
          Need help? Reach out via{' '}
          <Link href="/contact" className="text-primary hover:underline">
            Contact Us
          </Link>
        </motion.p>
      </div>
    </main>
  );
}
