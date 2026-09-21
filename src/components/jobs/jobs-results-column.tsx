'use client';

import React from 'react';
import { cn } from '@/lib/utils';

/**
 * Shared results-column geometry for the Jobs page.
 *
 * Company Careers and Job Portals MUST both render their toolbars, chips,
 * job cards, sponsored cards and pagination inside this wrapper so the
 * content column is pixel-identical when switching tabs — same width,
 * same gutters, same card boundaries. It is a plain block with no
 * horizontal padding, margin or width overrides of its own: the outer
 * grid column defines the geometry.
 */
export default function JobsResultsColumn({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('w-full min-w-0 space-y-3', className)} aria-label="Jobs results">
      {children}
    </div>
  );
}
