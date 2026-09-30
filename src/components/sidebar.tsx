'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useEffect } from 'react';
import { useUser } from '@clerk/nextjs';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutDashboard, Briefcase, FileText, Settings,
  ChevronLeft, ChevronRight, Bookmark, HelpCircle, Map, Crown, CircleUserRound, UserPlus, Building2
} from 'lucide-react';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Skeleton } from '@/components/ui/skeleton';
import { GohyredLogo } from '@/components/ui/gohyred-logo';
import { cn } from '@/lib/utils';
import { fetchCurrentUser, fetchSavedJobs, fetchUserPlanStatus, DbUser } from '@/lib/api-helper';


interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  badge?: number;
}

const isGovtJobsEnabled = process.env.NEXT_PUBLIC_ENABLE_GOVT_JOBS === 'true';

const navItems: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/jobs', label: 'Find Jobs', icon: Briefcase },
  { href: '/startup-radar', label: 'Startup Radar', icon: Map },
  ...(isGovtJobsEnabled ? [{ href: '/govt-jobs', label: 'Govt Jobs', icon: Building2 }] : []),
  { href: '/jobs/saved', label: 'Saved Jobs', icon: Bookmark },
  { href: '/resume', label: 'Resume', icon: FileText },
  { href: '/pricing', label: 'Upgrade to Pro', icon: Crown },
];

const bottomItems: NavItem[] = [
  { href: '/settings', label: 'Settings', icon: Settings },
  { href: '/contact', label: 'Help & Support', icon: HelpCircle },
];

function NavLink({ item, collapsed, pathname, onClick }: {
  item: NavItem; collapsed: boolean; pathname: string; onClick?: () => void;
}) {
  const allItems = [...navItems, ...bottomItems];
  const isActive = pathname === item.href || (
    pathname.startsWith(item.href + '/') &&
    !allItems.some(other =>
      other.href !== item.href &&
      other.href.startsWith(item.href + '/') &&
      (pathname === other.href || pathname.startsWith(other.href + '/'))
    )
  );
  const Icon = item.icon;

  const link = (
    <Link
      href={item.href}
      onClick={onClick}
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group relative min-h-[44px]',
        isActive
          ? 'bg-primary/10 dark:bg-primary/15 text-primary font-semibold shadow-sm border border-primary/15 dark:border-primary/20'
          : 'text-muted-foreground hover:text-foreground hover:bg-accent/60 dark:hover:bg-white/5'
      )}
    >
      {isActive && (
        <motion.div
          layoutId="sidebar-active-pill"
          className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 rounded-full bg-primary"
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        />
      )}
      <Icon className={cn('w-4.5 h-4.5 flex-shrink-0 transition-colors', isActive ? 'text-primary' : 'text-muted-foreground group-hover:text-foreground')} />
      <AnimatePresence>
        {!collapsed && (
          <motion.span
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -4 }}
            transition={{ duration: 0.15 }}
            className="text-sm whitespace-nowrap flex-1 overflow-hidden"
          >
            {item.label}
          </motion.span>
        )}
      </AnimatePresence>
      {item.badge !== undefined && item.badge > 0 && !collapsed && (
        <Badge className="ml-auto h-4.5 px-1.5 text-[10px] gradient-brand text-white border-0 min-w-[18px] flex items-center justify-center">
          {item.badge}
        </Badge>
      )}
      {item.badge !== undefined && item.badge > 0 && collapsed && (
        <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
      )}
    </Link>
  );

  if (collapsed) {
    return (
      <Tooltip delayDuration={0}>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right" className="rounded-lg text-xs font-medium z-[9999]">{item.label}</TooltipContent>
      </Tooltip>
    );
  }
  return link;
}

