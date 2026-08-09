'use client';

import React from 'react';
import { UpgradeToProModal } from '@/components/modals/upgrade-to-pro-modal';

interface PremiumAccessModalProps {
  open: boolean;
  onClose: () => void;
}

export function PremiumAccessModal({ open, onClose }: PremiumAccessModalProps) {
  return (
    <UpgradeToProModal
      open={open}
      onClose={onClose}
      context="ai-resume"
      title="Resume Analysis Limit Reached"
      description="Free users can analyze up to 2 resumes per day. Upgrade to Gohyred Pro for unlimited AI Resume Analysis."
    />
  );
}
