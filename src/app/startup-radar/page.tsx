'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Search, Map, LayoutGrid, MapPin, Building2, TrendingUp,
  Briefcase, ArrowLeft, RefreshCw, Filter, X, ChevronDown,
  Loader2, AlertTriangle, Zap, Globe, ExternalLink
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

// Dynamically import Leaflet map (SSR-incompatible)
const StartupMap = dynamic(() => import('@/components/startup-radar/startup-map'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-card/30 rounded-2xl border border-border/60 flex items-center justify-center">
      <Loader2 className="w-8 h-8 text-primary animate-spin" />
    </div>
  ),
});

// ─── Types ──────────────────────────────────────────────────────────────────

interface Startup {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  website?: string | null;
  domain?: string | null;
  description?: string | null;
  sector?: string | null;
  fundingStage: string;
  location?: string | null;
  area?: string | null;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  employeeCountRange?: string | null;
  verified: boolean;
  dataSource: string;
  activeJobCount: number;
  hiring: boolean;
  createdAt: string;
}

interface ApiResponse {
  success: boolean;
  data: Startup[];
  pagination: { page: number; limit: number; totalCount: number; totalPages: number };
  meta: { scope: string; jobSource: string };
  error?: string;
}

// ─── Constants ──────────────────────────────────────────────────────────────

const AREAS = ['All Areas', 'Delhi', 'Gurugram', 'Noida', 'Faridabad', 'Ghaziabad'];
const SECTORS = ['All Sectors', 'AI', 'SaaS', 'FinTech', 'EdTech', 'HealthTech', 'E-commerce', 'Mobility', 'Developer Tools', 'Other'];
const FUNDING_STAGES = ['All Stages', 'Bootstrapped', 'Pre-Seed', 'Seed', 'Series A', 'Series B', 'Series C+', 'Growth'];
const HIRING_FILTERS = ['All Startups', 'Hiring Now'];

const FUNDING_STAGE_MAP: Record<string, string> = {
  'Bootstrapped': 'bootstrapped',
  'Pre-Seed': 'pre_seed',
  'Seed': 'seed',
  'Series A': 'series_a',
  'Series B': 'series_b',
  'Series C+': 'series_c',
  'Growth': 'growth',
};

const DELHI_NCR_CENTER: [number, number] = [28.6139, 77.2090];

