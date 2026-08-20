'use client';

import React from 'react';
import { AlertTriangle, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ApplyResumeWarningModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmApply: () => void;
  onUploadResume: () => void;
}

export function ApplyResumeWarningModal({
  open,
  onClose,
  onConfirmApply,
  onUploadResume,
}: ApplyResumeWarningModalProps) {
  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        onClick={(e) => e.stopPropagation()}
        className="w-[calc(100%-2rem)] sm:max-w-[440px] bg-card border border-border/80 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-6 overflow-hidden"
      >
        {/* Top subtle glow */}
        <div className="absolute -top-16 -right-16 w-36 h-36 bg-amber-500/10 rounded-full blur-2xl pointer-events-none" />

        <DialogHeader className="flex flex-col items-center text-center space-y-3 pt-1">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-sm mb-1">
            <AlertTriangle className="w-7 h-7 text-amber-600 dark:text-amber-400" />
          </div>

          <DialogTitle className="text-base sm:text-lg font-bold text-foreground leading-snug text-center max-w-xs">
            The job you&apos;re trying to apply for may not be according to your skills.
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground text-center leading-relaxed max-w-xs">
            Upload your resume so our AI can evaluate role compatibility and recommend jobs matching your exact qualifications.
          </DialogDescription>
        </DialogHeader>

        {/* Actions */}
        <div className="flex flex-col sm:flex-row items-center gap-3 pt-2 w-full">
          <Button
            type="button"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              onConfirmApply();
            }}
            className="w-full sm:w-1/2 rounded-xl text-xs font-semibold h-11 border-border/80 hover:bg-accent hover:text-foreground transition-all"
          >
            Apply
          </Button>

          <Button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              onUploadResume();
            }}
            className="w-full sm:w-1/2 rounded-xl text-xs font-semibold h-11 gradient-brand text-white border-0 shadow-md hover:opacity-95 transition-all flex items-center justify-center gap-1.5 btn-press"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Resume
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
