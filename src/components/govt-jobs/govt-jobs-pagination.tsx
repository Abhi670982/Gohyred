"use client";

import React from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";

interface GovtJobsPaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  isLoading?: boolean;
  className?: string;
}

export function GovtJobsPagination({
  currentPage,
  totalPages,
  onPageChange,
  pageSize = 10,
  onPageSizeChange,
  isLoading = false,
  className = "",
}: GovtJobsPaginationProps) {
  // If only 1 page, don't show pagination
  if (totalPages <= 1) return null;

  const max = Math.max(1, totalPages);

  // Generate page numbers with 1 sibling ahead and behind, ellipsis, and fixed first/last:
  // Page 1: [1, 2, '...', max]
  // Page 2: [1, 2, 3, '...', max]
  // Page 3: [1, 2, 3, 4, '...', max]
  // Middle: [1, '...', curr-1, curr, curr+1, '...', max]
  const getPageNumbers = (): (number | "ellipsis")[] => {
    if (max <= 5) {
      return Array.from({ length: max }, (_, i) => i + 1);
    }

    const pages: (number | "ellipsis")[] = [];

    if (currentPage <= 3) {
      // Near start: 1, 2, ..., max (or 1, 2, 3, ..., max)
      const endPage = Math.min(currentPage + 1, max);
      for (let i = 1; i <= endPage; i++) {
        pages.push(i);
      }
      if (endPage < max - 1) {
        pages.push("ellipsis");
      }
      if (endPage < max) {
        pages.push(max);
      }
    } else if (currentPage >= max - 2) {
      // Near end: 1, ..., max-2, max-1, max
      pages.push(1);
      const startPage = Math.max(1, currentPage - 1);
      if (startPage > 2) {
        pages.push("ellipsis");
      }
      for (let i = startPage; i <= max; i++) {
        if (!pages.includes(i)) {
          pages.push(i);
        }
      }
    } else {
      // In middle: 1, ..., curr-1, curr, curr+1, ..., max
      pages.push(1);
      pages.push("ellipsis");
      pages.push(currentPage - 1);
      pages.push(currentPage);
      pages.push(currentPage + 1);
      pages.push("ellipsis");
      pages.push(max);
    }

    return pages;
  };

  const pages = getPageNumbers();

  const handlePrev = () => {
    if (currentPage > 1) {
      onPageChange(currentPage - 1);
    }
  };

  const handleNext = () => {
    if (currentPage < max) {
      onPageChange(currentPage + 1);
    }
  };

  return (
    <nav
      className={`w-full flex items-center justify-center pt-6 pb-2 select-none overflow-hidden [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${className}`}
      aria-label="Government jobs pagination"
    >
      {/* Center: Previous + Page Numbers + Next (Compact & responsive, no overflow scrollbar) */}
      <div className="flex items-center gap-1 sm:gap-1.5 flex-nowrap justify-center shrink-0">
        {/* Previous: Icon-only on mobile, full label on tablet/desktop */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handlePrev}
          disabled={currentPage <= 1 || isLoading}
          aria-label="Previous page"
          className="shrink-0 rounded-xl h-8 w-8 sm:w-auto px-0 sm:px-3 text-xs font-semibold gap-1 border-border/70 hover:bg-accent disabled:opacity-40 cursor-pointer flex items-center justify-center"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">Previous</span>
        </Button>

        {/* Numbered buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-nowrap shrink-0">
          {pages.map((item, idx) => {
            if (item === "ellipsis") {
              return (
                <span
                  key={`ellipsis-${idx}`}
                  className="w-4 sm:w-6 h-8 shrink-0 inline-flex items-center justify-center text-muted-foreground text-xs"
                  aria-hidden="true"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
                </span>
              );
            }

            const isCurrent = item === currentPage;

            return (
              <button
                key={`page-${item}`}
                type="button"
                onClick={() => onPageChange(item)}
                disabled={isLoading}
                aria-current={isCurrent ? "page" : undefined}
                className={`w-7 sm:w-8 h-8 shrink-0 rounded-lg text-xs font-semibold transition-all flex items-center justify-center cursor-pointer ${
                  isCurrent
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-muted-foreground hover:text-foreground hover:bg-accent"
                }`}
              >
                {item}
              </button>
            );
          })}
        </div>

        {/* Next: Icon-only on mobile, full label on tablet/desktop */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleNext}
          disabled={currentPage >= max || isLoading}
          aria-label="Next page"
          className="shrink-0 rounded-xl h-8 w-8 sm:w-auto px-0 sm:px-3 text-xs font-semibold gap-1 border-border/70 hover:bg-accent disabled:opacity-40 cursor-pointer flex items-center justify-center"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="w-4 h-4" />
        </Button>
      </div>
    </nav>
  );
}
