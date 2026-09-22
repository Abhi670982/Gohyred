'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface AuthRequiredCardProps {
  title?: string;
  description?: string;
  badge?: React.ReactNode;
  redirectUrl?: string;
  onClose?: () => void;
}

export function AuthRequiredCard({
  title = "Welcome to your personal dashboard",
  description = "Sign in to see your saved jobs, application activity, daily usage, and tailored recommendations.",
  badge,
  redirectUrl,
  onClose,
}: AuthRequiredCardProps) {
  const router = useRouter();

  const currentPath = typeof window !== 'undefined'
    ? window.location.pathname + window.location.search
    : '/';

  const targetRedirect = redirectUrl || currentPath;

  return (
    <div className="relative w-full max-w-[340px] card-premium rounded-2xl p-4 sm:p-5 text-center shadow-xl border-border/80">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3.5 right-3.5 w-7 h-7 rounded-full flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/80 dark:hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 cursor-pointer"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      <div className="w-9 h-9 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mx-auto mb-3 shadow-inner">
        <Lock className="w-4 h-4" />
      </div>
      {badge && <div className="flex justify-center mb-3">{badge}</div>}
      <h2
        className="text-base sm:text-lg font-bold tracking-tight mb-1"
        style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
      >
        {title}
      </h2>
      <p className="text-xs text-muted-foreground leading-relaxed max-w-[280px] mx-auto mb-4">
        {description}
      </p>
      <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
        <Button
          variant="outline"
          onClick={() => router.push(`/sign-in?redirect_url=${encodeURIComponent(targetRedirect)}`)}
          className="w-full sm:flex-1 rounded-lg font-semibold h-9 border-border/80 hover:bg-accent text-[13px]"
        >
          Sign In
        </Button>
        <Button
          onClick={() => router.push(`/sign-up?redirect_url=${encodeURIComponent(targetRedirect)}`)}
          className="w-full sm:flex-1 rounded-lg gradient-brand text-white font-semibold h-9 shadow-sm hover:opacity-95 border-0 text-[13px]"
        >
          Create Account
        </Button>
      </div>
      <Link
        href="/jobs"
        className="inline-flex items-center gap-1.5 mt-3 text-[11px] text-muted-foreground hover:text-primary transition-colors"
      >
        Browse public jobs instead
      </Link>
    </div>
  );
}

export function AuthRequiredModal({
  isOpen,
  onClose,
  title,
  description,
  badge,
  redirectUrl,
}: {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  badge?: React.ReactNode;
  redirectUrl?: string;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-[340px]">
        <AuthRequiredCard
          title={title}
          description={description}
          badge={badge}
          redirectUrl={redirectUrl}
          onClose={onClose}
        />
      </div>
    </div>
  );
}

interface AuthRequiredViewProps {
  title: string;
  description: string;
  badge?: React.ReactNode;
  /** Blurred, non-sensitive placeholder shell rendered behind the login card. */
  children?: React.ReactNode;
  redirectUrl?: string;
  onDismiss?: () => void;
}

export function AuthRequiredView({
  title,
  description,
  badge,
  children,
  redirectUrl,
  onDismiss,
}: AuthRequiredViewProps) {
  const [isDismissed, setIsDismissed] = useState(false);

  if (isDismissed) {
    return <div className="relative w-full min-h-full">{children}</div>;
  }

  const handleClose = () => {
    setIsDismissed(true);
    onDismiss?.();
  };

  return (
    <div className="relative w-full min-h-full">
      {/* Real blur layer — safe static preview only. scale-[1.03] prevents
          edge-sharpening artifacts where the blur meets the clip. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 overflow-hidden select-none pointer-events-none blur-[20px] scale-[1.03]"
      >
        {children}
      </div>

      {/* Subtle locked-state overlay — content stays recognizable */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-sky-100/30 via-background/15 to-background/35 dark:from-slate-950/40 dark:via-black/25 dark:to-black/45"
      />

      {/* Sharp compact centered login card — centered within the main content area */}
      <div className="absolute inset-0 flex items-center justify-center p-4 z-10">
        <AuthRequiredCard
          title={title}
          description={description}
          badge={badge}
          redirectUrl={redirectUrl}
          onClose={handleClose}
        />
      </div>
    </div>
  );
}