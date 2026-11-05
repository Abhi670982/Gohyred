'use client';

import React from 'react';
import { Lock, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from 'next/navigation';

interface AuthRequiredModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  redirectUrl?: string;
  /** Optional custom title. Defaults to "Login Required". */
  title?: string;
  /** Optional custom description. Defaults to the standard sign-in prompt. */
  description?: string;
}

export function AuthRequiredModal({
  open,
  onOpenChange,
  redirectUrl,
  title = 'Login Required',
  description = 'You are not logged in or signed up yet. Please log in or sign up first to continue.',
}: AuthRequiredModalProps) {
  const router = useRouter();

  const currentPath = typeof window !== 'undefined'
    ? window.location.pathname + window.location.search
    : '/jobs';
  
  const targetRedirect = redirectUrl || currentPath;

  const signUpHref = `/sign-up?redirect_url=${encodeURIComponent(targetRedirect)}`;
  const signInHref = `/sign-in?redirect_url=${encodeURIComponent(targetRedirect)}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        className="sm:max-w-[420px] rounded-3xl border border-border/80 bg-card p-6 sm:p-8 shadow-2xl"
      >
        <DialogHeader className="text-center sm:text-center flex flex-col items-center">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary mb-3 shadow-inner">
            <Lock className="w-7 h-7" />
          </div>
          <DialogTitle className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
            {title}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-muted-foreground text-center mt-2 leading-relaxed max-w-xs mx-auto">
            {description}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row items-center gap-3 pt-4 w-full">
          <Button
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onOpenChange(false);
              router.push(signInHref);
            }}
            className="w-full sm:flex-1 rounded-2xl font-semibold h-11 border-border/80 hover:bg-accent text-xs sm:text-sm btn-press"
          >
            Log In
          </Button>

          <Button
            onClick={(e) => {
              e.stopPropagation();
              onOpenChange(false);
              router.push(signUpHref);
            }}
            className="w-full sm:flex-1 rounded-2xl gradient-brand text-white font-semibold h-11 shadow-md transition-all hover:opacity-95 text-xs sm:text-sm border-0 btn-press"
          >
            <UserPlus className="w-4 h-4 mr-1.5" />
            Sign Up
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