export default function Sidebar() {
  const pathname = usePathname();
  const { isSignedIn, isLoaded } = useUser();
  const [collapsed, setCollapsed] = useState(false);
  const isStartupRadar = pathname === '/startup-radar' || pathname.startsWith('/startup-radar/');
  const [user, setUser] = useState<DbUser | null>(null);
  const [savedCount, setSavedCount] = useState<number>(0);
  const [isPro, setIsPro] = useState<boolean>(false);


  useEffect(() => {
    // Safely read client-only storage after mount to avoid hydration mismatch.
    // On Startup Radar, always force collapsed for a map-first experience.
    if (isStartupRadar) {
      setCollapsed(true);
    } else {
      setCollapsed(localStorage.getItem('sidebar_collapsed') === 'true');
    }

    // Wait for Clerk to report auth state before touching any APIs.
    if (!isLoaded) return;

    // Signed-out visitors: NEVER call the profile/plan/saved APIs. The footer
    // renders a compact account icon + Sign In slot instead of fake user data.
    if (!isSignedIn) {
      setUser(null);
      setSavedCount(0);
      setIsPro(false);
      return;
    }

    const cachedUser = sessionStorage.getItem('gohyred_user');
    if (cachedUser) setUser(JSON.parse(cachedUser));
    const cachedCount = sessionStorage.getItem('gohyred_saved_count');
    if (cachedCount) setSavedCount(parseInt(cachedCount, 10));

    // Retrieve cached isPro state to avoid visual delay
    const cachedIsPro = sessionStorage.getItem('gohyred_is_pro') === 'true';
    if (cachedIsPro) setIsPro(true);

    const loadUserAndPlan = () => {
      fetchCurrentUser().then(u => {
        if (u) { setUser(u); sessionStorage.setItem('gohyred_user', JSON.stringify(u)); }
      }).catch(() => { });

      fetchUserPlanStatus().then(data => {
        if (data && data.status) {
          const statusPro = data.status.isPro;
          setIsPro(statusPro);
          sessionStorage.setItem('gohyred_is_pro', String(statusPro));
        }
      }).catch(() => { });
    };

    loadUserAndPlan();

    window.addEventListener('profile_updated', loadUserAndPlan);
    return () => window.removeEventListener('profile_updated', loadUserAndPlan);
  }, [isLoaded, isSignedIn]);

  useEffect(() => {
    if (!user) return;
    const updateCount = () => {
      fetchSavedJobs(user._id).then(saved => {
        setSavedCount(saved.length);
        sessionStorage.setItem('gohyred_saved_count', String(saved.length));
      }).catch(() => { });
    };

    updateCount();

    window.addEventListener('saved_jobs_updated', updateCount);
    return () => window.removeEventListener('saved_jobs_updated', updateCount);
  }, [user]);

  const getInitials = () => {
    if (!user) return 'U';
    const names = user.fullName.split(' ');
    if (names.length >= 2) return `${names[0][0]}${names[1][0]}`;
    return names[0].slice(0, 2).toUpperCase();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className={cn(
        'flex items-center gap-3 px-4 h-16 border-b border-sidebar-border flex-shrink-0',
        collapsed && 'justify-center px-3'
      )}>
        <GohyredLogo href="/" variant={collapsed ? "icon" : "full"} size={collapsed ? 28 : 32} />
      </div>

      {/* Nav */}
      <div className="flex-1 overflow-y-auto py-4 px-2.5 space-y-0.5 scrollbar-thin">
        {navItems.map((item) => {
          return <NavLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} />;
        })}

        <div className="my-3 mx-1 border-t border-sidebar-border" />

        {bottomItems.map((item) => (
          <NavLink key={item.href} item={item} collapsed={collapsed} pathname={pathname} />
        ))}
      </div>

      {/* Upgrade Pro is surfaced compactly in the sidebar nav (Upgrade to Pro) */}


      {/* ── ANONYMOUS ACCOUNT CTA ─────────────────────────────────────────── */}
      {/* Small, premium, content-sized card for signed-out visitors only. It
          must never resemble the old large Upgrade-to-Pro promotional card. */}
      {isLoaded && !isSignedIn && !collapsed && (
        <div className="mx-2.5 mb-2 px-2.5 py-2.5 rounded-xl border border-sky-200/90 dark:border-sky-500/25 bg-gradient-to-b from-sky-100/80 via-sky-50/60 to-sky-100/40 dark:from-sky-950/60 dark:via-sky-900/30 dark:to-sky-950/40 shadow-[0_8px_20px_-12px_rgba(56,152,236,0.35)] dark:shadow-black/40 flex-shrink-0">
          <div className="flex items-center gap-1.5 mb-2">
            <div className="w-5 h-5 rounded-md bg-primary/10 border border-primary/20 text-primary flex items-center justify-center flex-shrink-0">
              <UserPlus className="w-3 h-3" />
            </div>
            <p className="text-xs font-bold leading-tight text-foreground">
              Create your account
            </p>
          </div>
          <p className="text-[11px] text-muted-foreground leading-snug mb-2">
            Get daily job updates &amp; personalized opportunities.
          </p>
          <div className="flex items-center gap-1.5">
            <Button
              asChild
              variant="outline"
              className="flex-1 h-7 rounded-lg px-1.5 text-[11px] font-semibold border-border/80 bg-card/60 hover:bg-accent whitespace-nowrap"
            >
              <Link href={`/sign-in?redirect_url=${encodeURIComponent(pathname)}`}>Sign In</Link>
            </Button>
            <Button
              asChild
              className="flex-[1.25] h-7 rounded-lg px-1.5 text-[11px] font-semibold gradient-brand text-white border-0 shadow-sm hover:opacity-95 whitespace-nowrap"
            >
              <Link href={`/sign-up?redirect_url=${encodeURIComponent(pathname)}`}>Create Account</Link>
            </Button>
          </div>
        </div>
      )}

      {/* User Profile */}
      <div className={cn(
        'flex items-center gap-3 p-3 border-t border-sidebar-border flex-shrink-0 bg-sidebar',
        collapsed && 'justify-center'
      )}>
        {user ? (
          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <Link href="/profile" className="flex items-center gap-3 flex-1 min-w-0 rounded-xl p-1.5 hover:bg-accent/50 transition-colors touch-auto">
                <Avatar className="w-8 h-8 flex-shrink-0 ring-2 ring-primary/20">
                  <AvatarFallback className="text-xs gradient-brand text-white font-semibold">{getInitials()}</AvatarFallback>
                </Avatar>
                <AnimatePresence>
                  {!collapsed && (
                    <motion.div
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                      className="flex-1 min-w-0"
                    >
                      <p className="text-xs font-bold truncate leading-tight flex items-center gap-1">
                        {user.fullName}
                        {isPro && <span className="text-[10px] text-amber-500 font-extrabold" title="Pro Member">★</span>}
                      </p>
                      <p className="text-[9px] text-muted-foreground truncate flex items-center gap-1.5">
                        {isPro ? <span className="text-[8px] font-bold text-amber-500 bg-amber-500/10 px-1 rounded">PRO</span> : null}
                        {user.email}
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Link>
            </TooltipTrigger>
            {collapsed && <TooltipContent side="right" className="rounded-lg text-xs z-[9999]">{user.fullName}</TooltipContent>}
          </Tooltip>
        ) : isLoaded && !isSignedIn ? (
          <Link
            href={`/sign-in?redirect_url=${encodeURIComponent(pathname)}`}
            className="flex items-center gap-3 flex-1 min-w-0 rounded-xl p-1.5 hover:bg-accent/50 transition-colors touch-auto"
          >
            <Avatar className="w-8 h-8 flex-shrink-0 ring-2 ring-primary/20">
              <AvatarFallback className="text-primary bg-primary/10 font-semibold">
                <CircleUserRound className="w-5 h-5" />
              </AvatarFallback>
            </Avatar>
            <AnimatePresence>
              {!collapsed && (
                <motion.div
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="flex-1 min-w-0"
                >
                  <p className="text-xs font-bold truncate leading-tight">Sign In</p>
                  <p className="text-[9px] text-muted-foreground truncate">Dashboard, Resume & Saved Jobs</p>
                </motion.div>
              )}
            </AnimatePresence>
          </Link>
        ) : (
          <div className="flex items-center gap-3 flex-1">
            <Skeleton className="w-8 h-8 rounded-full flex-shrink-0" />
            <AnimatePresence>
              {!collapsed && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-1 flex-1">
                  <Skeleton className="h-3 w-20" />
                  <Skeleton className="h-2.5 w-28" />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 68 : 236 }}
        transition={{ duration: 0.25, ease: [0.4, 0, 0.2, 1] }}
        className="relative hidden lg:flex flex-col h-screen sticky top-0 bg-sidebar border-r border-sidebar-border overflow-hidden flex-shrink-0"
      >
        {sidebarContent}
        <button
          onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            if (!isStartupRadar) {
              localStorage.setItem('sidebar_collapsed', String(next));
            }
          }}
          className="absolute -right-3 top-[72px] w-6 h-6 rounded-full bg-background border border-border shadow-md flex items-center justify-center hover:bg-accent hover:border-primary/30 transition-all z-20 touch-auto"
        >
          {collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
        </button>
      </motion.aside>

      {/* Mobile Bottom Nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 lg:hidden bg-background/90 backdrop-blur-xl border-t border-border/70 flex items-center justify-around px-1 py-1.5 shadow-2xl">
        {navItems.slice(0, 5).map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || (item.href !== '/jobs' && pathname.startsWith(item.href + '/'));
          const labels: Record<string, string> = {
            'Dashboard': 'Home',
            'Find Jobs': 'Jobs',
            'Saved Jobs': 'Saved',
            'Resume': 'Resume',
          };

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 py-1 px-3 rounded-xl min-w-[52px] relative transition-all duration-200',
                isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {isActive && (
                <motion.div
                  layoutId="mobile-active"
                  className="absolute inset-0 rounded-xl bg-primary/10"
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
              <Icon className="w-5 h-5 flex-shrink-0 relative z-10" />
              <span className="text-[9px] font-semibold leading-none mt-0.5 relative z-10">
                {labels[item.label] || item.label}
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="absolute top-0.5 right-1.5 w-2 h-2 rounded-full bg-primary" />
              )}
            </Link>
          );
        })}
      </nav>
    </>
  );
}
