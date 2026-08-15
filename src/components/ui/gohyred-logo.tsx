'use client';

import Link from 'next/link';
import Image from 'next/image';
import { cn } from '@/lib/utils';

export interface GohyredLogoProps {
  /**
   * 'full': default website lockup (gohyred-icon.png + Gohyred text)
   * 'auth': responsive auth lockup (desktop: gohyred-white logo.png, mobile: gohyred-icon.png)
   * 'auth-desktop': desktop auth lockup (gohyred-white logo.png + white Gohyred text)
   * 'auth-mobile': mobile auth lockup (gohyred-icon.png + theme Gohyred text)
   * 'icon': icon symbol only (gohyred-icon.png)
   */
  variant?: 'full' | 'auth' | 'auth-desktop' | 'auth-mobile' | 'icon';
  /** Preset size: 'sm' (24px icon), 'md' (32px icon), 'lg' (40px icon), 'xl' (48px icon), or custom px number */
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  /** Optional link destination (e.g. "/") */
  href?: string;
  /** Optional className for container styling */
  className?: string;
  /** Whether to hide text on mobile screens (default: false) */
  hideTextOnMobile?: boolean;
  /** Optional text color override (e.g. "text-white" for dark panels) */
  textColor?: string;
  /** Override the default icon image path */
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
  textColor,
  iconSrc,
  onClick,
}: GohyredLogoProps) {
  let iconHeight = 32;
  let textSizeClass = 'text-lg sm:text-xl';
  let gapClass = 'gap-2.5';

  if (typeof size === 'number') {
    iconHeight = size;
    textSizeClass = size < 28 ? 'text-base sm:text-lg' : size < 40 ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl';
  } else {
    switch (size) {
      case 'sm':
        iconHeight = 24;
        textSizeClass = 'text-base sm:text-lg';
        gapClass = 'gap-2';
        break;
      case 'md':
        iconHeight = 32;
        textSizeClass = 'text-lg sm:text-xl';
        gapClass = 'gap-2.5';
        break;
      case 'lg':
        iconHeight = 40;
        textSizeClass = 'text-xl sm:text-2xl';
        gapClass = 'gap-2.5';
        break;
      case 'xl':
        iconHeight = 48;
        textSizeClass = 'text-2xl sm:text-3xl';
        gapClass = 'gap-3';
        break;
    }
  }

  // Determine logo asset source based on variant
  const defaultIconSrc = iconSrc || '/gohyred-icon.png';
  const whiteLogoSrc = '/gohyred-white%20logo.png';

  // Responsive Auth Lockup (Desktop: gohyred-white logo.png, Mobile: gohyred-icon.png)
  if (variant === 'auth') {
    const authContent = (
      <div className={cn('inline-flex items-center group select-none', className)}>
        {/* Desktop View: gohyred-white logo.png + white text */}
        <div className={cn('hidden lg:inline-flex items-center', gapClass)}>
          <Image
            src={whiteLogoSrc}
            alt="Gohyred Logo"
            width={iconHeight * 2}
            height={iconHeight}
            priority
            className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
            style={{ height: iconHeight, width: 'auto' }}
          />
          <span
            className={cn('font-bold tracking-tight text-white', textSizeClass)}
            style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
          >
            Gohyred
          </span>
        </div>

        {/* Mobile View: gohyred-icon.png + theme text */}
        <div className={cn('inline-flex lg:hidden items-center', gapClass)}>
          <Image
            src={defaultIconSrc}
            alt="Gohyred Logo"
            width={iconHeight * 2}
            height={iconHeight}
            priority
            className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
            style={{ height: iconHeight, width: 'auto' }}
          />
          <span
            className={cn(
              'font-bold tracking-tight transition-colors duration-200',
              textColor || 'text-foreground dark:text-white',
              textSizeClass
            )}
            style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
          >
            Gohyred
          </span>
        </div>
      </div>
    );

    if (href) {
      return (
        <Link href={href} onClick={onClick} className="inline-flex items-center focus:outline-none">
          {authContent}
        </Link>
      );
    }
    return authContent;
  }

  // Explicit Auth Desktop Lockup
  if (variant === 'auth-desktop') {
    const desktopContent = (
      <div className={cn('inline-flex items-center group select-none', gapClass, className)}>
        <Image
          src={whiteLogoSrc}
          alt="Gohyred Logo"
          width={iconHeight * 2}
          height={iconHeight}
          priority
          className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
          style={{ height: iconHeight, width: 'auto' }}
        />
        <span
          className={cn('font-bold tracking-tight text-white', textSizeClass)}
          style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
        >
          Gohyred
        </span>
      </div>
    );

    if (href) {
      return (
        <Link href={href} onClick={onClick} className="inline-flex items-center focus:outline-none">
          {desktopContent}
        </Link>
      );
    }
    return desktopContent;
  }

  // Explicit Auth Mobile Lockup
  if (variant === 'auth-mobile') {
    const mobileContent = (
      <div className={cn('inline-flex items-center group select-none', gapClass, className)}>
        <Image
          src={defaultIconSrc}
          alt="Gohyred Logo"
          width={iconHeight * 2}
          height={iconHeight}
          priority
          className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
          style={{ height: iconHeight, width: 'auto' }}
        />
        <span
          className={cn(
            'font-bold tracking-tight transition-colors duration-200',
            textColor || 'text-foreground dark:text-white',
            textSizeClass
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
          {mobileContent}
        </Link>
      );
    }
    return mobileContent;
  }

  // Website-wide default lockup (variant="full" or variant="icon")
  const currentLogoSrc = variant === 'icon' ? defaultIconSrc : (iconSrc || defaultIconSrc);

  const content = (
    <div className={cn('inline-flex items-center group select-none', gapClass, className)}>
      {/* Logo Icon */}
      <Image
        src={currentLogoSrc}
        alt="Gohyred Logo"
        width={iconHeight * 2}
        height={iconHeight}
        priority
        className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
        style={{ height: iconHeight, width: 'auto' }}
      />

      {/* Wordmark Text */}
      {variant === 'full' && (
        <span
          className={cn(
            'font-bold tracking-tight transition-colors duration-200',
            textColor || 'text-foreground dark:text-white',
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
