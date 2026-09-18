'use client';

/**
 * ApplyPromptDialog — compact, premium sign-in prompt shown to
 * UNAUTHENTICATED visitors who click "Apply Now" on a shared job page.
 *
 * - Reuses the app's Dialog primitive (Radix) so focus trap, Escape, backdrop
 *   click, scroll lock, aria-modal and smooth fade/zoom entrance are already
 *   handled.
 * - Non-blocking by design: the user can always continue straight to the real
 *   job/application link via "Go to Job Link" without creating an account.
 * - Connected users never see this — SharedJobView routes them straight to
 *   the existing apply behavior.
 */
import { useReducedMotion } from 'framer-motion';
import { Sparkles, ExternalLink, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
  // Disable the entrance/exit animation for users who prefer reduced motion.
  const prefersReducedMotion = useReducedMotion();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        style={prefersReducedMotion ? { animation: 'none', transition: 'none' } : undefined}
        className={cn(
          // Compact premium card — noticeably smaller than a full dialog.
          'relative overflow-hidden sm:max-w-[440px] rounded-3xl border border-border/60 shadow-2xl',
          'bg-white dark:bg-[#0B0F17]',
          // Enlarge the built-in close (X) hit area to ≥40px for touch.
          "[&>[aria-label='Close']]:h-10 [&>[aria-label='Close']]:w-10",
          "[&>[aria-label='Close']]:rounded-xl"
        )}
      >
        {/* Soft blue-tinted glass backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-blue-50 via-white/60 to-blue-100/40 dark:from-blue-950/30 dark:via-transparent dark:to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-16 w-52 h-52 rounded-full bg-primary/10 blur-3xl dark:bg-primary/15"
        />

        <div className="relative z-10 flex flex-col items-center text-center max-h-[calc(100dvh-2rem)] overflow-y-auto scrollbar-thin">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center mb-4 shadow-inner">
            <Sparkles className="w-6 h-6 text-primary" />
          </div>

          <DialogHeader className="text-center sm:text-center flex flex-col items-center">
            <DialogTitle className="text-lg sm:text-xl font-bold tracking-tight">
              Get more opportunities with Gohyred
            </DialogTitle>
            <DialogDescription className="text-xs sm:text-sm text-muted-foreground text-center mt-1.5 leading-relaxed max-w-[320px] mx-auto">
              Sign in to get personalized job updates, track your applications,
              and never miss relevant opportunities.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2.5 w-full pt-4">
            <Button
              type="button"
              size="lg"
              onClick={(e) => {
                e.stopPropagation();
                onLoginSignUp();
              }}
              className="w-full h-12 rounded-xl gradient-brand text-white border-0 font-semibold shadow-md hover:opacity-90 transition-opacity btn-press"
            >
              <UserPlus className="w-4 h-4 mr-1.5" />
              Log In / Sign Up
            </Button>

            <Button
              type="button"
              size="lg"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                onGoToJobLink();
              }}
              className="w-full h-12 rounded-xl font-semibold border-border/80 text-foreground btn-press"
            >
              <ExternalLink className="w-4 h-4 mr-1.5" />
              Go to Job Link
            </Button>

            <p className="text-[11px] text-muted-foreground pt-1 leading-relaxed">
              You can always apply directly — no account needed.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}