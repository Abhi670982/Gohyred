'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface CompanyCareersPaginationProps {
  currentPage: number;
  /** Total pages — only used in total-based (legacy) mode. Optional. */
  totalPages?: number;
  /** Total jobs — only used in total-based (legacy) mode. Optional. */
  totalJobs?: number;
  /** Has-next-page flag from keyset pagination (cursor mode). Preferred. */
  hasNext?: boolean;
  limit?: number;
  isLoading?: boolean;
  onPageChange: (page: number) => void;
  className?: string;
}

/**
 * Pagination control supporting BOTH modes:
 *  - Legacy total mode (totalPages/totalJobs provided) — unchanged behavior.
 *  - Keyset mode (hasNext provided): "Page N" with no total. The next button
 *    is driven purely by the API's hasNext flag, so no COUNT query is needed.
 */
export function CompanyCareersPagination({
  currentPage,
  totalPages,
  totalJobs,
  hasNext,
  limit = 20,
  isLoading = false,
  onPageChange,
  className,
}: CompanyCareersPaginationProps) {
  const useKeysetMode = typeof hasNext === 'boolean';

  if (!useKeysetMode && (!totalJobs || !totalPages || totalPages <= 0)) {
    return null;
  }

  const isPrevDisabled = currentPage <= 1 || isLoading;
  const isNextDisabled = useKeysetMode
    ? (!hasNext || isLoading)
    : (currentPage >= (totalPages ?? 1) || isLoading);

  return (
    <nav
      aria-label="Jobs pagination"
      className={cn(
        "w-full my-6 px-4 py-2.5 rounded-xl border border-border/60 bg-card/40 shadow-sm",
        className
      )}
    >
      <div className="grid grid-cols-3 items-center w-full gap-2">
        {/* Left: Previous Button */}
        <div className="flex justify-start">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={isPrevDisabled}
            className="rounded-lg h-8 px-3 text-xs font-medium border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 transition-colors"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Previous</span>
          </Button>
        </div>

        {/* Center: Page Indicator */}
        <div className="flex items-center justify-center text-center">
          <p className="text-xs font-medium text-muted-foreground tracking-tight select-none flex items-center gap-1.5 whitespace-nowrap">
            {isLoading && <Loader2 className="w-3 h-3 animate-spin text-primary shrink-0" />}
            {useKeysetMode ? (
              <span>
                Page <strong className="font-semibold text-foreground">{currentPage}</strong>
                {!hasNext && !isLoading && <span className="font-normal"> — end of results</span>}
              </span>
            ) : (
              <span>
                Page <strong className="font-semibold text-foreground">{currentPage}</strong> of{' '}
                <strong className="font-semibold text-foreground">{totalPages}</strong>
              </span>
            )}
          </p>
        </div>

        {/* Right: Next Button */}
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={isNextDisabled}
            className="rounded-lg h-8 px-3 text-xs font-medium border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 transition-colors"
            aria-label="Next page"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </Button>
        </div>
      </div>
    </nav>
  );
}
