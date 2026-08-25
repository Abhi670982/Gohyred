'use client';

import { Loader2 } from 'lucide-react';

export function MapLoadingOverlay() {
  return (
    <div className="absolute inset-0 z-20 bg-background/60 backdrop-blur-sm flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-sm text-muted-foreground">Loading startups...</p>
      </div>
    </div>
  );
}

export function SidebarSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="p-3 rounded-xl border border-border/40 animate-pulse">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-muted/60" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-3/4 rounded bg-muted/60" />
              <div className="h-2.5 w-1/2 rounded bg-muted/40" />
            </div>
          </div>
          <div className="flex gap-2 mt-2 ml-[46px]">
            <div className="h-4 w-16 rounded-full bg-muted/40" />
            <div className="h-4 w-12 rounded-full bg-muted/40" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="card-premium p-4 animate-pulse">
          <div className="flex items-start gap-3 mb-3">
            <div className="w-10 h-10 rounded-xl bg-muted/60" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3.5 w-3/4 rounded bg-muted/60" />
              <div className="h-2.5 w-1/2 rounded bg-muted/40" />
            </div>
          </div>
          <div className="flex gap-1.5 mb-3">
            <div className="h-5 w-14 rounded-full bg-muted/40" />
            <div className="h-5 w-16 rounded-full bg-muted/40" />
          </div>
          <div className="pt-2 border-t border-border/40">
            <div className="h-4 w-20 rounded-full bg-muted/40" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function JobPulseSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="p-3 rounded-xl border border-border/40 animate-pulse">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-muted/60" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-3/4 rounded bg-muted/60" />
              <div className="h-2.5 w-1/2 rounded bg-muted/40" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
