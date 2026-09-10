'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import {
  Search, Map, LayoutGrid, ArrowLeft, X, Loader2, ChevronUp, ChevronLeft, Building2, Moon, Sun, Plus, MapPin, Rocket
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import StartupCard from '@/components/startup-radar/startup-card';
import StartupFilters from '@/components/startup-radar/startup-filters';
import StartupSidebar from '@/components/startup-radar/startup-sidebar';
import StartupDetailPanel from '@/components/startup-radar/startup-detail-panel';
import { MapLoadingOverlay, GridSkeleton } from '@/components/startup-radar/startup-loading';
import { EmptyState, ErrorState } from '@/components/startup-radar/startup-empty';
import { SubmitStartupModal } from '@/components/startup-radar/submit-startup-modal';
import SuggestCityModal from '@/components/startup-radar/suggest-city-modal';
import QuickQuestionsCard from '@/components/quick-questions-card';
import RotatingAdCard from '@/components/advertising/rotating-ad-card';
import GohyredLogo from '@/components/ui/gohyred-logo';
import { useAuthGuard } from '@/hooks/use-auth-guard';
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

/**
 * Validate that startup coordinates are present and geographically plausible.
 * Does NOT check region bounds — the API already filters by city text.
 */
function hasValidCoordinates(
  startup: { latitude?: number | null; longitude?: number | null },
): boolean {
  const lat = startup.latitude;
  const lng = startup.longitude;
  if (lat == null || lng == null) return false;
  // Must be numeric and within India's approximate bounds
  return typeof lat === 'number' && typeof lng === 'number'
    && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;
}

/* ─── Page ──────────────────────────────────────────────────────────────── */

