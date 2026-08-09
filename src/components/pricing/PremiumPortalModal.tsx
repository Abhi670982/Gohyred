'use client';

import React, { useEffect } from 'react';
import { UpgradeToProModal } from '@/components/modals/upgrade-to-pro-modal';
import { trackMonetizationEvent } from '@/lib/analytics';

interface PremiumPortalModalProps {
  open: boolean;
  onClose: () => void;
  portalName?: string;
}

export function PremiumPortalModal({ open, onClose, portalName }: PremiumPortalModalProps) {
  useEffect(() => {
    if (open) {
      trackMonetizationEvent('Premium Modal Opened', { portal: portalName });
    }
  }, [open, portalName]);

  return (
    <UpgradeToProModal
      open={open}
      onClose={onClose}
      context={portalName || 'job-portal'}
      portalName={portalName}
      title={portalName ? `Unlock ${portalName} Jobs` : 'Unlock Premium Job Portals'}
      description={`Upgrade to Gohyred Pro to access exclusive job opportunities from ${portalName || "India's leading job platforms"}.`}
    />
  );
}
