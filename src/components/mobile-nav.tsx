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
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-[6000] bg-background/95 dark:bg-zinc-950/98 backdrop-blur-xl border-t border-border/80 dark:border-zinc-800/80 shadow-2xl px-2 py-1.5 flex items-center justify-around pointer-events-auto">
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
            className={cn(
              "flex flex-col items-center justify-center py-1 px-2.5 rounded-xl transition-all min-w-[56px]",
              isActive
                ? "text-primary font-semibold bg-primary/10"
                : "text-muted-foreground hover:text-foreground hover:bg-muted/40"
            )}
          >
            <Icon className={cn("w-5 h-5 transition-colors", isActive ? "text-primary" : "text-muted-foreground")} />
            <span className="text-[10px] mt-0.5 tracking-tight font-medium">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