export default function StartupRadarPage() {
  const [startups, setStartups] = useState<Startup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'map' | 'grid'>('map');
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [selectedArea, setSelectedArea] = useState('All Areas');
  const [selectedHiring, setSelectedHiring] = useState('All Startups');
  const [totalCount, setTotalCount] = useState(0);
  const [selectedStartup, setSelectedStartup] = useState<Startup | null>(null);
  const [activeAds, setActiveAds] = useState<any[]>([]);

  const [showMobileList, setShowMobileList] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(false);

  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [isCityModalOpen, setIsCityModalOpen] = useState(false);

  const { requireAuth, user } = useAuthGuard();

  const handleOpenSubmitModal = useCallback(() => {
    requireAuth(
      () => setIsSubmitModalOpen(true),
      "Please sign in or create an account to submit your startup."
    );
  }, [requireAuth]);

  const handleOpenCityModal = useCallback(() => {
    requireAuth(
      () => setIsCityModalOpen(true),
      "Please sign in or create an account to suggest a city."
    );
  }, [requireAuth]);

  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  /* ─── Fetch ─────────────────────────────────────────────────────────────── */

  const fetchStartups = useCallback(async () => {
    // Abort any in-flight request (prevents stale data overwrite)
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      // Always fetch the COMPLETE dataset (no filter params).
      // All filtering happens client-side for 0 API calls on filter click.
      const params = new URLSearchParams();
      params.set('mode', 'dataset');

      const res = await fetch(`/api/map/startups?${params}`, { signal: controller.signal });
      const data: ApiResponse = await res.json();

      // Ignore stale responses
      if (controller.signal.aborted) return;

      if (data.success) {
        setStartups(data.data);
        setTotalCount(data.pagination.totalCount);
      } else {
        setError(data.error || 'Failed to load startups');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return; // Ignore aborted requests
      setError('Unable to load Startup Radar. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchStartups(); }, [fetchStartups]);

  // Fetch active advertisements (non-blocking)
  useEffect(() => {
    fetch('/api/advertising/active')
      .then((r) => r.json())
      .then((d) => { if (d.success && Array.isArray(d.data)) setActiveAds(d.data); })
      .catch(() => {});
  }, []);

  /* ─── Client-side filtering pipeline ────────────────────────────────────── */
  // ALL filtering happens here — 0 DB queries, 0 API calls, 0 Redis calls.
  // The complete dataset is already loaded in `startups` state.

  const filteredStartups = useMemo(() => {
    let result = startups;

    // Location filter — handle NCR naming variations
    if (selectedArea !== 'All Areas') {
      const areaLower = selectedArea.toLowerCase();
      result = result.filter((s) => {
        const city = (s.city || '').toLowerCase();
        const area = (s.area || '').toLowerCase();
        // Direct match
        if (city.includes(areaLower) || area.includes(areaLower)) return true;
        // NCR naming variations
        if (areaLower === 'gurugram' && (city.includes('gurgaon') || area.includes('gurgaon'))) return true;
        if (areaLower === 'delhi' && (city.includes('new delhi') || area.includes('new delhi'))) return true;
        if (areaLower === 'noida' && (city.includes('greater noida') || area.includes('greater noida'))) return true;
        return false;
      });
    }

    // Hiring status filter — use precomputed activeJobCount
    if (selectedHiring === 'Hiring Now') {
      result = result.filter((s) => s.activeJobCount > 0);
    }

    // Search filter — client-side, normalized lowercase
    if (activeSearch) {
      const searchLower = activeSearch.toLowerCase().trim();
      result = result.filter((s) => {
        const name = (s.name || '').toLowerCase();
        const desc = (s.description || '').toLowerCase();
        const sector = (s.sector || '').toLowerCase();
        const area = (s.area || '').toLowerCase();
        const city = (s.city || '').toLowerCase();
        return name.includes(searchLower) || desc.includes(searchLower) || sector.includes(searchLower) || area.includes(searchLower) || city.includes(searchLower);
      });
    }

    return result;
  }, [startups, selectedArea, selectedHiring, activeSearch]);

  /* ─── Search debounce ───────────────────────────────────────────────────── */

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setActiveSearch(value);
    }, 400);
  }, []);

  /* ─── Filter handlers ───────────────────────────────────────────────────── */

  const handleFilterChange = useCallback((setter: (v: string) => void, value: string) => {
    setter(value);
    setSelectedStartup(null);
  }, []);

  const clearFilters = useCallback(() => {
    setSearchInput('');
    setActiveSearch('');
    setSelectedArea('All Areas');
    setSelectedHiring('All Startups');
    setSelectedStartup(null);
  }, []);

  const hasActiveFilters = Boolean(
    activeSearch ||
    selectedArea !== 'All Areas' ||
    selectedHiring === 'Hiring Now'
  );

  /* ─── Derived data ──────────────────────────────────────────────────────── */

  // ALL filtering is done by `filteredStartups` above.
  // Map, Grid, Sidebar, Count all use the same filtered dataset.

  // Startups with valid coordinates (for map markers) — derived from filtered
  const mapReadyStartups = useMemo(
    () => filteredStartups.filter(hasValidCoordinates),
    [filteredStartups]
  );

  // Hiring startups — derived from filtered (for sidebar Job Pulse)
  const hiringStartups = useMemo(
    () => filteredStartups.filter(s => s.activeJobCount > 0).sort((a, b) => b.activeJobCount - a.activeJobCount),
    [filteredStartups]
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

  /* ─── No infinite scroll needed — complete dataset loaded on mount ────── */
  const hasMore = false;

  /* ─── Render ────────────────────────────────────────────────────────────── */

  return (
    <main className="flex-1 h-full min-h-0 flex flex-col overflow-hidden">
      {/* ─── Header ──────────────────────────────────────────────────────── */}
      {/* z-[2000]: must exceed Leaflet's highest pane z-index (~1000) so
          dropdowns/overlays render above map tiles and markers. */}
      <div className="flex-shrink-0 border-b border-border/60 bg-card/40 backdrop-blur-md relative z-[2000]">
        <div className="max-w-[1600px] mx-auto px-3 py-1.5">
          {/* Single compact row: Title + Filters + Search + Actions */}
          <div className="flex items-center gap-2 min-w-0">
            {/* Title */}
            <h1 className="text-sm sm:text-base font-bold truncate flex-shrink-0" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              <span className="text-foreground">Startup Radar</span>
            </h1>

            {/* Filters (inline beside title) */}
            <div className="hidden md:flex items-center gap-1 min-w-0 flex-shrink">
              <StartupFilters
                selectedArea={selectedArea}
                selectedHiring={selectedHiring}
                hasActiveFilters={hasActiveFilters}
                onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
                onHiringChange={(v) => handleFilterChange(setSelectedHiring, v)}
                onClearAll={clearFilters}
              />
            </div>

            {/* Spacer */}
            <div className="flex-1" />

            {/* Search */}
            <div className="relative group w-40 lg:w-48 flex-shrink-0">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground group-focus-within:text-primary transition-colors" />
              <Input
                value={searchInput}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search..."
                className="pl-7 pr-6 h-7 rounded-md bg-muted/40 border-border/60 text-[11px] focus-visible:ring-1 focus-visible:ring-primary/30 transition-all w-full"
              />
              {searchInput ? (
                <button onClick={() => handleSearchChange('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="w-2.5 h-2.5" />
                </button>
              ) : (
                <div className="hidden sm:block absolute right-1.5 top-1/2 -translate-y-1/2 text-[8px] font-medium text-muted-foreground/60 bg-background/50 border border-border/40 px-0.5 py-px rounded">
                  /
                </div>
              )}
            </div>

            {/* Suggest a City — secondary/outline */}
            <Button
              onClick={handleOpenCityModal}
              size="sm"
              variant="outline"
              className="h-7 px-2.5 rounded-md text-[11px] font-medium gap-1 flex-shrink-0 border-border/60 text-muted-foreground hover:text-foreground hover:border-border transition-all"
              title="Suggest a city for Startup Radar"
            >
              <MapPin className="w-3 h-3" />
              <span className="hidden lg:inline">Suggest City</span>
              <span className="lg:hidden">City</span>
            </Button>

            {/* Submit Startup — primary filled CTA */}
            <Button
              onClick={handleOpenSubmitModal}
              size="sm"
              className="h-7 px-2.5 rounded-md text-[11px] font-semibold gap-1 flex-shrink-0 bg-primary text-primary-foreground shadow-sm hover:shadow transition-all"
              title="Submit your startup to Startup Radar"
            >
              <Rocket className="w-3 h-3" />
              <span className="hidden sm:inline">Submit Startup</span>
              <span className="sm:hidden">Submit</span>
            </Button>

            {/* Map / Grid Toggle */}
            <div className="flex items-center bg-muted/40 rounded-md p-px border border-border/60 flex-shrink-0">
              {(['map', 'grid'] as const).map(mode => (
                <button
                  key={mode}
                  onClick={() => setViewMode(mode)}
                  className={cn(
                    'flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-medium transition-all',
                    viewMode === mode ? 'bg-primary/10 text-primary border border-primary/20 shadow-sm font-semibold' : 'text-muted-foreground hover:text-foreground transparent'
                  )}
                >
                  {mode === 'map' ? <Map className="w-2.5 h-2.5" /> : <LayoutGrid className="w-2.5 h-2.5" />}
                  {mode === 'map' ? 'Map' : 'Grid'}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile filters row (shown only on small screens) */}
          <div className="flex md:hidden items-center gap-1.5 mt-1 min-w-0">
            <StartupFilters
              selectedArea={selectedArea}
              selectedHiring={selectedHiring}
              hasActiveFilters={hasActiveFilters}
              onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
              onHiringChange={(v) => handleFilterChange(setSelectedHiring, v)}
              onClearAll={clearFilters}
            />
          </div>
        </div>
      </div>

      {/* ─── Main Content ────────────────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        {/* ─── Map / Grid area ─────────────────────────────────────────── */}
        <div className="flex-1 relative min-w-0 min-h-0 overflow-hidden">

          {/* Loading */}
          {loading && (viewMode === 'grid' ? <GridSkeleton /> : <MapLoadingOverlay />)}

          {/* Error */}
          {error && !loading && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto">
              <ErrorState message={error} onRetry={() => fetchStartups()} />
            </div>
          )}

          {/* Empty: no data at all */}
          {!loading && !error && startups.length === 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto">
              <EmptyState hasFilters={false} onClearFilters={clearFilters} />
            </div>
          )}

          {/* Empty: filters produced zero results */}
          {!loading && !error && startups.length > 0 && filteredStartups.length === 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto">
              <div className="text-center space-y-3">
                <p className="text-sm text-muted-foreground">No startups match your filters.</p>
                <Button variant="outline" size="sm" onClick={clearFilters} className="rounded-xl text-xs">Clear Filters</Button>
              </div>
            </div>
          )}

          {/* Map view */}
          {viewMode === 'map' && !loading && !error && filteredStartups.length > 0 && (
            <StartupMap
              startups={mapReadyStartups}
              center={DELHI_NCR_CENTER}
              selectedStartup={selectedStartup}
              onSelectStartup={handleMapMarkerClick}
              viewMode={viewMode}
              showFilters={false}
            />
          )}

          {/* Grid view */}
          {viewMode === 'grid' && !loading && !error && filteredStartups.length > 0 && (
            <div className="h-full overflow-y-auto scrollbar-thin p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredStartups.map(startup => (
                  <StartupCard
                    key={startup.id}
                    startup={startup}
                    isSelected={selectedStartup?.id === startup.id}
                    onClick={() => handleSelectStartup(startup)}
                    variant="grid"
                  />
                ))}
              </div>
            </div>
          )}

          {/* Desktop Sidebar Toggle Button (when collapsed) */}
          {!desktopSidebarOpen && viewMode === 'map' && !loading && (
            <button
              onClick={() => setDesktopSidebarOpen(true)}
              className="hidden lg:flex absolute top-3.5 right-14 z-[1000] items-center gap-2 px-3 py-1.5 rounded-xl backdrop-blur-md bg-background/95 dark:bg-slate-900/95 border border-border/80 shadow-md text-xs font-semibold text-foreground hover:bg-accent transition-all cursor-pointer pointer-events-auto"
              title="Open Startup Results"
            >
              <Building2 className="w-3.5 h-3.5 text-primary" />
              <span>{filteredStartups.length} Startups</span>
              <ChevronLeft className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}

          {/* ─── Detail Panel: floating card above the map ─────────────── */}
          {selectedStartup && (
            <StartupDetailPanel startup={selectedStartup} onClose={() => setSelectedStartup(null)} />
          )}

          {/* ─── Quick Questions Feedback ─────────────────────────────── */}
          {!loading && !error && startups.length > 0 && (
            <QuickQuestionsCard page="startup-radar" />
          )}

          {/* ─── Rotating Sponsored Ads ─────────────────────────────────── */}
          {!loading && !error && startups.length > 0 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-[1000] pointer-events-auto hidden md:block">
              <RotatingAdCard ads={activeAds} placement="startup-radar" className="w-[280px]" />
            </div>
          )}
        </div>

        {/* ─── Desktop Sidebar (hidden on mobile) ───────────────────────── */}
        <StartupSidebar
          startups={filteredStartups}
          selectedStartup={selectedStartup}
          onSelectStartup={handleSelectStartup}
          loading={loading}
          hiringStartups={hiringStartups}
          isOpen={desktopSidebarOpen}
          onToggle={() => setDesktopSidebarOpen(!desktopSidebarOpen)}
          onOpenSubmitModal={handleOpenSubmitModal}
        />

        {/* ─── Mobile List Toggle Button ─────────────────────────────────── */}
        {!showMobileList && !loading && (
          <button
            onClick={() => setShowMobileList(true)}
            className="lg:hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-[7000] flex items-center gap-2 px-4.5 py-3 rounded-full bg-primary text-primary-foreground shadow-2xl text-xs font-bold transition-all hover:scale-105 active:scale-95 border border-primary-foreground/20 backdrop-blur-md cursor-pointer pointer-events-auto"
          >
            <Building2 className="w-4 h-4" />
            <span>{filteredStartups.length > 0 ? `${filteredStartups.length.toLocaleString()} Startups` : 'View Startups'}</span>
            <ChevronUp className="w-4 h-4" />
          </button>
        )}

        {/* ─── Mobile List Overlay Sheet ──────────────────────────────────────── */}
        {showMobileList && (
          <div className="lg:hidden fixed inset-x-0 bottom-0 z-[9999] flex flex-col bg-background/98 backdrop-blur-xl border-t border-border/80 shadow-2xl rounded-t-2xl max-h-[85vh] transition-all animate-in slide-in-from-bottom duration-200 pointer-events-auto" style={{ height: '75vh' }}>
            {/* Mobile list drag handle bar */}
            <div className="w-full flex justify-center py-2 cursor-pointer" onClick={() => setShowMobileList(false)}>
              <div className="w-10 h-1 rounded-full bg-muted-foreground/30" />
            </div>

            {/* Mobile list header */}
            <div className="flex items-center justify-between px-4 pb-3 border-b border-border/40 flex-shrink-0">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary" />
                <p className="text-sm font-bold text-foreground">
                  {filteredStartups.length > 0 ? `${filteredStartups.length.toLocaleString()} startups` : 'Startups in Delhi NCR'}
                </p>
              </div>
              <button
                onClick={() => setShowMobileList(false)}
                className="p-1.5 rounded-lg hover:bg-muted/50 text-muted-foreground transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mobile startup list */}
            <div className="flex-1 overflow-y-auto scrollbar-thin p-3 space-y-2">
              {filteredStartups.map(startup => (
                <StartupCard
                  key={startup.id}
                  startup={startup}
                  isSelected={selectedStartup?.id === startup.id}
                  onClick={() => handleMobileStartupClick(startup)}
                  variant="sidebar"
                />
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Submit Startup Modal */}
      <SubmitStartupModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        userEmail={user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || ''}
      />

      {/* Suggest City Modal */}
      <SuggestCityModal
        isOpen={isCityModalOpen}
        onClose={() => setIsCityModalOpen(false)}
      />
    </main>
  );
}
