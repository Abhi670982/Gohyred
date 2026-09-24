import { Loader2, Rocket, SlidersHorizontal, Map } from 'lucide-react';
import { SidebarSkeleton } from '@/components/startup-radar/startup-loading';

export default function StartupRadarLoading() {
  return (
    <main className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-background">
      {/* ─── Skeleton Controls Bar ────────────────────────────────────────── */}
      <div className="flex-shrink-0 border-b border-border/60 dark:border-white/10 bg-card/60 dark:bg-[#0B0F17]/80 backdrop-blur-md relative z-10">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-4 py-2 lg:px-6 lg:py-2.5">
          {/* Mobile Layout Skeleton */}
          <div className="flex flex-col gap-2 lg:hidden animate-pulse">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span className="text-[17px] font-bold text-foreground">Startup Radar</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="h-7 w-14 rounded-lg bg-muted/60" />
                <div className="h-7 w-16 rounded-lg bg-muted/60" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-8.5 flex-1 rounded-lg bg-muted/50" />
              <div className="h-8.5 w-20 rounded-lg bg-muted/50" />
              <div className="h-8.5 w-18 rounded-lg bg-muted/50" />
            </div>
          </div>

          {/* Desktop Layout Skeleton */}
          <div className="hidden lg:flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                </span>
                <span className="text-base font-bold tracking-tight text-foreground">Startup Radar</span>
              </div>
              <div className="w-px h-4 bg-border/60 dark:bg-white/10 mx-0.5" />
              <div className="h-8.5 w-28 rounded-lg bg-muted/50 animate-pulse" />
              <div className="h-8.5 w-32 rounded-lg bg-muted/50 animate-pulse" />
              <div className="h-8.5 w-24 rounded-lg bg-muted/50 animate-pulse" />
            </div>

            <div className="flex items-center gap-2">
              <div className="h-8.5 w-52 xl:w-64 rounded-lg bg-muted/50 animate-pulse" />
              <div className="h-8.5 w-28 rounded-lg bg-muted/50 animate-pulse" />
              <div className="h-8.5 w-20 rounded-lg bg-muted/50 animate-pulse" />
            </div>
          </div>
        </div>
      </div>

      {/* ─── Map & Interactive Area Skeleton ──────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        <div className="flex-1 relative min-w-0 min-h-0 overflow-hidden bg-muted/15 flex items-center justify-center">
          {/* Subtle Grid Map Canvas Indicator */}
          <div className="absolute inset-0 opacity-20 bg-[radial-gradient(#38bdf8_1px,transparent_1px)] [background-size:24px_24px] pointer-events-none" />

          {/* Center Map Loading Pill */}
          <div className="relative z-10 flex items-center gap-2.5 px-4 py-2 rounded-full bg-card/90 dark:bg-[#0B0F17]/90 border border-border/80 dark:border-white/10 shadow-lg backdrop-blur-md animate-pulse">
            <Loader2 className="w-4 h-4 text-primary animate-spin" />
            <span className="text-xs font-semibold text-foreground">Loading Delhi NCR Startup Radar...</span>
          </div>
        </div>

        {/* Desktop Sidebar Placeholder */}
        <div className="hidden lg:flex flex-col h-full min-h-0 bg-card/30 border-l border-border/60 w-80 lg:w-96 flex-shrink-0">
          <SidebarSkeleton />
        </div>
      </div>
    </main>
  );
}
