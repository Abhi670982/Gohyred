'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import {
  Search, Map, LayoutGrid, ArrowLeft, X, Loader2, ChevronUp, Building2, Moon, Sun
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import StartupCard from '@/components/startup-radar/startup-card';
import StartupFilters, { FUNDING_STAGE_MAP } from '@/components/startup-radar/startup-filters';
import StartupSidebar from '@/components/startup-radar/startup-sidebar';
import StartupDetailPanel from '@/components/startup-radar/startup-detail-panel';
import { MapLoadingOverlay } from '@/components/startup-radar/startup-loading';
import { EmptyState, ErrorState } from '@/components/startup-radar/startup-empty';
import type { Startup } from '@/components/startup-radar/startup-card';

const StartupMap = dynamic(() => import('@/components/startup-radar/startup-map'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-card/30 rounded-2xl border border-border/60 flex items-center justify-center">
      <Loader2 className="w-8 h-8 text-primary animate-spin" />
    </div>
  ),
});

/* ─── Types ─────────────────────────────────────────────────────────────── */

interface ApiResponse {
  success: boolean;
  data: Startup[];
  pagination: { page: number; limit: number; totalCount: number; totalPages: number };
  error?: string;
}

const DELHI_NCR_CENTER: [number, number] = [28.6139, 77.2090];

/* ─── Page ──────────────────────────────────────────────────────────────── */

