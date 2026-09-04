'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

interface CompanyLogoProps {
  /** Resolved logo URL (may be a proxied URL). null/empty → initials fallback. */
  logoUrl?: string | null;
  /** Company name — used for alt text and the initials fallback. */
  name: string;
  /** Background color behind the logo / for the initials fallback. */
  color?: string;
  /** Container size, e.g. 'w-11 h-11'. */
  sizeClass?: string;
  /** Extra classes for the container (rounded, shadow, hover…). */
  className?: string;
  /** Extra classes for the initials fallback (text size/color). */
  initialsClassName?: string;
}

/**
 * CompanyLogo — single reusable company logo renderer for the Jobs Page.
 *
 * - object-fit: contain (logos keep their aspect ratio, transparent PNGs work)
 * - on load failure → permanent initials fallback (no broken-image icon,
 *   no repeated retry — a failed image stays failed for this render)
 * - missing URL → initials fallback
 */
export default function CompanyLogo({
  logoUrl,
  name,
  color = '#6366f1',
  sizeClass = 'w-11 h-11',
  className,
  initialsClassName,
}: CompanyLogoProps) {
  const [failed, setFailed] = useState(false);

  const showImage = Boolean(logoUrl) && !failed;

  return (
    <div
      className={cn(
        'flex items-center justify-center flex-shrink-0 overflow-hidden',
        sizeClass,
        className
      )}
      style={{ backgroundColor: color }}
    >
      {showImage ? (
        <img
          src={logoUrl as string}
          alt={name}
          className="w-full h-full object-contain"
          loading="lazy"
          onError={() => setFailed(true)}
        />
      ) : (
        <span
          className={cn('font-bold text-white select-none', initialsClassName)}
        >
          {name?.trim() ? name.trim().charAt(0).toUpperCase() : '?'}
        </span>
      )}
    </div>
  );
}