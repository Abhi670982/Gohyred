'use client';

import { Loader2 } from 'lucide-react';

/**
 * Centered floating map loading overlay with glassmorphism card badge
 */
export function MapLoadingOverlay() {
  return (
    <div className="absolute inset-0 z-20 bg-background/60 backdrop-blur-md flex items-center justify-center pointer-events-none">
      <div className="flex flex-col items-center gap-3 px-6 py-4 rounded-2xl bg-card/95 border border-border/80 shadow-lg pointer-events-auto">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-sm font-semibold text-foreground">Loading startups...</p>
      </div>
    </div>
  );
}

/**
 * Right sidebar skeleton placeholder card list with high-contrast light mode styling
 */
export function SidebarSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="p-3 rounded-xl border border-slate-200/90 dark:border-border/60 bg-slate-100/80 dark:bg-card/40 animate-pulse shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-slate-300/80 dark:bg-slate-700/60" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-3/4 rounded-md bg-slate-300/80 dark:bg-slate-700/60" />
              <div className="h-2.5 w-1/2 rounded-md bg-slate-200 dark:bg-slate-800/60" />
            </div>
          </div>
          <div className="flex gap-2 mt-2.5 ml-[46px]">
            <div className="h-4 w-16 rounded-full bg-slate-200 dark:bg-slate-800/60" />
            <div className="h-4 w-12 rounded-full bg-slate-200 dark:bg-slate-800/60" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Grid view skeleton placeholder grid
 */
export function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="p-4 rounded-2xl border border-slate-200/90 dark:border-border/60 bg-slate-100/80 dark:bg-card/40 animate-pulse shadow-xs space-y-3"
        >
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-300/80 dark:bg-slate-700/60" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-3/4 rounded-md bg-slate-300/80 dark:bg-slate-700/60" />
              <div className="h-2.5 w-1/2 rounded-md bg-slate-200 dark:bg-slate-800/60" />
            </div>
          </div>
          <div className="flex gap-1.5 pt-1">
            <div className="h-5 w-14 rounded-full bg-slate-200 dark:bg-slate-800/60" />
            <div className="h-5 w-16 rounded-full bg-slate-200 dark:bg-slate-800/60" />
          </div>
          <div className="pt-2 border-t border-slate-200/60 dark:border-border/40">
            <div className="h-4 w-20 rounded-full bg-slate-200 dark:bg-slate-800/60" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Job pulse drawer / popup skeleton placeholder list
 */
export function JobPulseSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="p-3 rounded-xl border border-slate-200/90 dark:border-border/60 bg-slate-100/80 dark:bg-card/40 animate-pulse shadow-xs"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-300/80 dark:bg-slate-700/60" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-3/4 rounded-md bg-slate-300/80 dark:bg-slate-700/60" />
              <div className="h-2.5 w-1/2 rounded-md bg-slate-200 dark:bg-slate-800/60" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
