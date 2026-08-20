"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useRouter } from 'next/navigation';

export function ResumePromptModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px] rounded-3xl border border-border/80 bg-card p-6 sm:p-8 shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">Upload a Resume</DialogTitle>
          <DialogDescription className="text-base">
            Please upload your resume first to use skill-based matching. We extract your skills from your resume to find the best jobs for you.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex justify-end space-x-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => router.push('/resume')}>
            Go to Resume
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
