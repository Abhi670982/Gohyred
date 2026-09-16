'use client';

import { useState, useMemo, useEffect } from 'react';
import { cn } from '@/lib/utils';
import {
  getStartupLogoCandidateUrls,
  getInitials,
  getInitialsScheme
} from '@/lib/startup-radar/logo-resolver';

interface StartupLogoProps {
  logoUrl?: string | null;
  domain?: string | null;
  website?: string | null;
  name: string;
  className?: string;
  iconClassName?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES = {
  sm: 'w-7 h-7',
  md: 'w-9 h-9',
  lg: 'w-11 h-11',
  xl: 'w-20 h-20',
} as const;

const INITIALS_SIZE_CLASSES = {
  sm: 'text-[10px]',
  md: 'text-xs',
  lg: 'text-sm',
  xl: 'text-2xl',
} as const;

const PADDING_CLASSES = {
  sm: 'p-1',
  md: 'p-1.5',
  lg: 'p-1.5',
  xl: 'p-3',
} as const;

/**
 * StartupLogo: Displays a startup logo with deterministic waterfall priority:
 * 1. startup.logoUrl
 * 2. Primary logo provider (Logo.dev if configured)
 * 3. Google high-res Favicon (128px)
 * 4. DuckDuckGo Favicon
 * 5. Unavatar
 * 6. Generated initials avatar fallback
 */
export default function StartupLogo({
  logoUrl,
  domain,
  website,
  name,
  className,
  size = 'md',
}: StartupLogoProps) {
  const [candidateIdx, setCandidateIdx] = useState(0);

  const candidates = useMemo(() => {
    return getStartupLogoCandidateUrls({ name, logoUrl, domain, website });
  }, [name, logoUrl, domain, website]);

  // Reset candidate index if candidates change
  useEffect(() => {
    setCandidateIdx(0);
  }, [candidates]);

  const activeUrl = candidateIdx < candidates.length ? candidates[candidateIdx] : null;

  const sizeClass = SIZE_CLASSES[size];
  const paddingClass = PADDING_CLASSES[size];
  const initialsSizeClass = INITIALS_SIZE_CLASSES[size];
  const initials = useMemo(() => getInitials(name), [name]);
  const scheme = useMemo(() => getInitialsScheme(name), [name]);

  const handleImgError = () => {
    setCandidateIdx((prev) => prev + 1);
  };

  const handleImgLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    // Google Favicon (with sz=128) returns a 16x16 generic globe placeholder when no real favicon exists.
    // DuckDuckGo also returns a 16x16 generic placeholder when it has no favicon.
    // If a provider returned this generic placeholder, reject it and advance to the next fallback candidate.
    if (
      activeUrl &&
      (activeUrl.includes('google.com/s2/favicons') || activeUrl.includes('duckduckgo.com/ip3')) &&
      img.naturalWidth <= 16 &&
      img.naturalHeight <= 16
    ) {
      setCandidateIdx((prev) => prev + 1);
    }
  };

  // No URL available or all candidates failed — show initials
  if (!activeUrl) {
    return (
      <div
        className={cn(
          sizeClass,
          'rounded-2xl border flex items-center justify-center flex-shrink-0 select-none shadow-xs transition-colors',
          className
        )}
        style={{ background: scheme.bg, borderColor: scheme.border || 'transparent' }}
      >
        <span className={cn('font-bold tracking-wider leading-none', initialsSizeClass)} style={{ color: scheme.color }}>
          {initials}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        sizeClass,
        paddingClass,
        'rounded-2xl border border-border/40 bg-white flex items-center justify-center flex-shrink-0 overflow-hidden relative shadow-xs',
        className
      )}
    >
      <img
        key={activeUrl}
        src={activeUrl}
        alt={name}
        className="max-w-full max-h-full w-auto h-auto object-contain block m-auto"
        onLoad={handleImgLoad}
        onError={handleImgError}
        loading="lazy"
      />
      {/* Show initials behind image in case of load failure (prevents flash) */}
      <span
        className={cn(
          'absolute inset-0 flex items-center justify-center font-bold tracking-wider opacity-0 leading-none',
          initialsSizeClass
        )}
        style={{ color: scheme.color }}
        aria-hidden
      >
        {initials}
      </span>
    </div>
  );
}
