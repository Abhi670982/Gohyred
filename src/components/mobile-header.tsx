'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { useUser } from '@clerk/nextjs';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import MobileNavigationDrawer from '@/components/mobile-navigation-drawer';
import ProfileMenu from '@/components/profile-menu';

/**
 * Universal mobile header — refined hamburger, centered Gohyred lockup,
 * theme toggle and account menu. Shown below the lg breakpoint, matching the
 * mobile bottom navigation. Desktop keeps its own layout entirely.
 */
export default function MobileHeader() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { isSignedIn, isLoaded } = useUser();

  useEffect(() => { setMounted(true); }, []);

  return (
    <>
      <div className="lg:hidden w-full max-w-7xl mx-auto grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 h-16 pt-[env(safe-area-inset-top,0px)]">
        {/* Left — hamburger */}
        <div className="flex items-center justify-start">
          <button
            type="button"
            aria-label={drawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={drawerOpen}
            aria-controls="gohyred-mobile-nav-drawer"
            onClick={() => setDrawerOpen((v) => !v)}
            className="flex items-center justify-center w-10 h-10 rounded-xl text-muted-foreground hover:text-foreground hover:bg-accent/80 active:bg-accent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring outline-none"
          >
            {drawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            <span className="sr-only">{drawerOpen ? 'Toggle navigation menu' : 'Toggle navigation menu'}</span>
          </button>
        </div>

        {/* Center — official Gohyred lockup, optically centered */}
        <Link
          href="/"
          onClick={() => {
            if (window.location.pathname === '/') {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          className="justify-self-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
          aria-label="Gohyred home"
        >
          <GohyredLogo size={30} />
        </Link>

        {/* Right — theme toggle + account */}
        <div className="flex items-center justify-end gap-0.5 sm:gap-1">
          {mounted && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="rounded-xl text-muted-foreground hover:text-foreground w-10 h-10 flex-shrink-0"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </Button>
          )}

          {isLoaded && !isSignedIn ? (
            <Link
              href="/sign-in"
              prefetch={false}
              className="inline-flex items-center h-10 px-3.5 rounded-xl text-[13px] font-semibold text-primary bg-primary/10 hover:bg-primary/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring outline-none"
            >
              Sign In
            </Link>
          ) : (
            isSignedIn && <ProfileMenu />
          )}
        </div>
      </div>

      {/* Hamburger navigation drawer — rendered once, shared across all pages */}
      <MobileNavigationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </>
  );
}