'use client';

import Link from 'next/link';
import Image from 'next/image';
import { cn } from '@/lib/utils';

interface GohyredLogoProps {
  /** 'full' displays icon + white "Gohyred" text. 'icon' displays only icon. 'white-lockup' uses attached white PNG logo lockup asset directly. */
  variant?: 'full' | 'icon' | 'white-lockup';
  /** Preset size: 'sm' (24px icon), 'md' (32px icon), 'lg' (40px icon), 'xl' (48px icon), or custom px number */
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  /** Optional link destination (e.g. "/") */
  href?: string;
  /** Optional className for container styling */
  className?: string;
  /** Whether to hide text on mobile screens (default: false, keeps full brand lockup) */
  hideTextOnMobile?: boolean;
  /** Override the default icon image path (e.g. "/gohyred-icon-white.png" for light-on-dark panels) */
  iconSrc?: string;
  /** Optional click handler */
  onClick?: (e: React.MouseEvent<HTMLAnchorElement | HTMLDivElement>) => void;
}

export function GohyredLogo({
  variant = 'full',
  size = 'md',
  href,
  className,
  hideTextOnMobile = false,
  iconSrc,
  onClick,
}: GohyredLogoProps) {
  if (variant === 'white-lockup') {
    let lockupIconSize = 52;
    let lockupTextClass = 'text-xl sm:text-2xl';
    let lockupGapClass = 'gap-2.5';

    if (typeof size === 'number') {
      lockupIconSize = size;
      lockupTextClass = size < 28 ? 'text-lg' : size < 40 ? 'text-xl' : 'text-2xl';
    } else {
      switch (size) {
        case 'sm':
          lockupIconSize = 32;
          lockupTextClass = 'text-base sm:text-lg';
          lockupGapClass = 'gap-2';
          break;
        case 'md':
          lockupIconSize = 42;
          lockupTextClass = 'text-lg sm:text-xl';
          lockupGapClass = 'gap-2';
          break;
        case 'lg':
          lockupIconSize = 52;
          lockupTextClass = 'text-xl sm:text-2xl';
          lockupGapClass = 'gap-2.5';
          break;
        case 'xl':
          lockupIconSize = 64;
          lockupTextClass = 'text-2xl sm:text-3xl';
          lockupGapClass = 'gap-3';
          break;
      }
    }

    const lockupContent = (
      <div className={cn('inline-flex items-center group select-none', lockupGapClass, className)}>
        <Image
          src="/gohyred-white-icon.png"
          alt="Gohyred Logo"
          width={lockupIconSize}
          height={lockupIconSize}
          priority
          className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
          style={{ width: lockupIconSize, height: lockupIconSize }}
        />
        <span
          className={cn(
            'font-bold tracking-tight text-white transition-colors duration-200',
            lockupTextClass
          )}
          style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
        >
          Gohyred
        </span>
      </div>
    );

    if (href) {
      return (
        <Link href={href} onClick={onClick} className="inline-flex items-center focus:outline-none">
          {lockupContent}
        </Link>
      );
    }

    return lockupContent;
  }

  let iconSize = 32;
  let textSizeClass = 'text-xl';
  let gapClass = 'gap-2.5';

  if (typeof size === 'number') {
    iconSize = size;
    textSizeClass = size < 28 ? 'text-lg' : size < 40 ? 'text-xl' : 'text-2xl';
  } else {
    switch (size) {
      case 'sm':
        iconSize = 24;
        textSizeClass = 'text-base sm:text-lg';
        gapClass = 'gap-2';
        break;
      case 'md':
        iconSize = 32;
        textSizeClass = 'text-lg sm:text-xl';
        gapClass = 'gap-2.5';
        break;
      case 'lg':
        iconSize = 40;
        textSizeClass = 'text-xl sm:text-2xl';
        gapClass = 'gap-3';
        break;
      case 'xl':
        iconSize = 48;
        textSizeClass = 'text-2xl sm:text-3xl';
        gapClass = 'gap-3.5';
        break;
    }
  }

  const content = (
    <div className={cn('inline-flex items-center group select-none', gapClass, className)}>
      {/* 1. BLUE GEOMETRIC HEXAGONAL KEYHOLE LOGO ICON (No circle background) */}
      <Image
        src={iconSrc || "/gohyred-icon.png"}
        alt="Gohyred Icon"
        width={iconSize}
        height={iconSize}
        priority
        className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
        style={{ width: iconSize, height: iconSize }}
      />

      {/* 2. THEME-AWARE BOLD WORDMARK (Dark Blue in Light Mode, White in Dark Mode) */}
      {variant === 'full' && (
        <span
          className={cn(
            'font-bold tracking-tight text-blue-950 dark:text-white transition-colors duration-200',
            textSizeClass,
            hideTextOnMobile && 'hidden sm:inline-block'
          )}
          style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
        >
          Gohyred
        </span>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className="inline-flex items-center focus:outline-none">
        {content}
      </Link>
    );
  }

  return content;
}

export default GohyredLogo;