// ─── Main Component ─────────────────────────────────────────────────────────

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
  const debounceRef = useRef<NodeJS.Timeout | null>(null);

  // ─── Fetch Startups ─────────────────────────────────────────────────────
  const fetchStartups = useCallback(async (page = 1) => {
    setLoading(true);
    setError(null);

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
      params.set('limit', '50');

      const res = await fetch(`/api/map/startups?${params}`);
      const data: ApiResponse = await res.json();

      if (data.success) {
        setStartups(data.data);
        setTotalPages(data.pagination.totalPages);
        setTotalCount(data.pagination.totalCount);
        setCurrentPage(data.pagination.page);
      } else {
        setError(data.error || 'Failed to load startups');
      }
    } catch (err) {
      setError('Unable to load Startup Radar. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [activeSearch, selectedArea, selectedSector, selectedFunding, selectedHiring]);

  // Initial fetch
  useEffect(() => {
    fetchStartups(1);
  }, [fetchStartups]);

  // ─── Search with debounce ───────────────────────────────────────────────
  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setActiveSearch(value);
      setCurrentPage(1);
    }, 400);
  };

  // ─── Filter change handler ──────────────────────────────────────────────
  const handleFilterChange = (setter: (v: string) => void, value: string) => {
    setter(value);
    setCurrentPage(1);
  };

  // ─── Clear all filters ──────────────────────────────────────────────────
  const clearFilters = () => {
    setSearchInput('');
    setActiveSearch('');
    setSelectedArea('All Areas');
    setSelectedSector('All Sectors');
    setSelectedFunding('All Stages');
    setSelectedHiring('All Startups');
    setCurrentPage(1);
  };

  const hasActiveFilters = activeSearch || selectedArea !== 'All Areas' || selectedSector !== 'All Sectors' || selectedFunding !== 'All Stages' || selectedHiring !== 'Hiring Now';

  // ─── Map-ready startups (valid coordinates) ─────────────────────────────
  const mapReadyStartups = useMemo(() =>
    startups.filter(s => s.latitude != null && s.longitude != null),
    [startups]
  );

  // ─── Hiring startups for sidebar ────────────────────────────────────────
  const hiringStartups = useMemo(() =>
    startups.filter(s => s.hiring).sort((a, b) => b.activeJobCount - a.activeJobCount),
    [startups]
  );

  return (
    <main className="flex-1 h-screen flex flex-col overflow-hidden">
      {/* ─── Top Header ─────────────────────────────────────────────────── */}
      <div className="flex-shrink-0 border-b border-border/60 bg-card/40 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-4 py-3">
          <div className="flex items-center justify-between gap-4">
            {/* Left: Back + Title */}
            <div className="flex items-center gap-3 min-w-0">
              <Link href="/dashboard">
                <Button variant="ghost" size="sm" className="h-8 px-2.5 rounded-xl text-xs gap-1.5 text-muted-foreground hover:text-foreground -ml-2">
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Dashboard</span>
                </Button>
              </Link>
              <div className="hidden sm:block w-px h-6 bg-border/60" />
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold truncate" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                  <span className="gradient-brand-text">Startup Radar</span>
                </h1>
                <p className="text-[11px] text-muted-foreground hidden sm:block">
                  Discover Delhi NCR startups and see who&apos;s hiring.
                </p>
              </div>
            </div>

            {/* Center: Search */}
            <div className="flex-1 max-w-md">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Search startups, sectors, roles..."
                  className="pl-10 h-9 rounded-xl bg-muted/40 border-border/60 text-sm"
                />
                {searchInput && (
                  <button
                    onClick={() => handleSearchChange('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Right: View Toggle + Stats */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground hidden md:inline">
                {totalCount.toLocaleString()} startups
              </span>
              <div className="flex items-center bg-muted/40 rounded-xl p-0.5 border border-border/60">
                <button
                  onClick={() => setViewMode('map')}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
                    viewMode === 'map'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Map className="w-3.5 h-3.5" />
                  Map
                </button>
                <button
                  onClick={() => setViewMode('grid')}
                  className={cn(
                    'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all',
                    viewMode === 'grid'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  Grid
                </button>
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="flex items-center gap-2 mt-3 overflow-x-auto pb-1 scrollbar-thin">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
              className={cn(
                'rounded-xl h-8 text-xs gap-1.5 flex-shrink-0',
                showFilters && 'bg-primary/10 text-primary border-primary/30'
              )}
            >
              <Filter className="w-3.5 h-3.5" />
              Filters
              {hasActiveFilters && (
                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
              )}
            </Button>

            {/* Quick filter chips */}
            {AREAS.slice(1).map(area => (
              <button
                key={area}
                onClick={() => handleFilterChange(setSelectedArea, selectedArea === area ? 'All Areas' : area)}
                className={cn(
                  'flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium border transition-all',
                  selectedArea === area
                    ? 'bg-primary/10 text-primary border-primary/30'
                    : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
                )}
              >
                {area}
              </button>
            ))}

            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors"
              >
                Clear All
              </button>
            )}
          </div>

          {/* Expanded Filters */}
          {showFilters && (
            <div className="flex flex-wrap gap-4 mt-3 pb-3 border-t border-border/40 pt-3">
              <FilterGroup
                label="Sector"
                options={SECTORS}
                selected={selectedSector}
                onSelect={(v) => handleFilterChange(setSelectedSector, v)}
              />
              <FilterGroup
                label="Funding"
                options={FUNDING_STAGES}
                selected={selectedFunding}
                onSelect={(v) => handleFilterChange(setSelectedFunding, v)}
              />
              <FilterGroup
                label="Hiring"
                options={HIRING_FILTERS}
                selected={selectedHiring}
                onSelect={(v) => handleFilterChange(setSelectedHiring, v)}
              />
            </div>
          )}
        </div>
      </div>

      {/* ─── Main Content ───────────────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden">
        {/* Map / Grid Area */}
        <div className="flex-1 relative">
          {/* Loading State */}
          {loading && (
            <div className="absolute inset-0 z-20 bg-background/60 backdrop-blur-sm flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <Loader2 className="w-8 h-8 text-primary animate-spin" />
                <p className="text-sm text-muted-foreground">Loading startups...</p>
              </div>
            </div>
          )}

          {/* Error State */}
          {error && !loading && (
            <div className="absolute inset-0 z-20 flex items-center justify-center">
              <div className="card-premium p-8 text-center max-w-sm">
                <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
                <h3 className="font-bold text-foreground mb-1">Unable to load Startup Radar</h3>
                <p className="text-sm text-muted-foreground mb-4">{error}</p>
                <Button onClick={() => fetchStartups(currentPage)} variant="outline" size="sm" className="rounded-xl gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" /> Retry
                </Button>
              </div>
            </div>
          )}

          {/* Empty State */}
          {!loading && !error && startups.length === 0 && (
            <div className="absolute inset-0 z-20 flex items-center justify-center">
              <div className="card-premium p-8 text-center max-w-sm">
                <Building2 className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                <h3 className="font-bold text-foreground mb-1">No startups found</h3>
                <p className="text-sm text-muted-foreground mb-4">Try changing your search or filters.</p>
                {hasActiveFilters && (
                  <Button onClick={clearFilters} variant="outline" size="sm" className="rounded-xl">
                    Clear Filters
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Map View */}
          {viewMode === 'map' && !loading && !error && (
            <StartupMap
              startups={mapReadyStartups}
              center={DELHI_NCR_CENTER}
              selectedStartup={selectedStartup}
              onSelectStartup={setSelectedStartup}
            />
          )}

          {/* Grid View */}
          {viewMode === 'grid' && !loading && !error && (
            <div className="h-full overflow-y-auto p-4">
              {startups.length === 0 ? null : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {startups.map(startup => (
                    <StartupCard
                      key={startup.id}
                      startup={startup}
                      onClick={() => setSelectedStartup(startup)}
                    />
                  ))}
                </div>
              )}

              {/* Pagination */}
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

          {/* Startup Popup (selected from map/grid) */}
          {selectedStartup && (
            <StartupPopup
              startup={selectedStartup}
              onClose={() => setSelectedStartup(null)}
            />
          )}
        </div>

        {/* ─── Job Pulse Sidebar ─────────────────────────────────────────── */}
        <div className="hidden lg:flex w-80 flex-shrink-0 border-l border-border/60 bg-card/30 flex-col">
          <div className="p-4 border-b border-border/40">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-primary" />
              <h2 className="text-sm font-bold">Job Pulse</h2>
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              Recently active hiring startups
            </p>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 scrollbar-thin">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-3 rounded-xl border border-border/40 animate-pulse">
                  <div className="flex items-center gap-2 mb-2">
                    <div className="w-8 h-8 rounded-lg bg-muted/60" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3 w-3/4 rounded bg-muted/60" />
                      <div className="h-2.5 w-1/2 rounded bg-muted/40" />
                    </div>
                  </div>
                  <div className="h-2.5 w-full rounded bg-muted/40" />
                </div>
              ))
            ) : hiringStartups.length === 0 ? (
              <div className="text-center py-8">
                <Briefcase className="w-8 h-8 text-muted-foreground mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">No hiring startups yet</p>
              </div>
            ) : (
              hiringStartups.slice(0, 20).map(startup => (
                <button
                  key={startup.id}
                  onClick={() => setSelectedStartup(startup)}
                  className="w-full p-3 rounded-xl border border-border/40 bg-card/50 hover:bg-card hover:border-border/70 transition-all text-left group"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <Building2 className="w-4 h-4 text-primary" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                        {startup.name}
                      </p>
                      <p className="text-[10px] text-muted-foreground truncate">
                        {startup.area || startup.city || 'Delhi NCR'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <Badge variant="secondary" className="text-[9px] px-1.5 py-0 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20">
                      {startup.activeJobCount} open
                    </Badge>
                    {startup.sector && (
                      <span className="text-[9px] text-muted-foreground truncate">{startup.sector}</span>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

// ─── Filter Group ───────────────────────────────────────────────────────────

function FilterGroup({ label, options, selected, onSelect }: {
  label: string;
  options: string[];
  selected: string;
  onSelect: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <div className="flex gap-1.5 flex-wrap">
        {options.map(opt => (
          <button
            key={opt}
            onClick={() => onSelect(selected === opt ? options[0] : opt)}
            className={cn(
              'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all',
              (selected === opt || (opt.startsWith('All') && selected === opt))
                ? 'bg-primary/10 text-primary border-primary/30'
                : 'border-border/50 bg-card/50 text-muted-foreground hover:border-border hover:text-foreground'
            )}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Startup Card (Grid View) ───────────────────────────────────────────────

function StartupCard({ startup, onClick }: { startup: Startup; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="card-premium card-hover p-4 text-left w-full"
    >
      <div className="flex items-start gap-3 mb-3">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
          {startup.logoUrl ? (
            <img src={startup.logoUrl} alt={startup.name} className="w-full h-full object-cover rounded-xl" />
          ) : (
            <Building2 className="w-5 h-5 text-primary" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold text-foreground truncate">{startup.name}</h3>
            {startup.verified && (
              <span className="text-[9px] px-1 py-0 rounded bg-primary/10 text-primary font-bold">✓</span>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground truncate">
            {startup.area || startup.city || 'Delhi NCR'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-3">
        {startup.sector && (
          <Badge variant="secondary" className="text-[9px] rounded-full">{startup.sector}</Badge>
        )}
        {startup.fundingStage && startup.fundingStage !== 'unknown' && (
          <Badge variant="secondary" className="text-[9px] rounded-full capitalize">
            {startup.fundingStage.replace(/_/g, ' ')}
          </Badge>
        )}
        {startup.employeeCountRange && (
          <Badge variant="secondary" className="text-[9px] rounded-full">{startup.employeeCountRange}</Badge>
        )}
      </div>

      <div className="flex items-center justify-between pt-2 border-t border-border/40">
        {startup.hiring ? (
          <Badge className="text-[9px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1">
            <Zap className="w-2.5 h-2.5" />
            {startup.activeJobCount} Open Jobs
          </Badge>
        ) : (
          <span className="text-[10px] text-muted-foreground">Not hiring currently</span>
        )}
        {startup.website && (
          <ExternalLink className="w-3 h-3 text-muted-foreground" />
        )}
      </div>
    </button>
  );
}

// ─── Startup Popup (Map/Selection) ──────────────────────────────────────────

function StartupPopup({ startup, onClose }: { startup: Startup; onClose: () => void }) {
  return (
    <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:bottom-4 sm:w-96 z-30">
      <div className="card-premium p-4 animate-slide-up">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
              {startup.logoUrl ? (
                <img src={startup.logoUrl} alt={startup.name} className="w-full h-full object-cover rounded-xl" />
              ) : (
                <Building2 className="w-5 h-5 text-primary" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-foreground truncate">{startup.name}</h3>
                {startup.verified && (
                  <span className="text-[9px] px-1 py-0 rounded bg-primary/10 text-primary font-bold">✓</span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {startup.area || startup.location || startup.city || 'Delhi NCR'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        {startup.description && (
          <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{startup.description}</p>
        )}

        <div className="flex flex-wrap gap-1.5 mb-3">
          {startup.sector && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{startup.sector}</Badge>
          )}
          {startup.fundingStage && startup.fundingStage !== 'unknown' && (
            <Badge variant="secondary" className="text-[9px] rounded-full capitalize">
              {startup.fundingStage.replace(/_/g, ' ')}
            </Badge>
          )}
          {startup.employeeCountRange && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{startup.employeeCountRange}</Badge>
          )}
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-border/40">
          {startup.hiring ? (
            <div className="flex items-center gap-2">
              <Badge className="text-[10px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1">
                <Zap className="w-3 h-3" />
                {startup.activeJobCount} Open Jobs
              </Badge>
              <Link href={`/jobs?q=${encodeURIComponent(startup.name)}&source=careers`}>
                <Button size="sm" className="h-7 px-3 text-[11px] rounded-full gradient-brand text-white border-0 gap-1">
                  View Jobs
                </Button>
              </Link>
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground">Not hiring currently</span>
          )}

          {startup.website && (
            <a href={startup.website} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm" className="h-7 px-3 text-[11px] rounded-full gap-1">
                <Globe className="w-3 h-3" />
                Website
              </Button>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
