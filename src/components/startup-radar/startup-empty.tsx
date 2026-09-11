'use client';

import { Building2, AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function EmptyState({ hasFilters, onClearFilters }: { hasFilters: boolean; onClearFilters?: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
        <Building2 className="w-8 h-8 text-muted-foreground" />
      </div>
      <h3 className="font-bold text-base text-foreground mb-1">
        {hasFilters ? 'No startups match your filters' : 'No startups found in Delhi NCR'}
      </h3>
      <p className="text-sm text-muted-foreground max-w-xs mb-4">
        {hasFilters
          ? 'Try adjusting or clearing your search filters to see more results.'
          : 'Check back soon as new startups are added regularly.'}
      </p>
      {hasFilters && onClearFilters && (
        <Button onClick={onClearFilters} variant="outline" size="sm" className="rounded-xl text-xs">
          Clear Filters
        </Button>
      )}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="w-16 h-16 rounded-2xl bg-amber-500/10 flex items-center justify-center mb-4">
        <AlertTriangle className="w-8 h-8 text-amber-500" />
      </div>
      <h3 className="font-bold text-base text-foreground mb-1">Unable to load Startup Radar</h3>
      <p className="text-sm text-muted-foreground max-w-xs mb-4">{message}</p>
      <Button onClick={onRetry} variant="outline" size="sm" className="rounded-xl gap-1.5 text-xs">
        <RefreshCw className="w-3.5 h-3.5" /> Try again
      </Button>
    </div>
  );
}
