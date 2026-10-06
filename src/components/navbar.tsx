'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect } from 'react';
import { useTheme } from 'next-themes';
import { useUser } from '@clerk/nextjs';
import { Moon, Sun, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import MobileHeader from '@/components/mobile-header';
import { cn } from '@/lib/utils';
import { fetchUserPlanStatus } from '@/lib/api-helper';

type NavLink = {
  href?: string;
  label: string;
  isDropdown?: boolean;
  children?: { href: string; label: string }[];
};

const isGovtJobsEnabled = process.env.NEXT_PUBLIC_ENABLE_GOVT_JOBS === 'true';

const navLinks: NavLink[] = [
  { href: '/', label: 'Home' },
  { href: '/about', label: 'About' },
  { href: '/jobs', label: 'Browse Jobs' },
  { href: '/startup-radar', label: 'Startup Radar' },
  ...(isGovtJobsEnabled ? [{ href: '/govt-jobs', label: 'Govt Jobs' }] : []),
  {
    label: 'Resources',
    isDropdown: true,
    children: [
      { href: '/pricing', label: 'Pricing' },
      { href: '/blog', label: 'Blog' }
    ]
  }
];

export default function Navbar({ hideLogoOnDesktop = false }: { hideLogoOnDesktop?: boolean }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const { isSignedIn, user } = useUser();
  const [isPro, setIsPro] = useState<boolean>(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    let ticking = false;
    const handleScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          setScrolled(window.scrollY > 20);
          ticking = false;
        });
        ticking = true;
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isLoggedIn = !!isSignedIn;

  useEffect(() => {
    if (isLoggedIn) {
      const syncPlan = () => {
        const cachedIsPro = sessionStorage.getItem('gohyred_is_pro') === 'true';
        if (cachedIsPro) setIsPro(true);

        fetchUserPlanStatus().then(data => {
          if (data?.status) {
            const statusPro = data.status.isPro;
            setIsPro(statusPro);
            sessionStorage.setItem('gohyred_is_pro', String(statusPro));
          }
        }).catch(() => { });
      };

      syncPlan();
      window.addEventListener('profile_updated', syncPlan);
      return () => window.removeEventListener('profile_updated', syncPlan);
    }
  }, [isLoggedIn]);

  const getInitials = () => {
    if (user?.firstName && user?.lastName) {
      return `${user.firstName[0]}${user.lastName[0]}`;
    }
    if (user?.firstName) return user.firstName.slice(0, 2).toUpperCase();
    const email = user?.emailAddresses[0]?.emailAddress || '';
    if (email) return email.slice(0, 2).toUpperCase();
    return 'US';
  };

  const getDisplayName = () => {
    if (user?.firstName) return user.firstName;
    const email = user?.emailAddresses[0]?.emailAddress || '';
    if (email) {
      const emailName = email.split('@')[0];
      return emailName.charAt(0).toUpperCase() + emailName.slice(1);
    }
    return 'User';
  };

  const getFullName = () => {
    if (user?.fullName) return user.fullName;
    return getDisplayName();
  };

  const isStartupRadar = pathname === '/startup-radar';

  return (
    <>
      <header className={cn(
        'transition-all duration-300 w-full',
        isLoggedIn || isStartupRadar
          ? 'sticky top-0 z-[8000] bg-background/95 backdrop-blur-md border-b border-border/60 shadow-sm'
          : 'fixed top-0 left-0 right-0 z-[8000] ' + (scrolled ? 'glass border-b border-border/60 shadow-sm' : 'bg-transparent')
      )}>
        {/* ── Universal mobile / tablet header (below lg) ─────────────── */}
        <MobileHeader />

        {/* ── Desktop header (lg and up) ──────────────────────────────── */}
        <div className="hidden lg:flex max-w-7xl mx-auto px-4 sm:px-6 h-16 items-center justify-between gap-4">
          {/* Logo & Brand */}
          <div className={cn("flex items-center gap-2 sm:gap-3 flex-shrink-0", hideLogoOnDesktop && "lg:hidden")}>
            <GohyredLogo
              href="/"
              size="md"
              onClick={(e) => {
                if (pathname === '/') {
                  e.preventDefault();
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
            />
          </div>

          {/* Center Nav */}
          <nav className="flex items-center gap-1 flex-1 justify-center">
            {navLinks.map((link) => {
              if (link.isDropdown) {
                const hasActiveChild = link.children?.some(child => pathname === child.href);
                return (
                  <DropdownMenu key={link.label} modal={false}>
                    <DropdownMenuTrigger className={cn(
                      'px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 inline-flex items-center justify-center gap-1 outline-none',
                      hasActiveChild
                        ? 'text-primary bg-primary/10 font-semibold'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                    )}>
                      {link.label} <ChevronDown className="w-3.5 h-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="center" className="w-48 rounded-xl p-1 shadow-md border border-border bg-popover/95 backdrop-blur-md">
                      {link.children?.map(child => {
                        const destination = child.href;
                        return (
                          <DropdownMenuItem key={child.href} asChild className="rounded-lg px-4 py-2 text-sm font-medium text-muted-foreground hover:text-foreground focus:text-foreground hover:bg-accent focus:bg-accent cursor-pointer transition-colors outline-none">
                            <Link href={destination} className="w-full text-center">
                              {child.label}
                            </Link>
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                );
              }

              const destination = link.href || '';
              return (
                <Link
                  key={link.label}
                  href={destination}
                  className={cn(
                    'px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 inline-flex items-center justify-center',
                    pathname === link.href
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0 ml-auto">
            {/* Theme toggle */}
            {mounted && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                className="rounded-xl text-muted-foreground hover:text-foreground w-9 h-9"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span className="sr-only">Toggle theme</span>
              </Button>
            )}

            {isLoggedIn ? (
              /* Desktop: avatar + name only, no dropdown (sidebar handles nav) */
              <Link
                href="/profile"
                className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 min-h-[40px] hover:bg-accent transition-colors cursor-pointer"
              >
                <Avatar className="w-7 h-7">
                  <AvatarImage src={user?.imageUrl} alt={getFullName()} />
                  <AvatarFallback className="text-xs bg-primary/10 text-primary font-semibold">
                    {getInitials()}
                  </AvatarFallback>
                </Avatar>
                <span className="text-sm font-medium">{getDisplayName()}</span>
                {/* Plan badge */}
                <span className={cn(
                  "text-[10px] font-semibold px-1.5 py-0.5 rounded-full border ml-0.5",
                  isPro
                    ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
                    : "bg-muted text-muted-foreground border-border/60"
                )} aria-label={`Current plan: ${isPro ? 'Pro' : 'Free'}`}>
                  {isPro ? 'Pro' : 'Free'}
                </span>
              </Link>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/sign-in" prefetch={false}>
                  <Button variant="ghost" size="sm" className="rounded-xl font-medium">Sign In</Button>
                </Link>
                <Link href="/sign-up" prefetch={false}>
                  <Button size="sm" className="rounded-xl gradient-brand text-white border-0 shadow-md hover:opacity-90 font-medium text-xs sm:text-sm px-3 sm:px-4">
                    Get Started
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>
      {/* Spacer for fixed header */}
      {!isLoggedIn && !isStartupRadar && <div className="h-16" />}
    </>
  );
}
