'use client';

import { useState, useMemo } from 'react';
import { Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Extract a domain from a website URL or domain string.
 * Returns null if input is empty or invalid.
 */
function extractDomain(input: string | null | undefined): string | null {
  if (!input) return null;
  try {
    // If it already looks like a domain (no protocol, no slashes)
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
 * Returns null if no valid domain can be derived.
 */
export function getClearbitLogoUrl(
  domain: string | null | undefined,
  website: string | null | undefined,
): string | null {
  const d = domain || extractDomain(website);
  if (!d) return null;
  return `https://logo.clearbit.com/${d}`;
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

const ICON_SIZE_CLASSES = {
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
  xl: 'w-10 h-10',
} as const;

/**
 * StartupLogo: Displays a startup logo with Clearbit fallback and broken-image handling.
 *
 * Priority:
 * 1. Explicit logoUrl prop
 * 2. Clearbit logo from domain/website
 * 3. Fallback Building2 icon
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
  const iconSizeClass = ICON_SIZE_CLASSES[size];

  if (!resolvedUrl) {
    return (
      <div className={cn(sizeClass, 'rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden', className)}>
        <Building2 className={cn(iconSizeClass, 'text-primary', iconClassName)} />
      </div>
    );
  }

  return (
    <div className={cn(sizeClass, 'rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden', className)}>
      <img
        src={resolvedUrl}
        alt={name}
        className="w-full h-full object-cover"
        onError={() => setImgError(true)}
        loading="lazy"
      />
    </div>
  );
}
