'use client';

import Link from 'next/link';
import { Zap, Building2, Loader2, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import StartupCard from './startup-card';
import { SidebarSkeleton } from './startup-loading';
import type { Startup } from './startup-card';
import { cn } from '@/lib/utils';

interface StartupSidebarProps {
  startups: Startup[];
  selectedStartup: Startup | null;
  onSelectStartup: (s: Startup) => void;
  loading: boolean;
  initialLoaded?: boolean;
  hiringStartups: Startup[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  isOpen?: boolean;
  onToggle?: () => void;
  onOpenSubmitModal?: () => void;
}

export default function StartupSidebar({
  startups, selectedStartup, onSelectStartup, loading, initialLoaded = true, hiringStartups,
  hasMore = false, loadingMore = false, onLoadMore,
  isOpen = true, onToggle, onOpenSubmitModal,
}: StartupSidebarProps) {
  const isPending = loading && !initialLoaded;

  return (
    <div
      className={cn(
        "hidden lg:flex flex-col h-full min-h-0 bg-card/30 border-l border-border/60 transition-all duration-300 ease-in-out relative flex-shrink-0",
        isOpen ? "w-80 lg:w-96 opacity-100" : "w-0 opacity-0 border-l-0 overflow-hidden pointer-events-none"
      )}
    >
      {/* Startup List — scrolls independently */}
      <div className="flex-1 overflow-y-auto scrollbar-thin min-h-0 w-80 lg:w-96">
        <div className="p-3 border-b border-border/40 sticky top-0 bg-card/95 backdrop-blur-sm z-10 flex items-center justify-between">
          {isPending ? (
            <p className="text-xs font-semibold text-foreground">Loading startups...</p>
          ) : (
            <div>
              <p className="text-sm font-bold text-foreground">
                {startups.length} Startups
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {hiringStartups.length > 0 ? (
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    {hiringStartups.length} hiring now
                  </span>
                ) : (
                  'None currently hiring'
                )}
              </p>
            </div>
          )}

          {onToggle && (
            <button
              onClick={onToggle}
              className="p-1.5 rounded-xl hover:bg-muted/60 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title="Collapse sidebar"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
        {isPending ? (
          <SidebarSkeleton />
        ) : startups.length === 0 ? (
          <div className="text-center py-8 px-4">
            <Building2 className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-xs text-muted-foreground">No startups found</p>
          </div>
        ) : (
          <div className="p-2 space-y-1">
            {startups.map(startup => (
              <StartupCard
                key={startup.id}
                startup={startup}
                isSelected={selectedStartup?.id === startup.id}
                onClick={() => onSelectStartup(startup)}
                variant="sidebar"
              />
            ))}

            {/* Load More */}
            {hasMore && (
              <div className="pt-2 pb-4">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full h-8 rounded-xl text-xs gap-1.5"
                  disabled={loadingMore}
                  onClick={onLoadMore}
                >
                  {loadingMore ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Loading...
                    </>
                  ) : (
                    'Load More'
                  )}
                </Button>
              </div>
            )}

            {/* Contextual Secondary Trigger: Submit Startup Banner */}
            {onOpenSubmitModal && (
              <div className="mt-4 p-3 rounded-xl bg-primary/5 border border-primary/20 text-center space-y-1.5">
                <p className="text-xs font-semibold text-foreground">Own a startup in Delhi NCR?</p>
                <p className="text-[10px] text-muted-foreground">List your company on JobFusion Startup Radar.</p>
                <Button
                  type="button"
                  onClick={onOpenSubmitModal}
                  variant="outline"
                  size="sm"
                  className="w-full text-xs h-7 rounded-lg border-primary/30 text-primary hover:bg-primary/10 transition-colors"
                >
                  Submit Your Startup
                </Button>
              </div>
            )}

          </div>
        )}
      </div>
    </div>
  );
}
