'use client';

import Link from 'next/link';
import Image from 'next/image';
import { cn } from '@/lib/utils';

interface GohyredLogoProps {
  /** 'full' displays icon + white "Gohyred" text. 'icon' displays only the icon symbol. */
  variant?: 'full' | 'icon';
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
  let iconSize = 32;
  let textSizeClass = 'text-xl';
  let gapClass = 'gap-2.5';

  if (typeof size === 'number') {
    iconSize = size;
    textSizeClass = size < 28 ? 'text-lg' : size < 40 ? 'text-xl' : 'text-2xl';
  } else {
    switch (size) {
      case 'sm':
        iconSize = 22;
        textSizeClass = 'text-base sm:text-lg';
        gapClass = 'gap-1.5';
        break;
      case 'md':
        iconSize = 28;
        textSizeClass = 'text-lg sm:text-xl';
        gapClass = 'gap-2';
        break;
      case 'lg':
        iconSize = 34;
        textSizeClass = 'text-xl sm:text-2xl';
        gapClass = 'gap-2';
        break;
      case 'xl':
        iconSize = 42;
        textSizeClass = 'text-2xl sm:text-3xl';
        gapClass = 'gap-2.5';
        break;
    }
  }

  const isCustomIcon = Boolean(iconSrc);
  const logoSrc = iconSrc || "/gohyred-icon-white.png";

  const content = (
    <div className={cn('inline-flex items-center group select-none', gapClass, className)}>
      {/* Logo icon */}
      <Image
        src={logoSrc}
        alt="Gohyred Logo"
        width={typeof size === 'number' ? size * 4 : iconSize * 4}
        height={iconSize}
        priority
        className="object-contain flex-shrink-0 group-hover:scale-105 transition-transform duration-200"
        style={{
          height: iconSize,
          width: 'auto',
        }}
      />

      {/* Wordmark text */}
      {variant === 'full' && (
        <span
          className={cn(
            'font-bold tracking-tight transition-colors duration-200',
            isCustomIcon
              ? 'text-white'
              : 'text-blue-950 dark:text-white',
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

