'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Briefcase, Radar, Bookmark, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

const mobileNavItems = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/jobs', label: 'Jobs', icon: Briefcase },
  { href: '/startup-radar', label: 'Radar', icon: Radar },
  { href: '/jobs/saved', label: 'Saved', icon: Bookmark },
  { href: '/resume', label: 'Resume', icon: FileText },
];

export default function MobileBottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="lg:hidden fixed bottom-0 left-0 right-0 z-[6000] bg-background/95 dark:bg-zinc-950/98 backdrop-blur-xl border-t border-border/80 dark:border-zinc-800/80 shadow-2xl px-1 sm:px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around pointer-events-auto"
      role="navigation"
      aria-label="Mobile Navigation"
    >
      {mobileNavItems.map((item) => {
        const Icon = item.icon;
        const isActive = pathname === item.href || (
          item.href !== '/jobs' && 
          item.href !== '/dashboard' && 
          pathname.startsWith(item.href + '/')
        );

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? 'page' : undefined}
            className={cn(
              "flex flex-col items-center justify-center flex-1 min-w-0 max-w-[76px] py-1 px-1 sm:px-2 rounded-xl transition-all min-h-[44px]",
              isActive
                ? "text-primary font-semibold bg-primary/10"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            )}
          >
            <Icon className={cn("w-5 h-5 shrink-0 transition-colors", isActive ? "text-primary" : "text-muted-foreground")} />
            <span className="text-[10px] mt-0.5 tracking-tight font-medium truncate max-w-full text-center leading-tight">
              {item.label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
