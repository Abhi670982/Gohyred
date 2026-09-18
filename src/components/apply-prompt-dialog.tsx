'use client';

/**
 * ApplyPromptDialog — compact, premium sign-in prompt shown to
 * UNAUTHENTICATED visitors who click "Apply Now" on a shared job page.
 *
 * POSITIONING (root-cause fix)
 * ────────────────────────────
 * This must be rendered via the app's existing Radix Dialog primitives with
 * EXPLICIT viewport-fixed centering. It is portaled to `document.body`, and
 * the card itself uses `position: fixed; left:50%; top:50%` + translate, so
 * it is always centered on the CURRENT browser viewport — never in document
 * flow, never pinned to the footer or page height.
 *
 * (A previous version injected `relative` into the composite DialogContent
 * className; tailwind-merge then dropped the primitive's `fixed`, so the card
 * resolved against the full `<body>` height — invisible on mobile, near the
 * footer on desktop. We now own the full positioning string instead.)
 *
 * - Focus trap, Escape-to-close, backdrop-close, body scroll lock and
 *   aria-modal are provided by Radix.
 * - Non-blocking by design: the user can always continue straight to the real
 *   job/application link via "Go to Job Link" without creating an account.
 * - Connected users never see this — SharedJobView routes them straight to
 *   the existing apply behavior.
 */

import { useReducedMotion } from 'framer-motion';
import { X, Sparkles, ExternalLink, UserPlus } from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

interface ApplyPromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoginSignUp: () => void;
  onGoToJobLink: () => void;
}

export function ApplyPromptDialog({
  open,
  onOpenChange,
  onLoginSignUp,
  onGoToJobLink,
}: ApplyPromptDialogProps) {
  // Kill the entrance/exit animation for users who prefer reduced motion.
  const prefersReducedMotion = useReducedMotion();
  const reducedStyle = prefersReducedMotion ? { animation: 'none', transition: 'none' } : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPortal>
        {/* Subtle dark backdrop — dims but never blackens the page.
            `fixed inset-0` covers the current viewport only. */}
        <DialogOverlay
          style={reducedStyle}
          className={cn(
            'fixed inset-0 z-[99998] bg-black/55 backdrop-blur-[2px]',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0'
          )}
        />

        {/* Compact card — viewport-centered, NOT document/flow positioned */}
        <DialogPrimitive.Content
          style={reducedStyle}
          className={cn(
            'fixed left-1/2 top-1/2 z-[99999] w-[calc(100vw-2rem)] max-w-[400px]',
            '-translate-x-1/2 -translate-y-1/2 transform-gpu will-change-[transform,opacity]',
            'flex max-h-[calc(100dvh-2rem)] flex-col items-center overflow-x-hidden overflow-y-auto scrollbar-thin',
            'rounded-2xl border border-border/60 bg-white dark:bg-[#0B0F17] p-5 sm:p-6 shadow-2xl',
            'duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0',
            'data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95'
          )}
        >
          {/* Soft blue-tinted surface */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-br from-blue-50 via-white/55 to-blue-100/40 dark:from-blue-950/30 dark:via-transparent dark:to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-primary/10 blur-3xl dark:bg-primary/15"
          />

          <div className="relative flex w-full flex-col items-center">
            {/* Small Gohyred-style icon mark */}
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 shadow-inner">
              <Sparkles className="h-5 w-5 text-primary" />
            </div>

            <DialogTitle className="text-base font-bold tracking-tight sm:text-lg">
              Get more opportunities with Gohyred
            </DialogTitle>
            <DialogDescription className="mt-1.5 max-w-[300px] text-xs leading-relaxed text-muted-foreground sm:text-[13px]">
              Sign in to get personalized job updates, track your applications,
              and never miss relevant opportunities.
            </DialogDescription>

            <div className="mt-5 flex w-full flex-col gap-2.5">
              <Button
                type="button"
                size="lg"
                onClick={onLoginSignUp}
                className="h-12 w-full rounded-xl border-0 font-semibold text-white shadow-md transition-opacity hover:opacity-90 sm:h-11 gradient-brand"
              >
                <UserPlus className="mr-1.5 h-4 w-4" />
                Log In / Sign Up
              </Button>

              <Button
                type="button"
                size="lg"
                variant="outline"
                onClick={onGoToJobLink}
                className="h-12 w-full rounded-xl font-semibold text-foreground sm:h-11"
              >
                <ExternalLink className="mr-1.5 h-4 w-4" />
                Go to Job Link
              </Button>
            </div>

            <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
              Apply directly without an account.
            </p>
          </div>

          {/* Close X — ≥40px hit area */}
          <DialogClose
            aria-label="Close"
            className="absolute right-2.5 top-2.5 flex h-10 w-10 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted/80 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <X className="h-4 w-4" />
          </DialogClose>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}