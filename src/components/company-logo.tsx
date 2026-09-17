'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { getCompanyLogoLocal } from '@/lib/company-logo-map';

export interface CompanyLogoProps {
  company?: string | null;
  companyLogo?: string | null;
  companyColor?: string | null;
  className?: string;
  containerClassName?: string;
  fallback?: React.ReactNode;
}

export function CompanyLogo({
  company = '',
  companyLogo,
  companyColor,
  className,
  containerClassName,
  fallback,
}: CompanyLogoProps) {
  const [localLogoFailed, setLocalLogoFailed] = useState(false);

  const localLogoSrc = getCompanyLogoLocal(company);
  const showLocal = Boolean(localLogoSrc && !localLogoFailed);
  const hasRemote = Boolean(
    companyLogo && (companyLogo.startsWith('http') || companyLogo.includes('/'))
  );

  const initialContent =
    fallback ??
    (companyLogo && companyLogo.length <= 2
      ? companyLogo
      : (company?.charAt(0)?.toUpperCase() ?? ''));

  return (
    <div
      className={cn(
        'w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 overflow-hidden transition-transform group-hover:scale-105 duration-300 shadow-md',
        showLocal &&
          'bg-white ring-1 ring-inset ring-black/5 dark:ring-white/10',
        className,
        containerClassName
      )}
      style={
        !showLocal && !hasRemote && companyColor
          ? { backgroundColor: companyColor }
          : undefined
      }
      aria-label={company || undefined}
    >
      {showLocal ? (
        <img
          src={localLogoSrc!}
          alt={company || ''}
          className="w-full h-full object-contain p-[10%]"
          loading="lazy"
          draggable={false}
          onError={() => setLocalLogoFailed(true)}
        />
      ) : hasRemote ? (
        <img
          src={`/api/proxy-image?url=${encodeURIComponent(companyLogo || '')}&company=${encodeURIComponent(company || 'Company')}&color=${encodeURIComponent(companyColor || '#6366f1')}`}
          alt={company || ''}
          className="w-full h-full object-cover"
          loading="lazy"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = 'none';
          }}
        />
      ) : (
        initialContent
      )}
    </div>
  );
}