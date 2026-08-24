'use client';

import { useState, useMemo } from 'react';
import { Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Extract a domain from a website URL or domain string.
 */
function extractDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  try {
    if (!input.includes('/') && !input.startsWith('http')) {
      return input.toLowerCase().replace(/^www\./, '');
    }
    const url = new URL(input.startsWith('http') ? input : `https://${input}`);
    return url.hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Build a Clearbit logo URL from a domain.
 */
export function getClearbitLogoUrl(
  domain: string | null | undefined,
  website: string | null | undefined,
): string | null {
  const d = domain || extractDomain(website);
  if (!d) return null;
  return `https://logo.clearbit.com/${d}`;
}

/**
 * Extract 1-2 character initials from a company name.
 * "UST" -> "U", "Level AI" -> "LA", "Milliman" -> "M"
 */
function getInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

/**
 * Generate a consistent color from a company name for the initials background.
 * Uses a simple hash to pick from GoHyred's blue/indigo palette.
 */
function getInitialsColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const colors = [
    'bg-indigo-500/20 text-indigo-400',
    'bg-blue-500/20 text-blue-400',
    'bg-violet-500/20 text-violet-400',
    'bg-primary/20 text-primary',
    'bg-sky-500/20 text-sky-400',
    'bg-cyan-500/20 text-cyan-400',
  ];
  return colors[Math.abs(hash) % colors.length];
}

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

/**
 * StartupLogo: Displays a startup logo with Clearbit fallback,
 * broken-image handling, and premium initials fallback.
 *
 * Priority:
 * 1. Explicit logoUrl prop
 * 2. Clearbit logo from domain/website
 * 3. Initials avatar (e.g. "UST" -> "U", "Level AI" -> "LA")
 * 4. Building2 icon (final fallback)
 */
export default function StartupLogo({
  logoUrl,
  domain,
  website,
  name,
  className,
  iconClassName,
  size = 'md',
}: StartupLogoProps) {
  const [imgError, setImgError] = useState(false);

  const resolvedUrl = useMemo(() => {
    if (imgError) return null;
    if (logoUrl) return logoUrl;
    return getClearbitLogoUrl(domain, website);
  }, [logoUrl, domain, website, imgError]);

  const sizeClass = SIZE_CLASSES[size];
  const initialsSizeClass = INITIALS_SIZE_CLASSES[size];
  const initials = useMemo(() => getInitials(name), [name]);
  const initialsColor = useMemo(() => getInitialsColor(name), [name]);

  // No URL available or image failed — show initials
  if (!resolvedUrl) {
    return (
      <div className={cn(sizeClass, 'rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden', className)}>
        <span className={cn('font-bold', initialsSizeClass, initialsColor)}>{initials}</span>
      </div>
    );
  }

  return (
    <div className={cn(sizeClass, 'rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden relative', className)}>
      <img
        src={resolvedUrl}
        alt={name}
        className="w-full h-full object-cover"
        onError={() => setImgError(true)}
        loading="lazy"
      />
      {/* Show initials behind image in case of load failure (prevents flash) */}
      <span className={cn('absolute inset-0 flex items-center justify-center font-bold opacity-0', initialsSizeClass, initialsColor)} aria-hidden>
        {initials}
      </span>
    </div>
  );
}
