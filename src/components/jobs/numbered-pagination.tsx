'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, Loader2, MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface NumberedPaginationProps {
  /** Current page (1-based). */
  currentPage: number;
  /**
   * Highest page the UI may show as a concrete number. Under keyset
   * pagination the server never reports an exact total (no COUNT), so this
   * must NEVER be a guessed endpoint — pass:
   *  - total pages, when the legacy total mode genuinely provides it, or
   *  - the highest page that the cursor state has actually proven exists
   *    (currentPage + 1 when hasNext, currentPage otherwise).
   */
  maxKnownPage: number;
  /** Server truth for "a next page exists". */
  hasNext?: boolean;
  isLoading?: boolean;
  /** Minimum pages to render as concrete numbers when no total is known. */
  minWindow?: number;
  onPageChange: (page: number) => void;
  className?: string;
}

/** One page number or the truncation ellipsis. */
type PageItem = { kind: 'page'; page: number } | { kind: 'ellipsis' } | { kind: 'lead-ellipsis' };

/**
 * Build an honest window from REAL state only:
 *   [1] [ … ] [n-1] [n]  — page 1 always reachable, current page window,
 *   maxKnownPage attested by the caller (never a guessed endpoint).
 */
function buildPageItems(current: number, maxKnown: number, minWindow: number): PageItem[] {
  const max = Math.max(1, maxKnown);
  if (max <= Math.max(7, minWindow)) {
    // Small attested range → render every real page.
    return Array.from({ length: max }, (_, i) => ({ kind: 'page' as const, page: i + 1 }));
  }
  const items: PageItem[] = [{ kind: 'page', page: 1 }];
  const windowStart = Math.max(2, current - 1);
  const windowEnd = Math.min(max - 1, current + 1);

  if (windowStart > 2) items.push({ kind: 'lead-ellipsis' });
  for (let p = windowStart; p <= windowEnd; p++) {
    items.push({ kind: 'page', page: p });
  }
  if (windowEnd < max - 1) items.push({ kind: 'ellipsis' });
  
  items.push({ kind: 'page', page: max });
  return items;
}

/**
 * Premium numbered pagination shared by Company Careers and Job Portals.
 * Keyset-safe: renders only attested pages (no invented totals, no COUNT).
 */
export function NumberedPagination({
  currentPage,
  maxKnownPage,
  hasNext,
  isLoading = false,
  minWindow = 3,
  onPageChange,
  className,
}: NumberedPaginationProps) {
  const pages = buildPageItems(currentPage, maxKnownPage, minWindow);
  const isPrevDisabled = currentPage <= 1 || isLoading;
  const isNextDisabled = (typeof hasNext === 'boolean' ? !hasNext : currentPage >= maxKnownPage) || isLoading;

  const scrollToTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <nav
      aria-label="Jobs pagination"
      className={cn('flex items-center justify-center gap-1.5 pt-5 mt-1 select-none', className)}
    >
      {/* Previous */}
      <Button
        variant="outline"
        size="sm"
        onClick={() => { scrollToTop(); onPageChange(currentPage - 1); }}
        disabled={isPrevDisabled}
        className="rounded-lg h-8 px-2.5 text-xs font-medium gap-1 border-border/60 disabled:opacity-40"
        aria-label="Previous page"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
        <span className="max-sm:hidden">Previous</span>
      </Button>

      {/* Numbered pages (real state only) */}
      <div className="flex items-center gap-1" role="tablist">
        {pages.map((item, idx) =>
          item.kind === 'ellipsis' || item.kind === 'lead-ellipsis' ? (
            <span
              key={`ellipsis-${idx}`}
              className="w-6 h-8 inline-flex items-center justify-center text-muted-foreground"
              aria-hidden="true"
            >
              <MoreHorizontal className="w-4 h-4" />
            </span>
          ) : (
            <button
              key={`page-${item.page}`}
              type="button"
              aria-label={`Go to page ${item.page}`}
              aria-current={item.page === currentPage ? 'page' : undefined}
              disabled={isLoading}
              onClick={() => {
                if (item.page === currentPage) return;
                scrollToTop();
                onPageChange(item.page);
              }}
              className={cn(
                'h-8 min-w-8 px-1.5 rounded-lg text-xs font-medium transition-colors',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                item.page === currentPage
                  ? 'gradient-brand text-white shadow-sm font-semibold'
                  : 'text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              {item.page}
            </button>
          )
        )}
      </div>

      {/* Next */}
      <Button
        variant="outline"
        size="sm"
        onClick={() => { scrollToTop(); onPageChange(currentPage + 1); }}
        disabled={isNextDisabled}
        className="rounded-lg h-8 px-2.5 text-xs font-medium gap-1 border-border/60 disabled:opacity-40"
        aria-label="Next page"
      >
        <span className="max-sm:hidden">Next</span>
        <ChevronRight className="w-3.5 h-3.5" />
      </Button>

      {/* End-of-results marker — shown only when the API attests no more pages */}
      {hasNext === false && !isLoading && (
        <span className="max-sm:hidden ml-1 text-[11px] text-muted-foreground/80 whitespace-nowrap">
          end of results
        </span>
      )}

      {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />}
    </nav>
  );
}

export default NumberedPagination;
