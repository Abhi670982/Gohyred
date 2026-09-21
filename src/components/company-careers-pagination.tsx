'use client';

import React from 'react';
import { NumberedPagination } from '@/components/jobs/numbered-pagination';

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
 *  - Keyset mode (hasNext provided): premium numbered control rendering only
 *    pages attested by cursor state (current, plus next when hasNext). No
 *    COUNT query and no invented totals.
 *  - Legacy total mode (totalPages/totalJobs provided): simple bar unchanged.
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

  // Legacy total mode needs a real total to render at all.
  if (!useKeysetMode && (!totalJobs || !totalPages || totalPages <= 0)) {
    return null;
  }

  // ── Keyset mode → premium numbered control (cursor-state attested only) ──
  if (useKeysetMode) {
    return (
      <NumberedPagination
        currentPage={currentPage}
        maxKnownPage={hasNext ? currentPage + 1 : currentPage}
        hasNext={hasNext}
        isLoading={isLoading}
        onPageChange={onPageChange}
        className={className}
      />
    );
  }

  // ── Legacy total mode (unchanged simple bar) ─────────────────────────────
  const isPrevDisabled = currentPage <= 1 || isLoading;
  const isNextDisabled = currentPage >= (totalPages ?? 1) || isLoading;

  return (
    <div
      className={
        'w-full my-6 px-4 py-2.5 rounded-xl border border-border/60 bg-card/40 shadow-sm ' +
        (className ?? '')
      }
    >
      <div className="grid grid-cols-3 items-center w-full gap-2">
        <div className="flex justify-start">
          <button
            type="button"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={isPrevDisabled}
            className="rounded-lg h-8 px-3 text-xs font-medium border border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 transition-colors"
            aria-label="Previous page"
          >
            <span>Previous</span>
          </button>
        </div>

        <div className="flex items-center justify-center text-center">
          <p className="text-xs font-medium text-muted-foreground tracking-tight select-none flex items-center gap-1.5 whitespace-nowrap">
            <span>
              Page <strong className="font-semibold text-foreground">{currentPage}</strong> of{' '}
              <strong className="font-semibold text-foreground">{totalPages}</strong>
            </span>
          </p>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={isNextDisabled}
            className="rounded-lg h-8 px-3 text-xs font-medium border border-border/60 hover:bg-accent/60 disabled:opacity-40 select-none touch-auto flex items-center gap-1 transition-colors"
            aria-label="Next page"
          >
            <span>Next</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default CompanyCareersPagination;
