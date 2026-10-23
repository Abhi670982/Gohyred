'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { UserButton } from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import {
  Search, Map, LayoutGrid, X, Loader2, ChevronLeft, Building2, Rocket, SlidersHorizontal, Briefcase
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import StartupCard from '@/components/startup-radar/startup-card';
import StartupFilters, { HIRING_FILTERS } from '@/components/startup-radar/startup-filters';
import FiltersPopover from '@/components/startup-radar/filters-popover';
import StartupFiltersDrawer from '@/components/startup-radar/startup-filters-drawer';
import StartupSidebar from '@/components/startup-radar/startup-sidebar';
import StartupDetailPanel from '@/components/startup-radar/startup-detail-panel';
import { MapLoadingOverlay, GridSkeleton } from '@/components/startup-radar/startup-loading';
import { EmptyState, ErrorState } from '@/components/startup-radar/startup-empty';
import { SubmitStartupModal } from '@/components/startup-radar/submit-startup-modal';
import { formatFundingStage } from '@/components/startup-radar/startup-utils';
import QuickQuestionsCard from '@/components/quick-questions-card';
import RotatingAdCard from '@/components/advertising/rotating-ad-card';
import GohyredLogo from '@/components/ui/gohyred-logo';
import { useAuthGuard } from '@/hooks/use-auth-guard';
import type { Startup } from '@/components/startup-radar/startup-card';