export default function StartupRadarPage() {
  const [startups, setStartups] = useState<Startup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'map' | 'grid'>('map');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [selectedArea, setSelectedArea] = useState('All Areas');
  const [selectedSector, setSelectedSector] = useState('All Sectors');
  const [selectedFunding, setSelectedFunding] = useState('All Stages');
  const [selectedHiring, setSelectedHiring] = useState('All Startups');
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [selectedStartup, setSelectedStartup] = useState<Startup | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showMobileList, setShowMobileList] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  /* ─── Fetch ─────────────────────────────────────────────────────────────── */

  const fetchStartups = useCallback(async (page = 1, append = false) => {
    if (page === 1) {
      setLoading(true);
      setError(null);
    } else {
      setLoadingMore(true);
    }
    try {
      const params = new URLSearchParams();
      if (activeSearch) params.set('search', activeSearch);
      if (selectedArea !== 'All Areas') params.set('area', selectedArea);
      if (selectedSector !== 'All Sectors') params.set('sector', selectedSector);
      if (selectedFunding !== 'All Stages') {
        const stage = FUNDING_STAGE_MAP[selectedFunding];
        if (stage) params.set('fundingStage', stage);
      }
      if (selectedHiring === 'Hiring Now') params.set('hiring', 'true');
      params.set('page', String(page));
      params.set('limit', '20');

      const res = await fetch(`/api/map/startups?${params}`);
      const data: ApiResponse = await res.json();

      if (data.success) {
        setStartups(prev => append ? [...prev, ...data.data] : data.data);
        setTotalPages(data.pagination.totalPages);
        setTotalCount(data.pagination.totalCount);
        setCurrentPage(data.pagination.page);
      } else {
        setError(data.error || 'Failed to load startups');
      }
    } catch {
      setError('Unable to load Startup Radar. Please try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [activeSearch, selectedArea, selectedSector, selectedFunding, selectedHiring]);

  useEffect(() => { fetchStartups(1); }, [fetchStartups]);

  /* ─── Search debounce ───────────────────────────────────────────────────── */

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setActiveSearch(value);
      setCurrentPage(1);
    }, 400);
  }, []);

  /* ─── Filter handlers ───────────────────────────────────────────────────── */

  const handleFilterChange = useCallback((setter: (v: string) => void, value: string) => {
    setter(value);
    setCurrentPage(1);
    setSelectedStartup(null);
  }, []);

  const clearFilters = useCallback(() => {
    setSearchInput('');
    setActiveSearch('');
    setSelectedArea('All Areas');
    setSelectedSector('All Sectors');
    setSelectedFunding('All Stages');
    setSelectedHiring('All Startups');
    setCurrentPage(1);
    setSelectedStartup(null);
  }, []);

  const hasActiveFilters = Boolean(
    activeSearch ||
    selectedArea !== 'All Areas' ||
    selectedSector !== 'All Sectors' ||
    selectedFunding !== 'All Stages' ||
    selectedHiring === 'Hiring Now'
  );

  /* ─── Derived data ──────────────────────────────────────────────────────── */

  const mapReadyStartups = useMemo(
    () => startups.filter(s => s.latitude != null && s.longitude != null),
    [startups]
  );

  const hiringStartups = useMemo(
    () => startups.filter(s => s.hiring).sort((a, b) => b.activeJobCount - a.activeJobCount),
    [startups]
  );

  /* ─── Selection sync ────────────────────────────────────────────────────── */

  const handleSelectStartup = useCallback((startup: Startup) => {
    setSelectedStartup(prev => {
      if (prev?.id === startup.id) return null;
      return startup;
    });
    // Close mobile list when selecting from sidebar
    setShowMobileList(false);
  }, []);

  const handleMapMarkerClick = useCallback((startup: Startup) => {
    setSelectedStartup(startup);
  }, []);

  const handleMobileStartupClick = useCallback((startup: Startup) => {
    setSelectedStartup(startup);
    setShowMobileList(false);
  }, []);

  /* ─── Infinite scroll ───────────────────────────────────────────────────── */

  const hasMore = useMemo(() => currentPage < totalPages, [currentPage, totalPages]);

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return;
    fetchStartups(currentPage + 1, true);
  }, [loadingMore, hasMore, currentPage, fetchStartups]);

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMore) return;

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) loadMore();
      },
      { threshold: 0.1 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  /* ─── Render ────────────────────────────────────────────────────────────── */

  return (
    <main className="flex-1 h-full min-h-0 flex flex-col overflow-hidden">
      {/* ─── Header ──────────────────────────────────────────────────────── */}
      <div className="flex-shrink-0 border-b border-border/60 bg-card/40 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-4 py-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold truncate flex items-center gap-2" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  <span className="text-foreground">Startup Radar</span>
                  <span className="text-muted-foreground">✨</span>
                </h1>
                <p className="text-[11px] text-muted-foreground hidden sm:block">
                  Discover startups in Delhi NCR and see who&apos;s hiring.
                </p>
              </div>
            </div>

            {/* Search */}
            <div className="flex-1 max-w-md mx-4 hidden md:block">
              <div className="relative group">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
                <Input
                  value={searchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Search startups, sectors, roles..."
                  className="pl-10 h-10 rounded-xl bg-muted/40 border-border/60 text-sm focus-visible:ring-1 focus-visible:ring-primary/30 transition-all"
                />
                {searchInput ? (
                  <button onClick={() => handleSearchChange('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground/60 bg-background/50 border border-border/40 px-1.5 py-0.5 rounded">
                    /
                  </div>
                )}
              </div>
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-2 sm:gap-4 flex-shrink-0">
              {mounted && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                  className="rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/50 w-9 h-9"
                >
                  {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </Button>
              )}
              
              <div className="flex items-center gap-2 pl-2 border-l border-border/40">
                <UserButton 
                  appearance={{
                    elements: {
                      userButtonAvatarBox: "w-8 h-8 rounded-full border border-border/60"
                    }
                  }}
                />
              </div>
            </div>
          </div>

          {/* Filters Row */}
          <div className="mt-4 flex items-center justify-between">
            <StartupFilters
              selectedArea={selectedArea} selectedSector={selectedSector}
              selectedFunding={selectedFunding} selectedHiring={selectedHiring}
              showExpanded={showFilters} hasActiveFilters={hasActiveFilters}
              onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
              onSectorChange={(v) => handleFilterChange(setSelectedSector, v)}
              onFundingChange={(v) => handleFilterChange(setSelectedFunding, v)}
              onHiringChange={(v) => handleFilterChange(setSelectedHiring, v)}
              onToggleExpanded={() => setShowFilters(!showFilters)}
              onClearAll={clearFilters}
            />

            {/* View Toggle */}
            <div className="flex items-center bg-muted/40 rounded-xl p-1 border border-border/60 ml-4 flex-shrink-0">
              {(['map', 'grid'] as const).map(mode => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
                    viewMode === mode ? 'bg-primary/10 text-primary border border-primary/20 shadow-sm' : 'text-muted-foreground hover:text-foreground transparent'
                  )}
                >
                  {mode === 'map' ? <Map className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                  {mode === 'map' ? 'Map' : 'Grid'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ─── Main Content ────────────────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        {/* ─── Map / Grid area ─────────────────────────────────────────── */}
        <div className="flex-1 relative min-w-0 min-h-0 overflow-hidden">
          {/* Loading */}
          {loading && <MapLoadingOverlay />}

          {/* Error */}
          {error && !loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto">
              <ErrorState message={error} onRetry={() => fetchStartups(1)} />
            </div>
          )}

          {/* Empty */}
          {!loading && !error && startups.length === 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto">
              <EmptyState hasFilters={hasActiveFilters} onClearFilters={clearFilters} />
            </div>
          )}

          {/* Map view */}
          {viewMode === 'map' && !loading && !error && startups.length > 0 && (
            <StartupMap
              startups={mapReadyStartups}
              center={DELHI_NCR_CENTER}
              selectedStartup={selectedStartup}
              onSelectStartup={handleMapMarkerClick}
              viewMode={viewMode}
            />
          )}

          {/* Grid view */}
          {viewMode === 'grid' && !loading && !error && startups.length > 0 && (
            <div className="h-full overflow-y-auto scrollbar-thin p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {startups.map(startup => (
                  <StartupCard
                    key={startup.id}
                    startup={startup}
                    isSelected={selectedStartup?.id === startup.id}
                    onClick={() => handleSelectStartup(startup)}
                    variant="grid"
                  />
                ))}
              </div>

              {/* Pagination / Load more (grid view) */}
              {totalPages > 1 && (
                <div className="flex items-center justify-center gap-3 mt-6 pb-6">
                  <Button
                    variant="outline" size="sm"
                    className="rounded-xl text-xs"
                    disabled={currentPage <= 1}
                    onClick={() => fetchStartups(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-muted-foreground font-medium">
                    Page {currentPage} of {totalPages}
                  </span>
                  <Button
                    variant="outline" size="sm"
                    className="rounded-xl text-xs"
                    disabled={currentPage >= totalPages}
                    onClick={() => fetchStartups(currentPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* ─── Detail Panel: floating card above the map ─────────────── */}
          {selectedStartup && (
            <StartupDetailPanel startup={selectedStartup} onClose={() => setSelectedStartup(null)} />
          )}
        </div>

        {/* ─── Desktop Sidebar (hidden on mobile) ───────────────────────── */}
        <StartupSidebar
          startups={startups}
          selectedStartup={selectedStartup}
          onSelectStartup={handleSelectStartup}
          loading={loading}
          hiringStartups={hiringStartups}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
        />

        {/* ─── Mobile List Toggle Button ─────────────────────────────────── */}
        {!showMobileList && !loading && startups.length > 0 && (
          <button
            onClick={() => setShowMobileList(true)}
            className="lg:hidden fixed bottom-20 right-4 z-40 flex items-center gap-2 px-4 py-2.5 rounded-full bg-primary text-primary-foreground shadow-lg text-xs font-semibold transition-all hover:scale-105 active:scale-95"
          >
            <Building2 className="w-3.5 h-3.5" />
            {totalCount} Startups
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
        )}

        {/* ─── Mobile List Overlay ──────────────────────────────────────── */}
        {showMobileList && (
          <div className="lg:hidden fixed inset-x-0 bottom-0 z-50 flex flex-col bg-background border-t border-border/60 shadow-2xl" style={{ height: '70vh' }}>
            {/* Mobile list header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-border/40 flex-shrink-0">
              <p className="text-sm font-semibold text-foreground">
                {totalCount.toLocaleString()} startups
              </p>
              <button
                onClick={() => setShowMobileList(false)}
                className="p-1.5 rounded-lg hover:bg-muted/50 text-muted-foreground transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mobile startup list */}
            <div className="flex-1 overflow-y-auto scrollbar-thin p-2 space-y-1">
              {startups.map(startup => (
                <StartupCard
                  key={startup.id}
                  startup={startup}
                  isSelected={selectedStartup?.id === startup.id}
                  onClick={() => handleMobileStartupClick(startup)}
                  variant="sidebar"
                />
              ))}

              {/* Infinite scroll sentinel */}
              {hasMore && (
                <div ref={loadMoreRef} className="py-4 flex justify-center">
                  {loadingMore && (
                    <Loader2 className="w-5 h-5 text-primary animate-spin" />
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
