'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useClerk } from '@clerk/nextjs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { FileText, LogIn, Sparkles } from 'lucide-react';

export type MatchMySkillsRequirementReason =
  | 'logged-out'
  | 'no-resume'
  | 'no-extracted-skills';

interface MatchMySkillsRequirementModalProps {
  isOpen: boolean;
  onClose: () => void;
  reason: MatchMySkillsRequirementReason | null;
}

export function MatchMySkillsRequirementModal({
  isOpen,
  onClose,
  reason,
}: MatchMySkillsRequirementModalProps) {
  const router = useRouter();
  const { openSignIn } = useClerk();

  if (!isOpen || !reason) return null;

  const contentMap = {
    'logged-out': {
      title: 'Upload Your Resume to Match Your Skills',
      description:
        'Please sign in and upload your resume first so we can match jobs to your profile skills.',
      primaryButtonText: 'Sign In',
      primaryAction: () => {
        onClose();
        openSignIn();
      },
      secondaryButtonText: 'Cancel',
      secondaryAction: onClose,
      icon: LogIn,
    },
    'no-resume': {
      title: "It Looks Like You Haven't Uploaded Your Resume Yet",
      description:
        'Upload your resume so we can extract your skills and find jobs that match your profile.',
      primaryButtonText: 'Upload Resume',
      primaryAction: () => {
        onClose();
        router.push('/resume');
      },
      secondaryButtonText: 'Cancel',
      secondaryAction: onClose,
      icon: FileText,
    },
    'no-extracted-skills': {
      title: "We Couldn't Find Your Skills",
      description:
        "We couldn't find enough skills in your resume to match you with jobs. Please update your resume and try again.",
      primaryButtonText: 'Update Resume',
      primaryAction: () => {
        onClose();
        router.push('/resume');
      },
      secondaryButtonText: 'Cancel',
      secondaryAction: onClose,
      icon: Sparkles,
    },
  };

  const current = contentMap[reason];
  const IconComponent = current.icon;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md rounded-2xl bg-card border border-border p-6 shadow-xl">
        <DialogHeader className="flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center text-primary">
            <IconComponent className="w-6 h-6" />
          </div>
          <DialogTitle className="text-lg font-bold text-foreground">
            {current.title}
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground leading-relaxed">
            {current.description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-4">
          <Button
            variant="outline"
            onClick={current.secondaryAction}
            className="w-full sm:w-auto rounded-xl text-xs h-10 border-border"
          >
            {current.secondaryButtonText}
          </Button>
          <Button
            onClick={current.primaryAction}
            className="w-full sm:w-auto rounded-xl text-xs h-10 gradient-brand text-white font-semibold"
          >
            {current.primaryButtonText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