const StartupMap = dynamic(() => import('@/components/startup-radar/startup-map'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-muted/20 flex flex-col items-center justify-center gap-3">
      <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-card/90 border border-border/80 shadow-md backdrop-blur-md">
        <Loader2 className="w-4 h-4 text-primary animate-spin" />
        <span className="text-xs font-semibold text-foreground">Loading Delhi NCR Map...</span>
      </div>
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

function normalizeSearchText(text: string): string {
  return text.toLowerCase().trim().replace(/\s+/g, ' ');
}

function stripSearchPunctuation(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchesStartupSearch(startup: Startup, query: string): boolean {
  if (!query) return true;
  const rawQuery = query.trim();
  if (!rawQuery) return true;

  const normalizedQuery = normalizeSearchText(rawQuery);
  const strippedQuery = stripSearchPunctuation(rawQuery);

  const name = startup.name || '';
  const domain = startup.domain || '';
  const website = startup.website || '';
  const slug = startup.slug || '';
  const desc = startup.description || '';
  const sector = startup.sector || '';
  const area = startup.area || '';
  const city = startup.city || '';
  const location = startup.location || '';

  // 1. Direct normalized substring check across all text fields
  const fields = [name, domain, website, slug, desc, sector, area, city, location];
  for (const field of fields) {
    if (!field) continue;
    if (normalizeSearchText(field).includes(normalizedQuery)) return true;
  }

  // 2. Punctuation/space-agnostic match on name, domain, and slug
  if (strippedQuery.length >= 2) {
    const strippedName = stripSearchPunctuation(name);
    const strippedDomain = stripSearchPunctuation(domain);
    const strippedSlug = stripSearchPunctuation(slug);

    if (
      strippedName.includes(strippedQuery) ||
      strippedDomain.includes(strippedQuery) ||
      strippedSlug.includes(strippedQuery)
    ) {
      return true;
    }
  }

  return false;
}



interface StartupRadarClientProps {
  initialStartups: Startup[];
  initialViewMode?: 'map' | 'grid';
}

export default function StartupRadarClient({ initialStartups, initialViewMode = 'map' }: StartupRadarClientProps) {
  const [startups, setStartups] = useState<Startup[]>(initialStartups);
  const [loading, setLoading] = useState(initialStartups.length === 0);
  const [initialLoaded, setInitialLoaded] = useState(initialStartups.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'map' | 'grid'>(initialViewMode);
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [selectedArea, setSelectedArea] = useState('All Areas');
  const [selectedHiring, setSelectedHiring] = useState('All Startups');
  const [selectedStage, setSelectedStage] = useState('All Stages');
  const [selectedSector, setSelectedSector] = useState('All Sectors');
  const [totalCount, setTotalCount] = useState(initialStartups.length);
  const [selectedStartup, setSelectedStartup] = useState<Startup | null>(null);
  const [activeAds, setActiveAds] = useState<any[]>([]);

  const [showMobileList, setShowMobileList] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);

  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);
  const [adDismissed, setAdDismissed] = useState(false);

  const { requireAuth, user, isSignedIn, isLoaded } = useAuthGuard();
  const hasBottomNav = Boolean(isLoaded && (isSignedIn || user));

  const handleOpenSubmitModal = useCallback(() => {
    setIsSubmitModalOpen(true);
  }, []);

  const handleOpenStartupList = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      setDesktopSidebarOpen((prev) => !prev);
    } else {
      setShowMobileList(true);
    }
  }, []);

  const handleViewModeChange = useCallback((mode: 'map' | 'grid') => {
    setViewMode(mode);
  }, []);

  // ─── Synchronize Filter State with URL Search Parameters ────────────────
  const isInitialParamsReadRef = useRef(false);

  // Read initial filter params on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);

    const v = params.get('view');
    if (v === 'grid' || v === 'map') {
      setViewMode(v);
    }

    const h = params.get('hiring');
    if (h === 'hiring_now' || h === 'Hiring Now') {
      setSelectedHiring('Hiring Now');
    } else if (h === 'all' || h === 'All Startups') {
      setSelectedHiring('All Startups');
    }

    const a = params.get('area');
    if (a) setSelectedArea(a);

    const st = params.get('stage');
    if (st) setSelectedStage(st);

    const sec = params.get('sector');
    if (sec) setSelectedSector(sec);

    const q = params.get('q') || params.get('search');
    if (q) {
      setSearchInput(q);
      setActiveSearch(q);
    }

    isInitialParamsReadRef.current = true;
  }, []);

  // Sync state changes to URL
  useEffect(() => {
    if (!isInitialParamsReadRef.current || typeof window === 'undefined') return;

    const url = new URL(window.location.href);

    if (viewMode === 'grid') url.searchParams.set('view', 'grid');
    else url.searchParams.delete('view');

    if (selectedHiring === 'Hiring Now') url.searchParams.set('hiring', 'hiring_now');
    else url.searchParams.delete('hiring');

    if (selectedArea && selectedArea !== 'All Areas') url.searchParams.set('area', selectedArea);
    else url.searchParams.delete('area');

    if (selectedStage && selectedStage !== 'All Stages') url.searchParams.set('stage', selectedStage);
    else url.searchParams.delete('stage');

    if (selectedSector && selectedSector !== 'All Sectors') url.searchParams.set('sector', selectedSector);
    else url.searchParams.delete('sector');

    if (activeSearch && activeSearch.trim()) url.searchParams.set('q', activeSearch.trim());
    else url.searchParams.delete('q');

    window.history.replaceState(null, '', url.pathname + (url.search ? url.search : ''));
  }, [viewMode, selectedHiring, selectedArea, selectedStage, selectedSector, activeSearch]);

  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  /* ─── Fetch & Local Cache (Instant Load on Refresh) ──────────────────── */
  const CACHE_KEY = 'jobfusion_startup_radar_v2';
  const ETAG_KEY = 'jobfusion_startup_radar_etag_v2';

  // Latest-ref indirection so fetchStartups can re-invoke itself (304-recovery
  // path below) without a self-referential useCallback, which the React
  // Compiler lint rules reject. Behavior is unchanged: the ref always points
  // at the newest fetchStartups instance (same deps) before anything calls it.
  const fetchStartupsRef = useRef<(isBackground?: boolean, bypassEtag?: boolean) => Promise<void> | undefined>(undefined);

  const fetchStartups = useCallback(async (isBackground = false, bypassEtag = false) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    if (!isBackground && startups.length === 0) {
      setLoading(true);
    }
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('mode', 'dataset');

      // Check for stored ETag to allow 304 Not Modified (0 bytes egress)
      // ISSUE 3 FIX: Only send ETag if usable cached dataset is actually present
      let storedEtag: string | null = null;
      let cachedDataAvailable = startups.length > 0;
      try {
        if (!bypassEtag) {
          storedEtag = localStorage.getItem(ETAG_KEY);
          if (storedEtag && !cachedDataAvailable) {
            const cachedRaw = localStorage.getItem(CACHE_KEY);
            if (cachedRaw) {
              const parsed = JSON.parse(cachedRaw);
              if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
                cachedDataAvailable = true;
              }
            }
          }
        }
      } catch {
        // localStorage not accessible
      }

      const headers: Record<string, string> = {};
      if (storedEtag && cachedDataAvailable) {
        headers['If-None-Match'] = storedEtag;
      }

      const res = await fetch(`/api/map/startups?${params}`, {
        signal: controller.signal,
        headers,
      });

      if (controller.signal.aborted) return;

      // HTTP 304 Not Modified: Cache is 100% fresh!
      // DO NOT call res.json() (body is empty). 0 bytes transferred.
      if (res.status === 304) {
        // ISSUE 3 FIX: Ensure we have data in state or localStorage; recover if cache was desynced
        let hasData = startups.length > 0;
        if (!hasData) {
          try {
            const cached = localStorage.getItem(CACHE_KEY);
            if (cached) {
              const parsed = JSON.parse(cached);
              if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
                setStartups(parsed.data);
                setTotalCount(parsed.totalCount || parsed.data.length);
                hasData = true;
              }
            }
          } catch {
            // ignore
          }

          // If 304 was received but there is no usable local dataset, recover by requesting full dataset without ETag
          if (!hasData) {
            try {
              localStorage.removeItem(ETAG_KEY);
            } catch {
              // ignore
            }
            return fetchStartupsRef.current?.(false, true);
          }
        }

        setInitialLoaded(true);
        return;
      }

      if (res.ok) {
        const data: ApiResponse = await res.json();
        if (controller.signal.aborted) return;

        if (data.success && Array.isArray(data.data)) {
          setStartups(data.data);
          setTotalCount(data.pagination.totalCount);
          setInitialLoaded(true);

          // Save fresh data & ETag in localStorage
          const newEtag = res.headers.get('ETag');
          try {
            if (newEtag) {
              localStorage.setItem(ETAG_KEY, newEtag);
            }
            localStorage.setItem(CACHE_KEY, JSON.stringify({
              data: data.data,
              totalCount: data.pagination.totalCount,
              timestamp: Date.now(),
            }));
          } catch {
            // localStorage disabled / quota
          }
        } else {
          if (!isBackground && startups.length === 0) {
            setError(data.error || 'Failed to load startups');
          }
        }
      } else {
        if (!isBackground && startups.length === 0) {
          setError('Failed to load startups');
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) return;
      if (!isBackground && startups.length === 0) {
        setError('Unable to load Startup Radar. Please try again.');
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [startups.length]);

  // Populate the latest-ref BEFORE the initial-fetch effect below so the
  // recursion target is always ready (effects run in declaration order).
  useEffect(() => {
    fetchStartupsRef.current = fetchStartups;
  }, [fetchStartups]);

  useEffect(() => {
    if (initialStartups && initialStartups.length > 0) {
      setStartups(initialStartups);
      setTotalCount(initialStartups.length);
      setInitialLoaded(true);
      setLoading(false);
      // Stale-while-revalidate: sync newly verified coordinates/startups in background
      fetchStartups(true);
      return;
    }

    let hasCache = false;
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed?.data) && parsed.data.length > 0) {
          setStartups(parsed.data);
          setTotalCount(parsed.totalCount || parsed.data.length);
          setInitialLoaded(true);
          setLoading(false);
          hasCache = true;
        }
      }
    } catch {
      // Ignore cache read errors
    }

    fetchStartups(hasCache);
  }, [initialStartups, fetchStartups]);


  // Fetch active advertisements (non-blocking)
  useEffect(() => {
    fetch('/api/advertising/active')
      .then((r) => r.json())
      .then((d) => { if (d.success && Array.isArray(d.data)) setActiveAds(d.data); })
      .catch(() => { });
  }, []);

  /* ─── Base dataset memoization with valid coordinates ───────────────────── */

  const allValidStartups = useMemo(
    () => startups.filter(hasValidCoordinates),
    [startups]
  );

  const hiringValidStartups = useMemo(
    () => startups.filter(s => (s.currentlyHiring || s.activeJobCount > 0) && hasValidCoordinates(s)),
    [startups]
  );

  /* ─── Client-side filtering pipeline ────────────────────────────────────── */

  const uniqueStages = useMemo(() => {
    const s = new Set<string>();
    startups.forEach(startup => {
      if (startup.fundingStage && startup.fundingStage !== 'unknown') {
        s.add(startup.fundingStage);
      }
    });
    return [
      { label: 'All Stages', value: 'All Stages' },
      ...Array.from(s)
        .map(stage => ({ label: formatFundingStage(stage), value: stage }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ];
  }, [startups]);

  const uniqueSectors = useMemo(() => {
    const s = new Set<string>();
    startups.forEach(startup => {
      if (startup.sector && startup.sector !== 'unknown') {
        s.add(startup.sector);
      }
    });
    return [
      { label: 'All Sectors', value: 'All Sectors' },
      ...Array.from(s).sort().map(sector => ({ label: sector, value: sector })),
    ];
  }, [startups]);

  const secondaryFilterCount =
    (selectedArea !== 'All Areas' ? 1 : 0) +
    (selectedSector !== 'All Sectors' ? 1 : 0) +
    (selectedStage !== 'All Stages' ? 1 : 0);

  const filteredStartups = useMemo(() => {
    if (selectedArea === 'All Areas' && !activeSearch && selectedStage === 'All Stages' && selectedSector === 'All Sectors') {
      if (selectedHiring === 'All Startups') return startups;
      if (selectedHiring === 'Hiring Now') return startups.filter(s => s.currentlyHiring || s.activeJobCount > 0);
    }

    let result = startups;

    // Location filter — handle NCR naming variations
    if (selectedArea !== 'All Areas') {
      const areaLower = selectedArea.toLowerCase();
      result = result.filter((s) => {
        const city = (s.city || '').toLowerCase();
        const area = (s.area || '').toLowerCase();
        if (city.includes(areaLower) || area.includes(areaLower)) return true;
        if (areaLower === 'gurugram' && (city.includes('gurgaon') || area.includes('gurgaon'))) return true;
        if (areaLower === 'delhi' && (city.includes('new delhi') || area.includes('new delhi'))) return true;
        if (areaLower === 'noida' && (city.includes('greater noida') || area.includes('greater noida'))) return true;
        return false;
      });
    }

    // Hiring status filter — check currentlyHiring and activeJobCount
    if (selectedHiring === 'Hiring Now') {
      result = result.filter((s) => s.currentlyHiring || s.activeJobCount > 0);
    }

    // Stage filter
    if (selectedStage !== 'All Stages') {
      result = result.filter((s) => s.fundingStage === selectedStage);
    }

    // Sector filter
    if (selectedSector !== 'All Sectors') {
      result = result.filter((s) => s.sector === selectedSector);
    }

    // Search filter — client-side, normalized lowercase & punctuation-resilient
    if (activeSearch) {
      result = result.filter((s) => matchesStartupSearch(s, activeSearch));
    }

    return result;
  }, [startups, selectedArea, selectedHiring, selectedStage, selectedSector, activeSearch]);

  /* ─── Search debounce ───────────────────────────────────────────────────── */

  const handleSearchChange = useCallback((value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (value.trim() !== activeSearch.trim()) {
      setIsSearching(true);
    }
    debounceRef.current = setTimeout(() => {
      setActiveSearch(value);
      setIsSearching(false);
    }, 300);
  }, [activeSearch]);

  const handleClearSearch = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchInput('');
    setActiveSearch('');
    setIsSearching(false);
  }, []);

  /* ─── Filter handlers ───────────────────────────────────────────────────── */

  const handleFilterChange = useCallback((setter: (v: string) => void, value: string) => {
    setter(value);
    setSelectedStartup(null);
  }, []);

  const clearFilters = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setSearchInput('');
    setActiveSearch('');
    setIsSearching(false);
    setSelectedArea('All Areas');
    setSelectedHiring('All Startups');
    setSelectedStage('All Stages');
    setSelectedSector('All Sectors');
    setSelectedStartup(null);
  }, []);

  const hasActiveFilters = Boolean(
    activeSearch ||
    selectedArea !== 'All Areas' ||
    selectedHiring === 'Hiring Now' ||
    selectedStage !== 'All Stages' ||
    selectedSector !== 'All Sectors'
  );

  /* ─── Derived data ──────────────────────────────────────────────────────── */

  const mapReadyStartups = useMemo(() => {
    if (selectedArea === 'All Areas' && !activeSearch && selectedStage === 'All Stages' && selectedSector === 'All Sectors') {
      if (selectedHiring === 'All Startups') return allValidStartups;
      if (selectedHiring === 'Hiring Now') return hiringValidStartups;
    }
    return filteredStartups.filter(hasValidCoordinates);
  }, [filteredStartups, selectedArea, selectedHiring, selectedStage, selectedSector, activeSearch, allValidStartups, hiringValidStartups]);

  const hiringStartups = useMemo(
    () => filteredStartups.filter(s => s.activeJobCount > 0).sort((a, b) => b.activeJobCount - a.activeJobCount),
    [filteredStartups]
  );

  // Active jobs specifically belonging to the startups represented on the map
  const mapJobsCount = useMemo(
    () => mapReadyStartups.reduce((sum, s) => sum + (s.activeJobCount || 0), 0),
    [mapReadyStartups]
  );

  // Active jobs specifically belonging to the startups present in the grid
  const gridJobsCount = useMemo(
    () => filteredStartups.reduce((sum, s) => sum + (s.activeJobCount || 0), 0),
    [filteredStartups]
  );

  /* ─── Selection sync ────────────────────────────────────────────────────── */

  const handleSelectStartup = useCallback((startup: Startup) => {
    setSelectedStartup(prev => {
      if (prev?.id === startup.id) return null;
      return startup;
    });
    setShowMobileList(false);
  }, []);

  const handleMapMarkerClick = useCallback((startup: Startup) => {
    setSelectedStartup(startup);
  }, []);

  const handleMobileStartupClick = useCallback((startup: Startup) => {
    setSelectedStartup(startup);
    setShowMobileList(false);
  }, []);

  return (
    <main className="flex-1 h-full min-h-0 flex flex-col overflow-hidden">

      {/* ─── Interactive Controls Bar ──────────────────────────────────── */}
      <div className="flex-shrink-0 border-b border-border/60 dark:border-white/10 bg-card/60 dark:bg-[#0B0F17]/80 backdrop-blur-md relative z-[2000]">
        <div className="max-w-[1600px] mx-auto px-2.5 sm:px-4 py-2 lg:px-6 lg:py-2.5">

          {/* ─── PHONE & TABLET (< lg) LAYOUT ─── */}
          <div className="flex flex-col gap-2 lg:hidden">
            {/* Row 1: Title & Live Indicator on Left, Submit & View Toggle on Right */}
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <h1 className="text-[17px] sm:text-[19px] font-bold shrink-0 whitespace-nowrap text-foreground dark:text-[#F5F7FA] tracking-tight leading-none" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Startup Radar
                </h1>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {/* Mobile Map / Grid Toggle */}
                <div className="flex items-center bg-muted/50 dark:bg-zinc-900/80 rounded-lg p-0.5 border border-border/60 dark:border-white/10 shrink-0">
                  {(['map', 'grid'] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleViewModeChange(mode)}
                      aria-pressed={viewMode === mode}
                      title={mode === 'map' ? 'Map view' : 'Grid view'}
                      className={cn(
                        'flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-all',
                        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
                        viewMode === mode
                          ? 'bg-background dark:bg-zinc-800 text-primary dark:text-[#38bdf8] border border-border/60 dark:border-white/10 shadow-xs'
                          : 'text-muted-foreground dark:text-[#D7DCE5] border border-transparent'
                      )}
                    >
                      {mode === 'map' ? <Map className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                      <span className="hidden sm:inline">{mode === 'map' ? 'Map' : 'Grid'}</span>
                    </button>
                  ))}
                </div>

                <Button
                  onClick={handleOpenSubmitModal}
                  size="sm"
                  variant="outline"
                  className="h-7.5 px-2.5 rounded-lg text-xs font-medium gap-1.5 border-primary/25 bg-primary/5 hover:bg-primary/10 text-primary dark:text-[#38bdf8] shrink-0 touch-auto"
                  title="Submit your startup"
                >
                  <Rocket className="w-3.5 h-3.5" />
                  <span>Submit</span>
                </Button>
              </div>
            </div>

            {/* Row 2: Search + Location + Filters */}
            <div className="flex items-center gap-1.5 sm:gap-2 w-full min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground dark:text-[#D7DCE5] pointer-events-none" />
                <Input
                  value={searchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Search startups, sectors..."
                  enableSuggestions={false}
                  className={cn(
                    "pl-8 h-8.5 rounded-lg bg-muted/40 dark:bg-zinc-900/60 border-border/60 dark:border-white/10 text-xs text-foreground dark:text-[#F5F7FA] placeholder:text-muted-foreground dark:placeholder:text-[#D7DCE5]/60 focus-visible:ring-1 focus-visible:ring-primary/30 w-full",
                    isSearching && searchInput ? "pr-12" : searchInput || isSearching ? "pr-8" : "pr-6"
                  )}
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {isSearching && (
                    <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
                  )}
                  {searchInput && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="p-0.5 rounded text-muted-foreground hover:text-foreground dark:text-[#F5F7FA] hover:bg-muted/80 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      title="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Hiring quick-toggle */}
              <button
                type="button"
                onClick={() => handleFilterChange(setSelectedHiring, selectedHiring === 'Hiring Now' ? 'All Startups' : 'Hiring Now')}
                className={cn(
                  'h-8.5 px-2.5 rounded-lg text-xs font-medium border transition-all whitespace-nowrap cursor-pointer shrink-0 flex items-center gap-1.5',
                  selectedHiring === 'Hiring Now'
                    ? 'bg-primary/10 text-primary dark:text-[#38bdf8] border-primary/30 font-semibold'
                    : 'border-border/60 dark:border-white/10 bg-card/50 dark:bg-zinc-900/60 text-muted-foreground dark:text-[#F5F7FA] hover:border-border hover:text-foreground'
                )}
              >
                <span className={cn(
                  "w-1.5 h-1.5 rounded-full transition-all",
                  selectedHiring === 'Hiring Now' ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/40"
                )} />
                <span className="hidden sm:inline">Hiring Now</span>
                <span className="sm:hidden">Hiring</span>
              </button>

              {/* Filters Button (opens mobile filter drawer) */}
              <Button
                type="button"
                onClick={() => setIsFiltersOpen(true)}
                size="sm"
                variant="outline"
                aria-haspopup="dialog"
                aria-expanded={isFiltersOpen}
                aria-label={hasActiveFilters ? 'Filters (active)' : 'Filters'}
                className="relative h-8.5 px-2.5 sm:px-3 rounded-lg text-xs font-medium gap-1.5 border-border/70 dark:border-white/10 text-muted-foreground dark:text-[#F5F7FA] hover:text-foreground dark:hover:bg-white/5 shrink-0 touch-auto"
                title="Filter startups by area, sector and stage"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
                <span>Filters</span>
                {secondaryFilterCount > 0 && (
                  <span
                    className="absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-primary text-white text-[9px] font-bold leading-[15px] text-center ring-2 ring-background"
                    aria-hidden="true"
                  >
                    {secondaryFilterCount}
                  </span>
                )}
              </Button>
            </div>
          </div>

          {/* ─── DESKTOP (>= lg) LAYOUT ─── */}
          <div className="hidden lg:flex items-center justify-between gap-3 min-w-0">
            {/* Primary filter cluster */}
            <div className="flex items-center gap-2 lg:gap-2.5 min-w-0">
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <h1 className="text-base lg:text-lg font-bold tracking-tight text-foreground dark:text-[#F5F7FA] truncate" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  Startup Radar
                </h1>
              </div>

              <div className="w-px h-4 bg-border/60 dark:bg-white/10 mx-0.5 flex-shrink-0" />

              <StartupFilters
                selectedArea={selectedArea}
                selectedHiring={selectedHiring}
                onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
                onHiringChange={(v) => handleFilterChange(setSelectedHiring, v)}
              />

              <FiltersPopover
                selectedArea={selectedArea}
                selectedSector={selectedSector}
                selectedStage={selectedStage}
                sectors={uniqueSectors}
                stages={uniqueStages}
                onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
                onSectorChange={(v) => handleFilterChange(setSelectedSector, v)}
                onStageChange={(v) => handleFilterChange(setSelectedStage, v)}
                onClearAll={clearFilters}
              />
            </div>

            {/* Actions cluster: Search + Submit + Map/Grid */}
            <div className="flex items-center gap-2 ml-auto min-w-0">
              {/* Search */}
              <div className="relative w-52 xl:w-64 flex-shrink-0">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground dark:text-[#D7DCE5] pointer-events-none" />
                <Input
                  value={searchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Search startups, sectors..."
                  enableSuggestions={false}
                  className={cn(
                    "pl-8 h-8.5 rounded-lg bg-muted/40 dark:bg-zinc-900/60 border-border/60 dark:border-white/10 text-xs text-foreground dark:text-[#F5F7FA] placeholder:text-muted-foreground dark:placeholder:text-[#D7DCE5]/60 focus-visible:ring-1 focus-visible:ring-primary/30 transition-all w-full",
                    isSearching && searchInput ? "pr-12" : searchInput || isSearching ? "pr-8" : "pr-6"
                  )}
                />
                <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {isSearching && (
                    <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
                  )}
                  {searchInput && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="p-0.5 rounded text-muted-foreground hover:text-foreground dark:text-[#F5F7FA] hover:bg-muted/80 dark:hover:bg-white/10 transition-colors cursor-pointer"
                      title="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Submit Startup */}
              <Button
                onClick={handleOpenSubmitModal}
                size="sm"
                variant="outline"
                className="h-8.5 px-3 rounded-lg text-xs font-medium gap-1.5 flex-shrink-0 border-primary/25 bg-primary/5 hover:bg-primary/10 text-primary dark:text-[#38bdf8] transition-all"
                title="Submit your startup to Startup Radar"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Submit Startup</span>
              </Button>

              {/* Map / Grid Toggle */}
              <div className="flex items-center bg-muted/50 dark:bg-zinc-900/80 rounded-lg p-0.5 border border-border/60 dark:border-white/10 flex-shrink-0">
                {(['map', 'grid'] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleViewModeChange(mode)}
                    aria-pressed={viewMode === mode}
                    title={mode === 'map' ? 'Map view' : 'Grid view'}
                    className={cn(
                      'flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-all cursor-pointer',
                      'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary/40',
                      viewMode === mode
                        ? 'bg-background dark:bg-zinc-800 text-primary dark:text-[#38bdf8] border border-border/60 dark:border-white/10 shadow-xs font-semibold'
                        : 'text-muted-foreground dark:text-[#D7DCE5] border border-transparent hover:text-foreground'
                    )}
                  >
                    {mode === 'map' ? <Map className="w-3.5 h-3.5" /> : <LayoutGrid className="w-3.5 h-3.5" />}
                    <span className="hidden sm:inline">{mode === 'map' ? 'Map' : 'Grid'}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Map & Interactive Area ────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden min-h-0 relative">
        <div className="flex-1 relative min-w-0 min-h-0 overflow-hidden">
          {loading && viewMode === 'grid' && <GridSkeleton />}

          {error && !loading && startups.length === 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto bg-background/80 backdrop-blur-xs">
              <ErrorState message={error} onRetry={() => fetchStartups(false)} />
            </div>
          )}

          {!loading && initialLoaded && !error && startups.length === 0 && (
            <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-auto bg-background/80 backdrop-blur-xs">
              <EmptyState hasFilters={false} onClearFilters={clearFilters} />
            </div>
          )}

          {!loading && startups.length > 0 && filteredStartups.length === 0 && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-[1100] pointer-events-auto text-center p-4 rounded-2xl backdrop-blur-md bg-card/95 border border-border/80 shadow-xl max-w-xs space-y-2">
              <p className="text-xs font-semibold text-foreground">No startups match your filters</p>
              <p className="text-[11px] text-muted-foreground">Try clearing your filters or search query.</p>
              <Button variant="outline" size="sm" onClick={clearFilters} className="rounded-xl text-xs h-7">Clear Filters</Button>
            </div>
          )}

          {/* Map view */}
          {viewMode === 'map' && (
            <StartupMap
              startups={mapReadyStartups}
              center={DELHI_NCR_CENTER}
              selectedStartup={selectedStartup}
              onSelectStartup={handleMapMarkerClick}
              selectedArea={selectedArea}
              viewMode={viewMode}
              showFilters={false}
              totalStartupsCount={filteredStartups.length}
              totalJobsCount={mapJobsCount}
              onOpenList={handleOpenStartupList}
              loading={loading}
            />
          )}

          {/* Grid view */}
          {viewMode === 'grid' && !loading && filteredStartups.length > 0 && (
            <div className="h-full overflow-y-auto scrollbar-thin p-4">
              {/* Grid View Status Bar */}
              <div className="mb-3.5 flex items-center justify-between">
                <div className="backdrop-blur-md bg-background/90 dark:bg-[#0B0F17]/90 px-3 py-1 text-xs border border-border/70 dark:border-white/10 rounded-xl shadow-xs inline-flex items-center gap-2 shrink-0 whitespace-nowrap h-7 sm:h-8">
                  <div className="flex items-center gap-1 text-foreground dark:text-[#F5F7FA]">
                    <span className="font-semibold tabular-nums">{filteredStartups.length}</span>
                    <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal hidden sm:inline">
                      {filteredStartups.length === 1 ? 'startup in view' : 'startups in view'}
                    </span>
                    <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal sm:hidden">in view</span>
                  </div>

                  <span className="w-1 h-1 rounded-full bg-border dark:bg-white/20" />

                  <div className="flex items-center gap-1 text-foreground dark:text-[#F5F7FA]">
                    <Briefcase className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-primary" />
                    <span className="font-semibold tabular-nums">{gridJobsCount.toLocaleString()}</span>
                    <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal hidden sm:inline">
                      {gridJobsCount === 1 ? 'active job' : 'active jobs'}
                    </span>
                    <span className="text-muted-foreground dark:text-[#D7DCE5] font-normal sm:hidden">
                      {gridJobsCount === 1 ? 'job' : 'jobs'}
                    </span>
                  </div>
                </div>
              </div>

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

          {/* Desktop Sidebar Toggle Button */}
          {!desktopSidebarOpen && viewMode === 'map' && (
            <button
              onClick={() => setDesktopSidebarOpen(true)}
              className="hidden lg:flex absolute top-3.5 right-14 z-[1000] items-center gap-2 px-3.5 py-1.5 rounded-xl backdrop-blur-md bg-background/90 dark:bg-[#0B0F17]/90 border border-border/70 dark:border-white/10 shadow-xs text-xs font-semibold text-foreground hover:bg-muted/70 transition-all cursor-pointer pointer-events-auto group"
              title="Open full startup directory list"
            >
              <Building2 className="w-3.5 h-3.5 text-primary" />
              <span>Directory ({loading && filteredStartups.length === 0 ? '...' : filteredStartups.length.toLocaleString()})</span>
              <ChevronLeft className="w-3.5 h-3.5 text-muted-foreground group-hover:-translate-x-0.5 transition-transform" />
            </button>
          )}

          {/* Floating Detail Panel */}
          {selectedStartup && (
            <StartupDetailPanel
              startup={selectedStartup}
              onClose={() => setSelectedStartup(null)}
              hasBottomNav={hasBottomNav}
            />
          )}

          {/* Quick Questions Feedback */}
          {!loading && !error && startups.length > 0 && (
            <QuickQuestionsCard page="startup-radar" />
          )}

          {/* Rotating Sponsored Ads */}
          {!loading && !error && startups.length > 0 && !selectedStartup && !adDismissed && (
            <>
              <div className="hidden lg:block absolute bottom-4 left-1/2 -translate-x-1/2 z-[1000] pointer-events-auto">
                <RotatingAdCard
                  ads={activeAds}
                  placement="startup-radar"
                  className="w-[380px] sm:w-[420px] max-w-[calc(100vw-32px)]"
                  onClose={() => setAdDismissed(true)}
                />
              </div>

              <div
                className={cn(
                  "lg:hidden fixed left-1/2 -translate-x-1/2 z-[5000] pointer-events-auto transition-all duration-300 w-[calc(100%-24px)] max-w-[420px] flex justify-center",
                  hasBottomNav ? "bottom-[68px] sm:bottom-[76px]" : "bottom-2.5 sm:bottom-4",
                  showMobileList || viewMode !== 'map' ? "hidden" : "block"
                )}
              >
                <RotatingAdCard
                  ads={activeAds}
                  placement="startup-radar"
                  className="w-full"
                  onClose={() => setAdDismissed(true)}
                />
              </div>
            </>
          )}
        </div>

        {/* Desktop Sidebar */}
        <StartupSidebar
          startups={filteredStartups}
          selectedStartup={selectedStartup}
          onSelectStartup={handleSelectStartup}
          loading={loading}
          initialLoaded={initialLoaded}
          hiringStartups={hiringStartups}
          isOpen={desktopSidebarOpen}
          onToggle={() => setDesktopSidebarOpen(!desktopSidebarOpen)}
          onOpenSubmitModal={handleOpenSubmitModal}
        />

        {/* Mobile List Overlay Sheet */}
        {showMobileList && typeof document !== 'undefined' && createPortal(
          <>
            <div
              className="fixed inset-0 z-[9998] bg-black/40 backdrop-blur-xs animate-in fade-in-0 duration-200 lg:hidden"
              onClick={() => setShowMobileList(false)}
              aria-hidden="true"
            />
            <div
              role="dialog"
              aria-modal="true"
              className="lg:hidden fixed inset-x-0 bottom-0 z-[9999] flex flex-col bg-background/98 dark:bg-[#0B0F17]/98 backdrop-blur-xl border-t border-border/80 dark:border-white/10 shadow-2xl rounded-t-2xl max-h-[85vh] transition-all animate-in slide-in-from-bottom duration-200 pointer-events-auto pb-[env(safe-area-inset-bottom,0px)]"
              style={{ height: '75vh' }}
            >
              <div className="w-full flex justify-center py-2 cursor-pointer" onClick={() => setShowMobileList(false)}>
                <div className="w-10 h-1 rounded-full bg-muted-foreground/30 dark:bg-white/20" />
              </div>

              <div className="flex items-center justify-between px-4 pb-3 border-b border-border/40 dark:border-white/10 flex-shrink-0">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-primary" />
                  <p className="text-sm font-bold text-foreground dark:text-[#F5F7FA]">
                    {filteredStartups.length > 0 ? `${filteredStartups.length.toLocaleString()} startups` : 'Startups in Delhi NCR'}
                  </p>
                </div>
                <button
                  onClick={() => setShowMobileList(false)}
                  className="p-1.5 rounded-lg hover:bg-muted/50 dark:hover:bg-white/10 text-muted-foreground dark:text-[#F5F7FA] transition-colors cursor-pointer"
                  aria-label="Close directory list"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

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
          </>,
          document.body
        )}

        {/* Mobile Filters Bottom Sheet */}
        <StartupFiltersDrawer
          open={isFiltersOpen}
          onClose={() => setIsFiltersOpen(false)}
          selectedArea={selectedArea}
          selectedSector={selectedSector}
          selectedStage={selectedStage}
          sectors={uniqueSectors}
          stages={uniqueStages}
          onAreaChange={(v) => handleFilterChange(setSelectedArea, v)}
          onSectorChange={(v) => handleFilterChange(setSelectedSector, v)}
          onStageChange={(v) => handleFilterChange(setSelectedStage, v)}
          onClearAll={clearFilters}
        />
      </div>

      {/* Submit Startup Modal */}
      <SubmitStartupModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        userEmail={user?.primaryEmailAddress?.emailAddress || user?.emailAddresses?.[0]?.emailAddress || ''}
      />
    </main>
  );
}
