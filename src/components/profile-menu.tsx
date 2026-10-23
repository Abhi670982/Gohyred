'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useUser, useClerk } from '@clerk/nextjs';
import {
  LayoutDashboard, User, CreditCard, Settings, LogOut, ChevronDown,
} from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { clearApiCache } from '@/lib/api-helper';

const profileActions = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/profile', label: 'My Profile', icon: User },
  { href: '/pricing', label: 'Pricing', icon: CreditCard },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

function getInitials(user: {
  firstName?: string | null;
  lastName?: string | null;
  emailAddresses?: { emailAddress?: string }[];
}) {
  if (user?.firstName && user?.lastName) {
    return `${user.firstName[0]}${user.lastName[0]}`.toUpperCase();
  }
  if (user?.firstName) return user.firstName.slice(0, 2).toUpperCase();
  const email = user?.emailAddresses?.[0]?.emailAddress || '';
  if (email) return email.slice(0, 2).toUpperCase();
  return 'US';
}

function getDisplayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  emailAddresses?: { emailAddress?: string }[];
}) {
  if (user?.firstName) return user.firstName;
  const email = user?.emailAddresses?.[0]?.emailAddress || '';
  if (email) {
    const emailName = email.split('@')[0];
    return emailName.charAt(0).toUpperCase() + emailName.slice(1);
  }
  return 'User';
}

export default function ProfileMenu() {
  const router = useRouter();
  const { isSignedIn, user } = useUser();
  const { signOut } = useClerk();
  const [isPro, setIsPro] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!isSignedIn) return;
    try {
      if (sessionStorage.getItem('gohyred_is_pro') === 'true') setIsPro(true);
    } catch {}
  }, [isSignedIn]);

  const handleSignOut = async () => {
    if (typeof window !== 'undefined') {
      clearApiCache();
      sessionStorage.clear();
    }
    await signOut();
    router.push('/');
  };

  if (!isSignedIn) return null;

  const fullName = user?.fullName || getDisplayName(user);

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Open account menu"
          className="flex items-center gap-1 rounded-xl px-1.5 py-1 hover:bg-accent/80 active:bg-accent transition-colors min-h-[40px] select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="w-8 h-8 ring-1 ring-border/70">
            <AvatarImage src={user?.imageUrl} alt={fullName} />
            <AvatarFallback className="text-xs bg-primary/10 text-primary font-semibold">
              {getInitials(user)}
            </AvatarFallback>
          </Avatar>
          <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="w-64 max-w-[calc(100vw-24px)] rounded-2xl p-1.5 shadow-2xl border border-border/80 dark:border-white/10 bg-popover/98 dark:bg-[#0B0F17]/98 backdrop-blur-xl z-[13000]"
      >
        {/* Account header */}
        <div className="flex items-center gap-3 px-3 py-2.5 mb-1 bg-muted/50 dark:bg-white/[0.04] rounded-xl border border-border/40 dark:border-white/5">
          <Avatar className="w-9 h-9 border border-border/60 dark:border-white/10">
            <AvatarImage src={user?.imageUrl} alt={fullName} />
            <AvatarFallback className="text-xs bg-primary/15 text-primary font-bold">
              {getInitials(user)}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate leading-tight text-foreground">{fullName}</p>
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {user?.emailAddresses?.[0]?.emailAddress}
            </p>
          </div>
          {mounted && isPro && (
            <span className="text-[10px] font-bold text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded-full shrink-0">
              PRO
            </span>
          )}
        </div>

        {/* Exactly five actions — Dashboard, My Profile, Pricing, Settings, Sign Out */}
        <div className="p-1 space-y-0.5">
          {profileActions.map((action) => {
            const Icon = action.icon;
            return (
              <DropdownMenuItem
                key={action.href}
                asChild
                className="rounded-xl px-3 py-2 text-sm font-medium text-foreground/90 hover:text-foreground focus:text-foreground focus:bg-accent/80 dark:focus:bg-white/[0.06] cursor-pointer transition-colors"
              >
                <Link href={action.href} className="flex items-center w-full">
                  <Icon className="w-4 h-4 mr-2.5 text-muted-foreground" />
                  {action.label}
                </Link>
              </DropdownMenuItem>
            );
          })}
        </div>

        <DropdownMenuSeparator className="my-1 bg-border/60 dark:bg-white/10" />

        <div className="p-1">
          <DropdownMenuItem
            onClick={handleSignOut}
            className="rounded-xl px-3 py-2 text-sm font-medium text-destructive focus:text-destructive focus:bg-destructive/10 hover:bg-destructive/10 cursor-pointer transition-colors"
          >
            <span className="flex items-center w-full">
              <LogOut className="w-4 h-4 mr-2.5" />
              Sign Out
            </span>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}