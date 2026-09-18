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

  if (useKeysetMode) {
    if (!hasNext && currentPage <= 1) return null;
  } else if (!totalJobs || !totalPages || totalPages <= 0) {
    return null;
  }

  const isPrevDisabled = currentPage <= 1 || isLoading;
  const isNextDisabled = useKeysetMode
    ? (!hasNext || isLoading)
    : (currentPage >= (totalPages ?? 1) || isLoading);

  return (
    <div
      className={cn(
        "w-full my-8 p-4 sm:px-6 rounded-2xl border border-border/50 bg-card/30 backdrop-blur-sm shadow-sm transition-all",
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
            className="rounded-xl h-9 px-3.5 sm:px-4 text-xs sm:text-sm font-medium border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 sm:gap-1.5 transition-colors"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-4 h-4 shrink-0" />
            <span>Previous</span>
          </Button>
        </div>

        {/* Center: Page Indicator */}
        <div className="flex items-center justify-center text-center">
          <p className="text-xs sm:text-sm font-semibold text-foreground tracking-tight select-none flex items-center gap-2">
            {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary shrink-0" />}
            {useKeysetMode ? (
              <span>
                Page <strong className="font-bold text-foreground">{currentPage}</strong>
                {!hasNext && <span className="text-muted-foreground font-normal"> — end of results</span>}
              </span>
            ) : (
              <span>
                Page <strong className="font-bold text-foreground">{currentPage}</strong> of{' '}
                <strong className="font-bold text-foreground">{totalPages}</strong>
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
            className="rounded-xl h-9 px-3.5 sm:px-4 text-xs sm:text-sm font-medium border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 sm:gap-1.5 transition-colors"
            aria-label="Next page"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </Button>
        </div>
      </div>
    </div>
  );
}
