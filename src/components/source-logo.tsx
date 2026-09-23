'use client';

import { useState } from 'react';
import { Layers, Building2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ALL_SOURCES_KEY, getSourceConfig, normalizeSourceKey } from '@/lib/source-config';

interface SourceLogoProps {
  source?: string | null;
  label?: string;
  size?: number;
  className?: string;
  decorative?: boolean;
}

const RADIUS_RATIO = 0.21;

export function SourceLogo({
  source,
  label,
  size = 20,
  className = '',
  decorative = false,
}: SourceLogoProps) {
  const [failed, setFailed] = useState(false);

  const normalizedKey = normalizeSourceKey(source);
  const isAllSource = normalizedKey === ALL_SOURCES_KEY || normalizedKey === 'aggregator';
  const isCareers = normalizedKey === 'careers' || normalizedKey === 'company_career';
  const cfg = getSourceConfig(source);
  const displayLabel = label ?? (isAllSource ? 'All job sources' : isCareers ? 'Company Careers' : cfg.label);
  const radius = Math.round(size * RADIUS_RATIO);
  const a11y = decorative
    ? { 'aria-hidden': true as const }
    : { role: 'img' as const, 'aria-label': displayLabel };

  if (isAllSource) {
    return (
      <span
        {...a11y}
        className={cn(
          'inline-flex shrink-0 items-center justify-center',
          'bg-gradient-to-br from-indigo-500/15 to-purple-500/15 text-indigo-600 dark:text-indigo-400',
          'ring-1 ring-inset ring-indigo-500/20',
          className
        )}
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <Layers style={{ width: size * 0.55, height: size * 0.55 }} strokeWidth={2.2} />
      </span>
    );
  }

  if (isCareers && !cfg.logo) {
    return (
      <span
        {...a11y}
        className={cn(
          'inline-flex shrink-0 items-center justify-center',
          'bg-gradient-to-br from-blue-500/15 to-indigo-500/15 text-blue-600 dark:text-blue-400',
          'ring-1 ring-inset ring-blue-500/20',
          className
        )}
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <Building2 style={{ width: size * 0.55, height: size * 0.55 }} strokeWidth={2.2} />
      </span>
    );
  }

  const monogram = displayLabel.trim().charAt(0).toUpperCase() || '?';

  if (cfg.logo && !failed) {
    const render = cfg.logoRender ?? 'chip';

    if (render === 'fill') {
      return (
        <span
          {...a11y}
          className={cn(
            'inline-flex shrink-0 overflow-hidden ring-1 ring-inset ring-black/5 dark:ring-white/10',
            className
          )}
          style={{ width: size, height: size, borderRadius: radius }}
        >
          <img
            src={cfg.logo}
            alt=""
            draggable={false}
            loading="lazy"
            className="h-full w-full select-none object-cover"
            onError={() => setFailed(true)}
          />
        </span>
      );
    }

    if (render === 'natural') {
      return (
        <span {...a11y} className={cn('inline-flex shrink-0 items-center', className)} style={{ height: size }}>
          <img
            src={cfg.logo}
            alt=""
            draggable={false}
            loading="lazy"
            className="h-full w-auto select-none object-contain"
            onError={() => setFailed(true)}
          />
        </span>
      );
    }

    return (
      <span
        {...a11y}
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden bg-white p-[2%]',
          'ring-1 ring-inset ring-black/5 dark:ring-white/10',
          className
        )}
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <img
          src={cfg.logo}
          alt=""
          draggable={false}
          loading="lazy"
          className="h-full w-full select-none object-contain"
          onError={() => setFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      {...a11y}
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-muted ring-1 ring-inset ring-border',
        className
      )}
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <span className="font-bold text-muted-foreground" style={{ fontSize: Math.round(size * 0.5) }}>
        {monogram}
      </span>
    </span>
  );
}

export default SourceLogo;