'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTheme } from 'next-themes';
import { useUser, useClerk } from '@clerk/nextjs';
import {
  Moon, Sun, ChevronDown,
  User, Settings, LogOut, Briefcase, LayoutDashboard,
  Bookmark, FileText, Menu, X, BookOpen, CreditCard,
  Building2, Map
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import { cn } from '@/lib/utils';
import { fetchUserPlanStatus, clearApiCache } from '@/lib/api-helper';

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
  const router = useRouter();
  const [scrolled, setScrolled] = useState(false);
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { isSignedIn, user } = useUser();
  const { signOut } = useClerk();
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

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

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

  const handleSignOut = async () => {
    if (typeof window !== 'undefined') {
      clearApiCache();
      sessionStorage.clear();
    }
    await signOut();
    router.push('/');
  };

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
        mobileMenuOpen
          ? 'fixed top-0 left-0 right-0 z-[9999] bg-background border-b border-border/60 shadow-sm'
          : isLoggedIn || isStartupRadar
            ? 'sticky top-0 z-[8000] bg-background/95 backdrop-blur-md border-b border-border/60 shadow-sm'
            : 'fixed top-0 left-0 right-0 z-[8000] ' + (scrolled ? 'glass border-b border-border/60 shadow-sm' : 'bg-transparent')
      )}>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Logo & Brand + Mobile Hamburger */}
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

          {/* Center Nav — hidden on mobile, show on logged-in pages  */}
          <nav className="hidden md:flex items-center gap-1 flex-1 justify-center">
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
              <>
                {/* Desktop: avatar + name only, no dropdown (sidebar handles nav) */}
                <Link
                  href="/profile"
                  className="hidden lg:flex items-center gap-1.5 rounded-xl px-2 py-1.5 min-h-[40px] hover:bg-accent transition-colors cursor-pointer"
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

                {/* Mobile/Tablet: full dropdown menu */}
                <div className="lg:hidden">
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label="Open user menu"
                        className="flex items-center gap-1.5 rounded-xl px-2 py-1.5 hover:bg-accent/80 active:bg-accent transition-colors cursor-pointer min-h-[40px] select-none"
                      >
                        <Avatar className="w-7 h-7 ring-1 ring-border/50">
                          <AvatarImage src={user?.imageUrl} alt={getFullName()} />
                          <AvatarFallback className="text-xs bg-primary/10 text-primary font-semibold">
                            {getInitials()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="hidden sm:block text-sm font-medium">{getDisplayName()}</span>
                        <ChevronDown className="hidden sm:block w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={8}
                      collisionPadding={12}
                      className="w-64 max-w-[calc(100vw-24px)] rounded-2xl p-1.5 shadow-2xl border border-border/80 dark:border-white/10 bg-popover/98 dark:bg-[#0B0F17]/98 backdrop-blur-xl z-[8500]"
                    >
                      <div className="flex items-center gap-3 px-3 py-2.5 mb-1 bg-muted/50 dark:bg-white/[0.04] rounded-xl border border-border/40 dark:border-white/5">
                        <Avatar className="w-9 h-9 border border-border/60 dark:border-white/10">
                          <AvatarImage src={user?.imageUrl} alt={getFullName()} />
                          <AvatarFallback className="text-xs bg-primary/15 text-primary font-bold">
                            {getInitials()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate leading-tight dark:text-[#F5F7FA]">{getFullName()}</p>
                          <p className="text-xs text-muted-foreground dark:text-[#D7DCE5]/70 truncate mt-0.5">
                            {user?.emailAddresses[0]?.emailAddress}
                          </p>
                        </div>
                      </div>

                      <div className="p-1 space-y-0.5">
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/dashboard" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><LayoutDashboard className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Dashboard</span>
                            <span className="text-[10px] text-muted-foreground/80 dark:text-[#D7DCE5]/60 bg-muted dark:bg-white/[0.08] px-1.5 py-0.5 rounded">⌘D</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/profile" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><User className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />My Profile</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/jobs" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><Briefcase className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Find Jobs</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/startup-radar" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><Map className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Startup Radar</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/govt-jobs" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><Building2 className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Govt Jobs</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/jobs/saved" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><Bookmark className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Saved Jobs</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/resume" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><FileText className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Resume</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/pricing" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><CreditCard className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Pricing</span>
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/blog" className="flex items-center w-full justify-between">
                            <span className="flex items-center"><BookOpen className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Blog</span>
                          </Link>
                        </DropdownMenuItem>
                      </div>

                      <DropdownMenuSeparator className="my-1 bg-border/60 dark:bg-white/10" />
                      <div className="p-1 space-y-0.5">
                        <DropdownMenuItem asChild className="rounded-xl px-3 py-2 text-sm font-medium dark:text-[#D7DCE5] hover:dark:text-[#F5F7FA] focus:dark:text-[#F5F7FA] focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors">
                          <Link href="/settings" className="flex items-center w-full">
                            <Settings className="w-4 h-4 mr-2.5 text-muted-foreground dark:text-[#D7DCE5]" />Settings
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={handleSignOut}
                          className="rounded-xl px-3 py-2 text-sm font-medium text-destructive focus:text-destructive focus:bg-destructive/10 cursor-pointer transition-colors"
                        >
                          <span className="flex items-center w-full">
                            <LogOut className="w-4 h-4 mr-2.5" />Sign Out
                          </span>
                        </DropdownMenuItem>
                      </div>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/sign-in" prefetch={false} className="hidden sm:block">
                  <Button variant="ghost" size="sm" className="rounded-xl font-medium">Sign In</Button>
                </Link>
                <Link href="/sign-up" prefetch={false} className="hidden sm:block">
                  <Button size="sm" className="rounded-xl gradient-brand text-white border-0 shadow-md hover:opacity-90 font-medium text-xs sm:text-sm px-3 sm:px-4">
                    Get Started
                  </Button>
                </Link>
                {/* Mobile Menu Toggle Button */}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  title={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                  aria-expanded={mobileMenuOpen}
                  onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                  className="md:hidden rounded-xl text-muted-foreground hover:text-foreground w-9 h-9 flex items-center justify-center"
                >
                  {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                  <span className="sr-only">Toggle menu</span>
                </Button>
              </div>
            )}
          </div>
        </div>

        {/* Mobile menu overlay */}
        <AnimatePresence>
          {mobileMenuOpen && !isLoggedIn && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'calc(100dvh - 64px)' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="md:hidden bg-background fixed inset-x-0 top-16 bottom-0 z-[9999] overflow-y-auto pointer-events-auto"
            >
              <div className="px-4 py-4 space-y-1 flex flex-col min-h-full">
                {/* 1. Home Link */}
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Home
                </Link>

                {/* 2. About Link */}
                <Link
                  href="/about"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/about'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  About
                </Link>

                {/* 3. Browse Jobs Link */}
                <Link
                  href="/jobs"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/jobs'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Browse Jobs
                </Link>

                {/* 4. Startup Radar Link */}
                <Link
                  href="/startup-radar"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/startup-radar'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Startup Radar
                </Link>

                {/* 5. Govt Jobs Link */}
                <Link
                  href="/govt-jobs"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/govt-jobs' || pathname.startsWith('/govt-jobs/')
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Govt Jobs
                </Link>

                {/* 6. Pricing Link */}
                <Link
                  href="/pricing"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/pricing'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Pricing
                </Link>
                <Link
                  href="/blog"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/blog'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  Blog
                </Link>
                <Link
                  href="/#how-it-works"
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    'px-4 py-3 rounded-xl text-base font-medium transition-all duration-200',
                    pathname === '/#how-it-works'
                      ? 'text-primary bg-primary/10'
                      : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                  )}
                >
                  How It Works
                </Link>
                <div className="h-px bg-border my-4" />
                <div className="flex flex-col gap-3 px-2 mt-2">
                  <Link href="/sign-in" prefetch={false} onClick={() => setMobileMenuOpen(false)} className="w-full block">
                    <Button variant="outline" className="w-full rounded-xl font-medium justify-center h-12 text-base">Sign In</Button>
                  </Link>
                  <Link href="/sign-up" prefetch={false} onClick={() => setMobileMenuOpen(false)} className="w-full block">
                    <Button className="w-full rounded-xl gradient-brand text-white border-0 font-medium justify-center h-12 shadow-md text-base">
                      Get Started
                    </Button>
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>
      {/* Spacer for fixed header */}
      {!isLoggedIn && !isStartupRadar && <div className="h-16" />}
    </>
  );
}
