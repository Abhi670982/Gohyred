'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useUser } from '@clerk/nextjs';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home, Briefcase, Radar, Landmark, Bookmark, FileText, BookOpen,
  X, Info, Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import { cn } from '@/lib/utils';

const isGovtJobsEnabled = process.env.NEXT_PUBLIC_ENABLE_GOVT_JOBS === 'true';

type DrawerItem = {
  href: string;
  label: string;
  description: string;
  icon: React.ElementType;
};

type DrawerGroup = {
  label: string;
  items: DrawerItem[];
};

const drawerGroups: DrawerGroup[] = [
  {
    label: 'Home',
    items: [
      { href: '/', label: 'Home', description: 'Discover opportunities', icon: Home },
    ],
  },
  {
    label: 'Jobs & Opportunities',
    items: [
      { href: '/jobs', label: 'Find Jobs', description: 'Apply to top jobs', icon: Briefcase },
      { href: '/startup-radar', label: 'Startup Radar', description: 'Explore startup opportunities', icon: Radar },
      ...(isGovtJobsEnabled
        ? [{ href: '/govt-jobs', label: 'Government Jobs', description: 'Find latest govt. openings', icon: Landmark }]
        : []),
      { href: '/jobs/saved', label: 'Saved Jobs', description: 'Your saved jobs & applications', icon: Bookmark },
    ],
  },
  {
    label: 'Tools',
    items: [
      { href: '/resume', label: 'Resume', description: 'Build and improve your resume', icon: FileText },
    ],
  },
  {
    label: 'Discover',
    items: [
      { href: '/blog', label: 'Blog', description: 'Career insights and resources', icon: BookOpen },
    ],
  },
];

/**
 * Secondary links preserved from the legacy mobile menu so no existing
 * navigation is lost — the primary structure follows the new design system.
 */
const secondaryLinks: DrawerItem[] = [
  { href: '/about', label: 'About', description: 'Learn about Gohyred', icon: Info },
  { href: '/#how-it-works', label: 'How It Works', description: 'See how Gohyred works', icon: Sparkles },
];

export default function MobileNavigationDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const { isSignedIn, isLoaded } = useUser();
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Lock background scrolling while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    document.body.style.paddingRight = `${scrollbarWidth}px`;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    return () => {
      document.body.style.overflow = '';
      document.body.style.paddingRight = '';
      previouslyFocusedRef.current?.focus?.();
    };
  }, [open]);

  // Focus the close control on open + Escape-to-close.
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => closeButtonRef.current?.focus());
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  // Lightweight focus trap so Tab never escapes the open drawer.
  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const panel = panelRef.current;
    if (!panel) return;
    const focusables = Array.from(
      panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  const isActive = (item: DrawerItem) =>
    pathname === item.href ||
    (item.href !== '/' && pathname.startsWith(item.href + '/'));

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div id="gohyred-mobile-nav-drawer" className="lg:hidden" role="dialog" aria-modal="true" aria-label="Main navigation">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-[11000] bg-black/50 dark:bg-black/60 backdrop-blur-sm"
            aria-hidden="true"
          />

          {/* Panel */}
          <motion.div
            ref={panelRef}
            onKeyDown={handleKeyDown}
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'tween', duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-y-0 left-0 z-[11001] w-[86vw] max-w-[340px] h-[100dvh] bg-background border-r border-border shadow-2xl flex flex-col overflow-hidden pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]"
          >
            {/* Drawer header */}
            <div className="flex items-center justify-between px-4 h-16 border-b border-border shrink-0">
              <GohyredLogo href="/" onClick={onClose} size="sm" className="font-display" />
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close navigation menu"
                className="w-10 h-10 flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring outline-none"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable nav */}
            <div className="flex-1 overflow-y-auto overscroll-contain no-scrollbar px-3 py-4">
              <div className="space-y-5">
                {drawerGroups.map((group) => (
                  <div key={group.label}>
                    <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                      {group.label}
                    </p>
                    <div className="space-y-0.5">
                      {group.items.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={onClose}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex items-center gap-3.5 px-3 py-3 rounded-xl transition-colors duration-150 min-h-[52px]',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              active
                                ? 'bg-primary/10 dark:bg-primary/15 text-primary'
                                : 'text-foreground hover:bg-accent/70'
                            )}
                          >
                            <span className={cn(
                              'w-9 h-9 rounded-lg flex items-center justify-center border shrink-0 transition-colors',
                              active
                                ? 'bg-primary/15 border-primary/20 text-primary'
                                : 'bg-muted/70 border-border text-muted-foreground'
                            )}>
                              <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.25 : 2} />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className={cn(
                                'block text-[15px] leading-tight',
                                active ? 'font-semibold' : 'font-medium'
                              )}>
                                {item.label}
                              </span>
                              <span className="block text-xs text-muted-foreground truncate mt-0.5">
                                {item.description}
                              </span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Preserved secondary links */}
                <div>
                  <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                    More
                  </p>
                  <div className="space-y-0.5">
                    {secondaryLinks.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={onClose}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex items-center gap-3.5 px-3 py-3 rounded-xl transition-colors duration-150 min-h-[52px]',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            active
                              ? 'bg-primary/10 dark:bg-primary/15 text-primary'
                              : 'text-foreground hover:bg-accent/70'
                          )}
                        >
                          <span className={cn(
                            'w-9 h-9 rounded-lg flex items-center justify-center border shrink-0 transition-colors',
                            active
                              ? 'bg-primary/15 border-primary/20 text-primary'
                              : 'bg-muted/70 border-border text-muted-foreground'
                          )}>
                            <Icon className="w-[18px] h-[18px]" strokeWidth={active ? 2.25 : 2} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className={cn(
                              'block text-[15px] leading-tight',
                              active ? 'font-semibold' : 'font-medium'
                            )}>
                              {item.label}
                            </span>
                            <span className="block text-xs text-muted-foreground truncate mt-0.5">
                              {item.description}
                            </span>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Auth footer for signed-out visitors */}
            {isLoaded && !isSignedIn && (
              <div className="shrink-0 border-t border-border p-3 space-y-2 bg-muted/30 dark:bg-white/[0.02]">
                <Link href="/sign-in" prefetch={false} onClick={onClose} className="block">
                  <Button variant="outline" className="w-full h-11 rounded-xl text-sm font-semibold">
                    Sign In
                  </Button>
                </Link>
                <Link href="/sign-up" prefetch={false} onClick={onClose} className="block">
                  <Button className="w-full h-11 rounded-xl text-sm font-semibold gradient-brand text-white border-0 shadow-md">
                    Get Started
                  </Button>
                </Link>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}