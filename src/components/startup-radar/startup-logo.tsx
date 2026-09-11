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
interface InitialsScheme {
  container: string;
  text: string;
}

function getInitialsScheme(name: string): InitialsScheme {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  const schemes: InitialsScheme[] = [
    {
      container: 'bg-indigo-50/80 dark:bg-indigo-950/40 border-indigo-200/80 dark:border-indigo-800/50',
      text: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      container: 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-200/80 dark:border-blue-800/50',
      text: 'text-blue-600 dark:text-blue-400',
    },
    {
      container: 'bg-violet-50/80 dark:bg-violet-950/40 border-violet-200/80 dark:border-violet-800/50',
      text: 'text-violet-600 dark:text-violet-400',
    },
    {
      container: 'bg-sky-50/80 dark:bg-sky-950/40 border-sky-200/80 dark:border-sky-800/50',
      text: 'text-sky-600 dark:text-sky-400',
    },
    {
      container: 'bg-cyan-50/80 dark:bg-cyan-950/40 border-cyan-200/80 dark:border-cyan-800/50',
      text: 'text-cyan-600 dark:text-cyan-400',
    },
    {
      container: 'bg-emerald-50/80 dark:bg-emerald-950/40 border-emerald-200/80 dark:border-emerald-800/50',
      text: 'text-emerald-600 dark:text-emerald-400',
    },
  ];
  return schemes[Math.abs(hash) % schemes.length];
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
  const scheme = useMemo(() => getInitialsScheme(name), [name]);

  // No URL available or image failed — show initials
  if (!resolvedUrl) {
    return (
      <div
        className={cn(
          sizeClass,
          'rounded-2xl border flex items-center justify-center flex-shrink-0 select-none shadow-xs transition-colors',
          scheme.container,
          className
        )}
      >
        <span className={cn('font-bold tracking-wider leading-none', initialsSizeClass, scheme.text)}>
          {initials}
        </span>
      </div>
    );
  }

  return (
    <div
      className={cn(
        sizeClass,
        'rounded-2xl border border-border/40 bg-muted/20 flex items-center justify-center flex-shrink-0 overflow-hidden relative shadow-xs',
        className
      )}
    >
      <img
        src={resolvedUrl}
        alt={name}
        className="w-full h-full object-cover"
        onError={() => setImgError(true)}
        loading="lazy"
      />
      {/* Show initials behind image in case of load failure (prevents flash) */}
      <span
        className={cn(
          'absolute inset-0 flex items-center justify-center font-bold tracking-wider opacity-0 leading-none',
          initialsSizeClass,
          scheme.text
        )}
        aria-hidden
      >
        {initials}
      </span>
    </div>
  );
}
