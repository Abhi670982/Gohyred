'use client';

import React from 'react';
import { UpgradeToProModal } from '@/components/modals/upgrade-to-pro-modal';
import type { PlanId } from '@/types/subscription';

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  featureName?: string;
  requiredPlan?: PlanId;
  context?: string;
}

export function UpgradeModal({
  open,
  onClose,
  title,
  subtitle,
  featureName = 'this feature',
  context,
}: UpgradeModalProps) {
  const displayTitle = title || `Unlock ${featureName}`;
  const displayDescription = subtitle || "This is a Pro feature. Upgrade to access it.";

  return (
    <UpgradeToProModal
      open={open}
      onClose={onClose}
      context={context || featureName}
      title={displayTitle}
      description={displayDescription}
    />
  );
}
