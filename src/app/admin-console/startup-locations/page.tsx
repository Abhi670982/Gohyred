'use client';

import { useState, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import {
  MapPin,
  Search,
  Loader2,
  CheckCircle,
  AlertCircle,
  X,
  Building2,
  Globe,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Clock,
  MapPinned,
  Navigation,
  ExternalLink,
  ShieldAlert,
  History,
  Archive,
  RotateCcw,
  Radio,
  Sparkles,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Compass,
  CheckCircle2,
  Activity,
  Layers,
  Database,
  Info,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CATEGORY_TABS,
  type StartupRadarCategory,
  type CoreStartupCategory,
  type StartupLifecycleState,
} from '@/lib/startup-radar/classification';
import type { LocationStatusType } from '@/lib/startup-radar/location-status';

interface AdminStartupItem {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  domain: string | null;
  city: string | null;
  area: string | null;
  latitude: number | null;
  longitude: number | null;
  address: string | null;
  locationStatus: LocationStatusType;
  locationSource: string | null;
  category: CoreStartupCategory;
  categoryLabel: string;
  categoryBadgeClass: string;
  lifecycleState?: StartupLifecycleState;
  hiringRoleCount?: number;
  latestHiringRole?: string | null;
  jobLocations?: string[];
  isLive: boolean;
  isRadarEligible: boolean;
  isSuspicious: boolean;
  isSuspiciousWebsite: boolean;
  isSuspiciousLocation: boolean;
  needsReviewReason: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  dataSource: string;
  verified: boolean;
  source: string | null;
  lastVerifiedAt: string | null;
  verifiedByAdminEmail: string | null;
  enrichmentStatus: string | null;
  attempts: number;
  lastErrorCategory: string | null;
  createdAt: string;
  updatedAt: string;
}

interface HiringDataQualityStats {
  totalHiring: number;
  hiringWithVerifiedLocation: number;
  hiringWithUnverifiedLocation: number;
  hiringWithAddress: number;
  hiringWithCoordinates: number;
  hiringWithBoth: number;
}

interface ListResponse {
  success: boolean;
  data?: {
    items: AdminStartupItem[];
    nextCursor: string | null;
    total: number;
    categoryCounts: Record<StartupRadarCategory, number>;
    hiringDataQuality?: HiringDataQualityStats;
    pageSize: number;
  };
  error?: string;
}

// Leaflet Manual Pin Picker must not SSR
const ManualPinPicker = dynamic(() => import('@/components/admin/ManualPinPicker'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-64 rounded-xl border border-border bg-muted/40 flex items-center justify-center text-xs text-muted-foreground">
      Loading map preview…
    </div>
  ),
});

export default function AdminStartupLocations() {
  // ── Navigation & Category State ──────────────────────────────────────────
  const [selectedCategory, setSelectedCategory] = useState<StartupRadarCategory>('ALL');
  const [categoryCounts, setCategoryCounts] = useState<Record<StartupRadarCategory, number>>({
    ALL: 0,
    VERIFIED: 0,
    UNVERIFIED: 0,
    HIRING_STARTUPS: 0,
    HIRING_VERIFIED: 0,
    HIRING_UNVERIFIED: 0,
    UNVERIFIED_WEBSITE: 0,
    MISSING_ADDRESS: 0,
    SUSPICIOUS: 0,
    HISTORY: 0,
  });

  const [hiringStats, setHiringStats] = useState<HiringDataQualityStats>({
    totalHiring: 0,
    hiringWithVerifiedLocation: 0,
    hiringWithUnverifiedLocation: 0,
    hiringWithAddress: 0,
    hiringWithCoordinates: 0,
    hiringWithBoth: 0,
  });

  // ── Data & Pagination State ──────────────────────────────────────────────
  const [items, setItems] = useState<AdminStartupItem[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pageSize] = useState(25);

  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState(0);

  // ── Location Modal State ────────────────────────────────────────────────
  const [selected, setSelected] = useState<AdminStartupItem | null>(null);
  const [address, setAddress] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [locationStatusInput, setLocationStatusInput] = useState<string>('VERIFIED');
  const [locationSourceInput, setLocationSourceInput] = useState<string>('ADMIN');
  const [manualPin, setManualPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [pinMode, setPinMode] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // ── Auto-Enrichment Batch Modal State ────────────────────────────────────
  const [enrichModalOpen, setEnrichModalOpen] = useState(false);
  const [enrichBatchSize, setEnrichBatchSize] = useState(20);
  const [enrichMaxCompanies, setEnrichMaxCompanies] = useState(20);
  const [enrichDryRun, setEnrichDryRun] = useState(false);
  const [enrichRunning, setEnrichRunning] = useState(false);
  const [enrichResult, setEnrichResult] = useState<any>(null);

  // ── Startup Crawler / Discovery Modal State ──────────────────────────────
  const [discoveryModalOpen, setDiscoveryModalOpen] = useState(false);
  const [discoverySource, setDiscoverySource] = useState('echai_delhi_grid');
  const [discoveryLimit, setDiscoveryLimit] = useState(30);
  const [discoveryDryRun, setDiscoveryDryRun] = useState(false);
  const [discoveryRunning, setDiscoveryRunning] = useState(false);
  const [discoveryResult, setDiscoveryResult] = useState<any>(null);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 5000);
  };

  // ── Search Debounce ──────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  // ── Fetch Page ───────────────────────────────────────────────────────────
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      setLoading(true);
      setListError(null);
      try {
        const params = new URLSearchParams({
          category: selectedCategory,
          pageSize: String(pageSize),
        });
        if (cursor) params.set('cursor', cursor);
        if (debouncedSearch.length >= 2) params.set('q', debouncedSearch);

        const res = await fetch(`/api/admin/startup-locations?${params}`);
        const data: ListResponse = await res.json();
        if (data.success && data.data) {
          setItems(data.data.items);
          setTotal(data.data.total);
          setNextCursor(data.data.nextCursor);
          if (data.data.categoryCounts) {
            setCategoryCounts(data.data.categoryCounts);
          }
          if (data.data.hiringDataQuality) {
            setHiringStats(data.data.hiringDataQuality);
          }
        } else {
          setListError(data.error || 'Failed to load startups.');
        }
      } catch {
        setListError('Network error while loading startups.');
      } finally {
        setLoading(false);
      }
    },
    [selectedCategory, debouncedSearch, pageSize]
  );

  useEffect(() => {
    setCursorStack([null]);
    setPageIndex(0);
    fetchPage(null);
  }, [selectedCategory, debouncedSearch, fetchPage]);

  const goToNext = () => {
    if (!nextCursor) return;
    setCursorStack((prev) => {
      const c = [...prev];
      c[pageIndex + 1] = nextCursor;
      return c;
    });
    setPageIndex((p) => p + 1);
    fetchPage(nextCursor);
  };

  const goToPrev = () => {
    if (pageIndex === 0) return;
    const prev = cursorStack[pageIndex - 1] ?? null;
    setPageIndex((p) => Math.max(0, p - 1));
    fetchPage(prev);
  };

  const refresh = () => fetchPage(cursorStack[pageIndex] ?? null);

  // ── Make Live / Take Offline ─────────────────────────────────────────────
  const handleToggleLive = async (item: AdminStartupItem, makeLive: boolean) => {
    if (makeLive && (item.latitude == null || item.longitude == null || (item.latitude === 0 && item.longitude === 0))) {
      showToast('error', 'Valid latitude and longitude coordinates are required before a startup can be made live.');
      openReview(item);
      return;
    }

    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/admin/startup-locations/${item.id}/live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ live: makeLive }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update live status');
      }
      showToast('success', data.message || (makeLive ? 'Startup is now LIVE!' : 'Startup taken OFFLINE'));
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Could not update live status');
    } finally {
      setActionInProgress(null);
    }
  };

  // ── Discover Hiring Startups (From Existing Job Data) ───────────────────
  const [discoveringHiring, setDiscoveringHiring] = useState(false);

  const handleDiscoverHiringStartups = async () => {
    setDiscoveringHiring(true);
    try {
      const res = await fetch('/api/admin/startup-locations/discover', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to discover hiring startups');
      }
      showToast('success', data.message || 'Hiring startups discovery completed!');
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Discovery failed');
    } finally {
      setDiscoveringHiring(false);
    }
  };

  // ── Archive (Soft-Delete) / Restore ──────────────────────────────────────
  const handleArchive = async (item: AdminStartupItem) => {
    if (!confirm(`Remove "${item.name}" from Startup Radar? It will be preserved in HISTORY with status REMOVED.`)) {
      return;
    }
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/admin/startup-locations/${item.id}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Removed via Startup Locations console' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to remove startup');
      }
      showToast('success', 'Startup removed successfully');
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Could not remove startup');
    } finally {
      setActionInProgress(null);
    }
  };

  const handleRestore = async (item: AdminStartupItem) => {
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/admin/startup-locations/${item.id}/restore`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to restore startup');
      }
      showToast('success', 'Startup restored successfully');
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Could not restore startup');
    } finally {
      setActionInProgress(null);
    }
  };

  // ── Single & Batch Auto-Enrichment ──────────────────────────────────────
  const handleRunBatchEnrichment = async () => {
    setEnrichRunning(true);
    setEnrichResult(null);
    try {
      const res = await fetch('/api/admin/startup-locations/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchSize: enrichBatchSize,
          maxCompanies: enrichMaxCompanies,
          dryRun: enrichDryRun,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Batch enrichment failed');
      }
      setEnrichResult(data.data);
      showToast('success', data.message || 'Enrichment batch completed');
      if (!enrichDryRun) {
        refresh();
      }
    } catch (err: any) {
      showToast('error', err.message || 'Batch enrichment failed');
    } finally {
      setEnrichRunning(false);
    }
  };

  const handleEnrichSingle = async (startupId: string) => {
    setActionInProgress(startupId);
    try {
      const res = await fetch('/api/admin/startup-locations/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startupId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Auto-discovery could not resolve physical office.');
      }
      showToast('success', data.message || 'Location enriched successfully!');
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Auto-enrichment failed');
    } finally {
      setActionInProgress(null);
    }
  };

  // ── Review & Add Location Modal Helpers ─────────────────────────────────
  const openReview = (item: AdminStartupItem) => {
    setSelected(item);
    setAddress(item.address || '');
    setSourceUrl('');
    setLocationStatusInput(item.locationStatus || 'VERIFIED');
    setLocationSourceInput(item.locationSource || 'ADMIN');
    if (item.latitude != null && item.longitude != null && !(item.latitude === 0 && item.longitude === 0)) {
      setManualPin({ latitude: item.latitude, longitude: item.longitude });
      setLatInput(String(item.latitude));
      setLngInput(String(item.longitude));
      setPinMode(true);
    } else {
      setManualPin(null);
      setLatInput('');
      setLngInput('');
      setPinMode(true);
    }
    setReviewError(null);
  };

  const closeReview = () => {
    setSelected(null);
    setAddress('');
    setSourceUrl('');
    setManualPin(null);
    setLatInput('');
    setLngInput('');
    setPinMode(true);
    setReviewError(null);
  };

  const handleVerify = async () => {
    if (!selected || !address.trim()) return;
    setSaving(true);
    setReviewError(null);
    try {
      const body: Record<string, unknown> = {
        address: address.trim(),
        locationSource: locationSourceInput || 'ADMIN',
        locationStatus: locationStatusInput || 'VERIFIED',
      };
      if (sourceUrl.trim()) body.sourceUrl = sourceUrl.trim();
      if (manualPin) {
        body.latitude = manualPin.latitude;
        body.longitude = manualPin.longitude;
      }
      const res = await fetch(`/api/admin/startup-locations/${selected.id}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.success) {
        showToast('success', data.message || 'Location verified — marker is live on Startup Radar.');
        refresh();
        closeReview();
      } else {
        const msg = data.error || 'Location could not be verified.';
        showToast('error', msg);
        setReviewError(msg);
      }
    } catch {
      const msg = 'Network error while saving the location.';
      showToast('error', msg);
      setReviewError(msg);
    } finally {
      setSaving(false);
    }
  };

  // ── Startup Crawler / Discovery Runner ───────────────────────────────────
  const handleRunDiscovery = async () => {
    setDiscoveryRunning(true);
    setDiscoveryResult(null);
    try {
      const res = await fetch('/api/admin/discovery/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceId: discoverySource,
          limit: discoveryLimit,
          dryRun: discoveryDryRun,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || json.message || 'Startup crawler failed');
      }
      setDiscoveryResult(json.data);
      showToast('success', json.message || 'Startup crawler completed');
      if (!discoveryDryRun) {
        refresh();
      }
    } catch (err: any) {
      showToast('error', err.message || 'Startup crawler failed');
    } finally {
      setDiscoveryRunning(false);
    }
  };

  function parseLatLng(lat: string, lng: string): { latitude: number; longitude: number } | null {
    const la = parseFloat(lat.trim());
    const lo = parseFloat(lng.trim());
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
    if (la === 0 && lo === 0) return null;
    return { latitude: la, longitude: lo };
  }

  const handleLatLngInput = (lat: string, lng: string) => {
    setManualPin(parseLatLng(lat, lng));
  };

  const latLngInputError: string | null = (() => {
    const lt = latInput.trim();
    const lg = lngInput.trim();
    if (!lt && !lg) return null;
    const la = parseFloat(lt);
    const lo = parseFloat(lg);
    if (lt && !Number.isFinite(la)) return 'Latitude must be a valid number (e.g. 28.4595).';
    if (lg && !Number.isFinite(lo)) return 'Longitude must be a valid number (e.g. 77.0266).';
    if (Number.isFinite(la) && (la < -90 || la > 90)) return 'Latitude must be between −90 and 90.';
    if (Number.isFinite(lo) && (lo < -180 || lo > 180)) return 'Longitude must be between −180 and 180.';
    if (Number.isFinite(la) && Number.isFinite(lo) && la === 0 && lo === 0) return '0,0 is not a valid business location.';
    return null;
  })();

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const canSave = Boolean(address.trim()) && !saving;

  return (
    <div className="space-y-5 pb-12">
      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className={`fixed top-4 right-4 z-[100000] text-xs px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 border font-medium ${
              toast.kind === 'success'
                ? 'bg-emerald-600/95 text-white border-emerald-500/30'
                : 'bg-red-600/95 text-white border-red-500/30'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle className="w-3.5 h-3.5 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            )}
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <MapPin className="w-5 h-5 text-primary" />
            Startup Locations & Verification
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Manage real physical addresses, exact coordinates, verification status, and data sources for hiring startups.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleDiscoverHiringStartups}
            disabled={discoveringHiring}
            className="px-3 py-1.5 rounded-xl border border-purple-500/40 bg-purple-950/60 hover:bg-purple-900/60 text-purple-300 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm disabled:opacity-50"
            title="Scan existing active Delhi NCR job postings for hiring startups"
          >
            {discoveringHiring ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            )}
            Discover Hiring Startups
          </button>
          <button
            onClick={() => setDiscoveryModalOpen(true)}
            className="px-3 py-1.5 rounded-xl border border-indigo-500/40 bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm"
          >
            <Compass className="w-3.5 h-3.5 text-indigo-400" />
            Run Startup Crawler
          </button>
          <button
            onClick={() => setEnrichModalOpen(true)}
            className="px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm"
          >
            <Navigation className="w-3.5 h-3.5 text-indigo-400" />
            Auto-Enrich Queue
          </button>
          <button
            onClick={refresh}
            className="p-1.5 rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-all"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* ── Hiring + Location Data Quality KPI Banner ── */}
      <div className="bg-card/70 border border-border/80 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-purple-400" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-foreground">
              Hiring Startups — Location Quality & Coverage
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground font-mono">
            {hiringStats.totalHiring} Total Hiring Startups
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {/* Card 1: Hiring Startups */}
          <div
            onClick={() => setSelectedCategory('HIRING_STARTUPS')}
            className={`p-3 rounded-xl border transition-all cursor-pointer ${
              selectedCategory === 'HIRING_STARTUPS'
                ? 'bg-purple-500/15 border-purple-500/50 ring-1 ring-purple-500/30'
                : 'bg-background/80 border-border/60 hover:bg-muted/40'
            }`}
          >
            <div className="text-[10px] text-muted-foreground uppercase font-semibold flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-purple-400" /> Hiring Total
            </div>
            <div className="text-lg font-bold font-mono text-purple-300 mt-1">
              {hiringStats.totalHiring}
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">Active job postings</div>
          </div>

          {/* Card 2: Hiring + Verified */}
          <div
            onClick={() => setSelectedCategory('HIRING_VERIFIED')}
            className={`p-3 rounded-xl border transition-all cursor-pointer ${
              selectedCategory === 'HIRING_VERIFIED'
                ? 'bg-emerald-500/15 border-emerald-500/50 ring-1 ring-emerald-500/30'
                : 'bg-background/80 border-border/60 hover:bg-muted/40'
            }`}
          >
            <div className="text-[10px] text-emerald-400 uppercase font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3 text-emerald-400" /> Hiring + Verified
            </div>
            <div className="text-lg font-bold font-mono text-emerald-400 mt-1">
              {hiringStats.hiringWithVerifiedLocation}
            </div>
            <div className="text-[9px] text-emerald-400/80 mt-0.5">
              {hiringStats.totalHiring > 0
                ? `${((hiringStats.hiringWithVerifiedLocation / hiringStats.totalHiring) * 100).toFixed(0)}% verified`
                : '0%'}
            </div>
          </div>

          {/* Card 3: Hiring + Unverified */}
          <div
            onClick={() => setSelectedCategory('HIRING_UNVERIFIED')}
            className={`p-3 rounded-xl border transition-all cursor-pointer ${
              selectedCategory === 'HIRING_UNVERIFIED'
                ? 'bg-amber-500/15 border-amber-500/50 ring-1 ring-amber-500/30'
                : 'bg-background/80 border-border/60 hover:bg-muted/40'
            }`}
          >
            <div className="text-[10px] text-amber-400 uppercase font-semibold flex items-center gap-1">
              <AlertCircle className="w-3 h-3 text-amber-400" /> Hiring + Unverified
            </div>
            <div className="text-lg font-bold font-mono text-amber-400 mt-1">
              {hiringStats.hiringWithUnverifiedLocation}
            </div>
            <div className="text-[9px] text-amber-400/80 mt-0.5">Needs location review</div>
          </div>

          {/* Card 4: Address Present */}
          <div className="p-3 rounded-xl border bg-background/80 border-border/60">
            <div className="text-[10px] text-muted-foreground uppercase font-semibold flex items-center gap-1">
              <Building2 className="w-3 h-3 text-sky-400" /> Address Present
            </div>
            <div className="text-lg font-bold font-mono text-sky-300 mt-1">
              {hiringStats.hiringWithAddress}
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">Physical address text</div>
          </div>

          {/* Card 5: Coordinates Present */}
          <div className="p-3 rounded-xl border bg-background/80 border-border/60">
            <div className="text-[10px] text-muted-foreground uppercase font-semibold flex items-center gap-1">
              <MapPinned className="w-3 h-3 text-indigo-400" /> Coordinates Present
            </div>
            <div className="text-lg font-bold font-mono text-indigo-300 mt-1">
              {hiringStats.hiringWithCoordinates}
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">Valid Lat/Lng pair</div>
          </div>

          {/* Card 6: Both Present (Complete) */}
          <div className="p-3 rounded-xl border bg-background/80 border-border/60">
            <div className="text-[10px] text-emerald-400 uppercase font-semibold flex items-center gap-1">
              <Layers className="w-3 h-3 text-emerald-400" /> Both (Complete)
            </div>
            <div className="text-lg font-bold font-mono text-emerald-300 mt-1">
              {hiringStats.hiringWithBoth}
            </div>
            <div className="text-[9px] text-muted-foreground mt-0.5">Address + Coords</div>
          </div>
        </div>
      </div>

      {/* ── Category Navigation Tabs (Filter Architecture) ── */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-border/60 scrollbar-none">
        {CATEGORY_TABS.map((tab) => {
          const isActive = selectedCategory === tab.id;
          const count = categoryCounts[tab.id] ?? 0;
          return (
            <button
              key={tab.id}
              onClick={() => setSelectedCategory(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                isActive
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card/60 text-muted-foreground hover:text-foreground hover:bg-muted/60 border border-border/40'
              }`}
              title={tab.description}
            >
              {tab.id.startsWith('HIRING') && <Sparkles className="w-3.5 h-3.5 text-purple-400" />}
              {tab.id === 'SUSPICIOUS' && <ShieldAlert className="w-3.5 h-3.5 text-red-400" />}
              {tab.id === 'HISTORY' && <History className="w-3.5 h-3.5 text-zinc-400" />}
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                  isActive
                    ? 'bg-primary-foreground/20 text-primary-foreground'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search & Meta Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 bg-card/60 border border-border/60 px-3 py-2 rounded-xl">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="w-3.5 h-3.5" />
          <span>
            Showing <span className="font-bold text-foreground">{total}</span> startups in{' '}
            <span className="font-semibold text-primary">{selectedCategory}</span>
          </span>
        </div>
        <div className="relative min-w-[240px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${selectedCategory.toLowerCase()} startups…`}
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
          />
        </div>
      </div>

      {listError && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl p-3 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" /> {listError}
        </div>
      )}

      {/* ── Main Data Table ── */}
      <div className="bg-card border border-border/60 rounded-2xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-xs">Loading startups…</p>
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <Building2 className="w-8 h-8 text-muted-foreground mx-auto opacity-40" />
            <p className="text-sm font-semibold text-foreground">
              {debouncedSearch ? 'No matching startups found.' : `No startups in ${selectedCategory}.`}
            </p>
            <p className="text-xs text-muted-foreground">
              {selectedCategory.startsWith('HIRING')
                ? 'Click "Discover Hiring Startups" above to scan active job postings for candidate hiring startups.'
                : selectedCategory === 'VERIFIED'
                ? 'Startups with verified real-world address and coordinates will appear here.'
                : 'Use search or switch categories to explore other records.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th className="py-2.5 px-4">Startup</th>
                  <th className="py-2.5 px-4">Physical Address</th>
                  <th className="py-2.5 px-4">Coordinates</th>
                  <th className="py-2.5 px-4">Location Status</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4">Live Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {items.map((item) => {
                  const isBusy = actionInProgress === item.id;
                  const hasCoords = item.latitude != null && item.longitude != null && !(item.latitude === 0 && item.longitude === 0);
                  const hasHiring = (item.hiringRoleCount ?? 0) > 0;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-muted/20 transition-colors ${
                        item.isDeleted ? 'opacity-60 bg-red-950/10' : ''
                      }`}
                    >
                      {/* Startup & Website & Hiring Roles */}
                      <td className="py-3 px-4 min-w-[200px]">
                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                          {item.name}
                          {item.isDeleted && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-red-500/20 text-red-400 border border-red-500/30">
                              REMOVED
                            </span>
                          )}
                        </div>
                        {item.website ? (
                          <a
                            href={item.website}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline text-[10px] flex items-center gap-1 mt-0.5 w-fit"
                          >
                            <Globe className="w-3 h-3 flex-shrink-0" />
                            <span className="truncate max-w-[170px]">{item.domain || item.website}</span>
                            <ExternalLink className="w-2.5 h-2.5 flex-shrink-0 opacity-60" />
                          </a>
                        ) : (
                          <div className="text-[10px] text-muted-foreground mt-0.5 italic">No website</div>
                        )}

                        {/* Hiring Roles Badge */}
                        {hasHiring && (
                          <div className="mt-1.5 space-y-0.5">
                            <div className="flex items-center gap-1">
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-500/10 text-purple-300 border border-purple-500/30 flex items-center gap-1">
                                <Sparkles className="w-2.5 h-2.5 text-purple-400" />
                                {item.hiringRoleCount} NCR Role{item.hiringRoleCount === 1 ? '' : 's'}
                              </span>
                            </div>
                            {item.latestHiringRole && (
                              <div className="text-[10px] text-muted-foreground/80 truncate max-w-[200px]" title={item.latestHiringRole}>
                                Role: {item.latestHiringRole}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Real Physical Address */}
                      <td className="py-3 px-4 min-w-[220px]">
                        {item.address ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-medium text-foreground line-clamp-2" title={item.address}>
                              {item.address}
                            </div>
                            {item.city && (
                              <div className="text-[10px] text-muted-foreground">
                                City: {item.city}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-muted-foreground text-[11px] italic flex items-center gap-1">
                            <Building2 className="w-3 h-3 text-muted-foreground/60" />
                            {item.city ? `City only: ${item.city}` : 'No address provided'}
                          </div>
                        )}
                      </td>

                      {/* Coordinates (Latitude & Longitude) */}
                      <td className="py-3 px-4 min-w-[160px] whitespace-nowrap">
                        {hasCoords ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                              <MapPinned className="w-3 h-3 text-emerald-400" />
                              {item.latitude?.toFixed(4)}, {item.longitude?.toFixed(4)}
                            </div>
                            <div className="text-[9px] text-muted-foreground font-mono">
                              Lat: {item.latitude?.toFixed(6)} | Lng: {item.longitude?.toFixed(6)}
                            </div>
                          </div>
                        ) : (
                          <div className="text-muted-foreground text-[11px] italic flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-muted-foreground/60" />
                            No coordinates
                          </div>
                        )}
                      </td>

                      {/* Location Status Badge (VERIFIED, INCOMPLETE, UNVERIFIED) */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.locationStatus === 'VERIFIED' ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border-emerald-500/30 flex items-center gap-1 w-fit">
                            <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
                            VERIFIED
                          </span>
                        ) : item.locationStatus === 'INCOMPLETE' ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border-amber-500/30 flex items-center gap-1 w-fit">
                            <AlertCircle className="w-2.5 h-2.5 text-amber-400" />
                            INCOMPLETE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-zinc-500/10 text-zinc-400 border-zinc-500/30 flex items-center gap-1 w-fit">
                            UNVERIFIED
                          </span>
                        )}
                      </td>

                      {/* Location Source */}
                      <td className="py-3 px-4 whitespace-nowrap text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-muted font-semibold text-foreground/80 border border-border/60 text-[10px]">
                          {item.locationSource || item.source || item.dataSource || 'UNKNOWN'}
                        </span>
                        {item.lastVerifiedAt && (
                          <div className="text-[9px] text-emerald-400/80 mt-0.5">
                            {new Date(item.lastVerifiedAt).toLocaleDateString()}
                          </div>
                        )}
                      </td>

                      {/* Live Status / Lifecycle State */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.isDeleted || item.lifecycleState === 'REMOVED' ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-red-500/10 text-red-400 border-red-500/30 flex items-center gap-1 w-fit">
                            REMOVED
                          </span>
                        ) : item.isLive || item.lifecycleState === 'LIVE' ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border-emerald-500/30 flex items-center gap-1 w-fit">
                            <Radio className="w-2.5 h-2.5 text-emerald-400 animate-pulse" />
                            LIVE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-amber-500/10 text-amber-400 border-amber-500/30 flex items-center gap-1 w-fit">
                            PENDING REVIEW
                          </span>
                        )}
                      </td>

                      {/* Action Buttons */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Add / Edit Location Modal Trigger */}
                          <button
                            disabled={isBusy}
                            onClick={() => openReview(item)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                            title="Edit physical address & coordinates"
                          >
                            <MapPin className="w-3 h-3" />
                            {hasCoords && item.address ? 'Edit Location' : 'Verify Location'}
                          </button>

                          {/* Make Live / Take Offline Toggle */}
                          {!item.isDeleted && (
                            item.isLive ? (
                              <button
                                disabled={isBusy}
                                onClick={() => handleToggleLive(item, false)}
                                className="px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 hover:bg-amber-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                                title="Take offline from map"
                              >
                                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <EyeOff className="w-3 h-3" />}
                                Take Offline
                              </button>
                            ) : (
                              <button
                                disabled={isBusy}
                                onClick={() => handleToggleLive(item, true)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                                title="Make live on map"
                              >
                                {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radio className="w-3 h-3" />}
                                Make Live
                              </button>
                            )
                          )}

                          {/* Archive / Restore Button */}
                          {item.isDeleted ? (
                            <button
                              disabled={isBusy}
                              onClick={() => handleRestore(item)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                              title="Restore archived startup"
                            >
                              {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />}
                              Restore
                            </button>
                          ) : (
                            <button
                              disabled={isBusy}
                              onClick={() => handleArchive(item)}
                              className="p-1.5 rounded-lg text-muted-foreground hover:text-red-400 hover:bg-red-500/10 border border-transparent hover:border-red-500/20 transition-all"
                              title="Archive (Soft Delete)"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Keyset Cursor Pagination Footer */}
        {!loading && items.length > 0 && (
          <div className="px-4 py-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>
              Page {pageIndex + 1} / ~{totalPages} · {total} startups in {selectedCategory}
            </span>
            <div className="flex items-center gap-2">
              <button
                disabled={pageIndex === 0}
                onClick={goToPrev}
                className="px-2.5 py-1 rounded-lg border border-border bg-card disabled:opacity-40 hover:bg-muted transition-all flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button
                disabled={!nextCursor}
                onClick={goToNext}
                className="px-2.5 py-1 rounded-lg border border-border bg-card disabled:opacity-40 hover:bg-muted transition-all flex items-center gap-1"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Location Editor & Map Preview Modal ── */}
      <AnimatePresence>
        {selected && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-card border border-border rounded-2xl w-full max-w-3xl shadow-2xl flex flex-col max-h-[96vh]"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between px-5 pt-4 pb-3 border-b border-border/60 flex-shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-primary" />
                    Manage Location — {selected.name}
                  </h3>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    {selected.city && (
                      <span className="text-[11px] text-muted-foreground">{selected.city}</span>
                    )}
                    {selected.website && (
                      <a
                        href={selected.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[11px] text-primary hover:underline flex items-center gap-1"
                      >
                        <Globe className="w-3 h-3" />
                        {selected.domain || selected.website}
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${selected.categoryBadgeClass}`}
                    >
                      {selected.categoryLabel}
                    </span>
                  </div>
                </div>
                <button
                  onClick={closeReview}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {reviewError && (
                  <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl p-3 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <div>{reviewError}</div>
                  </div>
                )}

                {/* Real Physical Address Input */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span className="flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-primary" />
                      Physical Business Address
                      <span className="text-red-400 font-bold">*</span>
                    </span>
                    <span className="text-[10px] text-muted-foreground font-normal">
                      Building, Street, Locality, City, PIN Code
                    </span>
                  </label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. WeWork Galaxy, 43 Residency Road, Ashok Nagar, Bengaluru, Karnataka 560025, India"
                    className="w-full text-xs px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground resize-none"
                  />
                  <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                    <Info className="w-3 h-3 text-muted-foreground" />
                    Provide a full human-readable address with office/building, street, and PIN code.
                  </p>
                </div>

                {/* Coordinate & Status Inputs Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Coordinates Controls */}
                  <div className="space-y-2 bg-muted/20 p-3 rounded-xl border border-border/60">
                    <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <MapPinned className="w-3.5 h-3.5 text-primary" /> Coordinates
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono">
                        {manualPin ? `${manualPin.latitude.toFixed(4)}, ${manualPin.longitude.toFixed(4)}` : 'None'}
                      </span>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5">
                          Latitude (−90 to 90)
                        </label>
                        <input
                          type="text"
                          value={latInput}
                          onChange={(e) => {
                            setLatInput(e.target.value);
                            handleLatLngInput(e.target.value, lngInput);
                          }}
                          placeholder="12.9352"
                          className="w-full text-xs px-2.5 py-1.5 font-mono rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5">
                          Longitude (−180 to 180)
                        </label>
                        <input
                          type="text"
                          value={lngInput}
                          onChange={(e) => {
                            setLngInput(e.target.value);
                            handleLatLngInput(latInput, e.target.value);
                          }}
                          placeholder="77.6245"
                          className="w-full text-xs px-2.5 py-1.5 font-mono rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
                        />
                      </div>
                    </div>

                    {latLngInputError && (
                      <p className="text-[11px] text-red-400 font-medium">{latLngInputError}</p>
                    )}
                  </div>

                  {/* Status & Source Controls */}
                  <div className="space-y-2 bg-muted/20 p-3 rounded-xl border border-border/60">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5 font-semibold">
                          Location Status
                        </label>
                        <select
                          value={locationStatusInput}
                          onChange={(e) => setLocationStatusInput(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 rounded-lg bg-background border border-border text-foreground font-semibold focus:outline-none"
                        >
                          <option value="VERIFIED">VERIFIED</option>
                          <option value="UNVERIFIED">UNVERIFIED</option>
                          <option value="INCOMPLETE">INCOMPLETE</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] text-muted-foreground block mb-0.5 font-semibold">
                          Location Source
                        </label>
                        <select
                          value={locationSourceInput}
                          onChange={(e) => setLocationSourceInput(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 rounded-lg bg-background border border-border text-foreground font-semibold focus:outline-none"
                        >
                          <option value="ADMIN">ADMIN (Manual Entry)</option>
                          <option value="OFFICIAL_WEBSITE">OFFICIAL_WEBSITE</option>
                          <option value="OFFICIAL_CONTACT_PAGE">OFFICIAL_CONTACT_PAGE</option>
                          <option value="WEBSITE_JSONLD">WEBSITE_JSONLD</option>
                          <option value="GOOGLE_PLACES">GOOGLE_PLACES</option>
                          <option value="GEOCODER">GEOCODER</option>
                          <option value="MANUAL">MANUAL</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] text-muted-foreground block mb-0.5">
                        Source Evidence URL (Optional)
                      </label>
                      <input
                        type="url"
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                        placeholder="https://company.com/contact-us"
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
                      />
                    </div>
                  </div>
                </div>

                {/* Interactive Map Preview */}
                <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-primary" />
                      Map Preview & Pin Adjuster
                    </label>
                    <span className="text-[10px] text-muted-foreground">
                      Click or drag marker on map to set coordinates
                    </span>
                  </div>
                  <ManualPinPicker
                    city={selected.city}
                    pin={manualPin}
                    onPinChange={(pin: { latitude: number; longitude: number } | null) => {
                      setManualPin(pin);
                      if (pin) {
                        setLatInput(String(pin.latitude));
                        setLngInput(String(pin.longitude));
                      }
                    }}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between px-5 py-3 border-t border-border/60 bg-muted/20 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => handleEnrichSingle(selected.id)}
                  disabled={saving}
                  className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Auto-Enrich Single
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeReview}
                    disabled={saving}
                    className="px-3 py-1.5 rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleVerify}
                    disabled={!canSave || Boolean(latLngInputError)}
                    className="px-4 py-1.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Save & Verify Location
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── Auto-Enrichment Batch Runner Modal ── */}
      <AnimatePresence>
        {enrichModalOpen && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-card border border-border rounded-2xl max-w-lg w-full shadow-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-border/60">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                  <Navigation className="w-4 h-4 text-indigo-400" />
                  Run Batch Auto-Enrichment
                </h3>
                <button
                  onClick={() => setEnrichModalOpen(false)}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-muted-foreground">
                Runs background location discovery on startups missing physical office markers. Scrapes contact/career pages, parses addresses, and geocodes verified street-level locations without overwriting higher-priority admin entries.
              </p>

              <div className="space-y-3 bg-muted/30 p-3 rounded-xl border border-border/60 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Batch Size:</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={enrichBatchSize}
                    onChange={(e) => setEnrichBatchSize(parseInt(e.target.value, 10) || 20)}
                    className="w-16 px-2 py-1 rounded bg-background border border-border text-foreground font-mono text-center"
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Max Startups to Process:</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={enrichMaxCompanies}
                    onChange={(e) => setEnrichMaxCompanies(parseInt(e.target.value, 10) || 20)}
                    className="w-16 px-2 py-1 rounded bg-background border border-border text-foreground font-mono text-center"
                  />
                </div>
              </div>

              {enrichResult && (
                <div className="p-3 bg-indigo-500/10 border border-indigo-500/30 rounded-xl text-xs space-y-1 text-indigo-300">
                  <div className="font-bold text-foreground">Enrichment Completed:</div>
                  <div>Scanned: {enrichResult.totalScanned || 0}</div>
                  <div>Enriched: {enrichResult.enrichedCount || 0}</div>
                  <div>Failed / Needs Review: {enrichResult.failedCount || 0}</div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => setEnrichModalOpen(false)}
                  disabled={enrichRunning}
                  className="px-3 py-1.5 rounded-xl border border-border bg-card text-muted-foreground hover:bg-muted text-xs font-semibold"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleRunBatchEnrichment}
                  disabled={enrichRunning}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5"
                >
                  {enrichRunning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Execute Location Enrichment
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── Startup Radar — Startup Crawler & Discovery Modal ── */}
      <AnimatePresence>
        {discoveryModalOpen && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-xl p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2 text-indigo-400">
                  <Compass className="w-5 h-5" />
                  <h3 className="text-base font-bold text-white">Startup Radar — Startup Crawler</h3>
                </div>
                <button
                  onClick={() => {
                    setDiscoveryModalOpen(false);
                    setDiscoveryResult(null);
                  }}
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-zinc-300">
                Execute the live Startup Radar startup discovery crawler. Candidates from verified external startup directories are fetched, normalized, deduplicated against existing database records in one indexed query, and newly discovered startups are persisted directly into PostgreSQL.
              </p>

              <div className="space-y-4">
                {/* Source Selection */}
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                    Startup Crawler Source
                  </label>
                  <select
                    value={discoverySource}
                    onChange={(e) => setDiscoverySource(e.target.value)}
                    disabled={discoveryRunning}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="echai_delhi_grid">eChai Delhi-NCR Startup Grid (Live External Crawler)</option>
                    <option value="delhi_ncr_ecosystem_seed">Delhi NCR Tech Ecosystem Registry (Curated Ecosystem Seed)</option>
                  </select>
                </div>

                {/* Candidate Ingestion Limit & Dry Run Toggle */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Max Ingestion Limit
                    </label>
                    <select
                      value={discoveryLimit}
                      onChange={(e) => setDiscoveryLimit(parseInt(e.target.value, 10))}
                      disabled={discoveryRunning}
                      className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value={20}>20 Startups (Conservative)</option>
                      <option value={30}>30 Startups (Standard)</option>
                      <option value={50}>50 Startups (Extended)</option>
                      <option value={100}>100 Startups (Maximum)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Execution Mode
                    </label>
                    <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800">
                      <input
                        type="checkbox"
                        id="locations-dry-run-check"
                        checked={discoveryDryRun}
                        onChange={(e) => setDiscoveryDryRun(e.target.checked)}
                        disabled={discoveryRunning}
                        className="rounded bg-zinc-900 border-zinc-700 text-indigo-600 focus:ring-0"
                      />
                      <label htmlFor="locations-dry-run-check" className="text-xs text-zinc-300 font-medium cursor-pointer">
                        Dry Run (Simulation)
                      </label>
                    </div>
                  </div>
                </div>

                {discoveryDryRun && (
                  <p className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                    <strong>Dry Run Mode:</strong> Candidates will be fetched, normalized, and evaluated against the database for duplicates and matches, but NO records will be modified or created.
                  </p>
                )}

                {/* Discovery Execution Results Table */}
                {discoveryResult && (
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        Crawler Execution Results ({discoveryResult.dryRun ? 'Dry Run Simulation' : 'Live Execution'})
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400">
                        {discoveryResult.durationMs}ms
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Discovered</span>
                        <span className="text-sm font-bold text-white font-mono">{discoveryResult.totalDiscovered}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Normalized</span>
                        <span className="text-sm font-bold text-indigo-300 font-mono">{discoveryResult.totalNormalized}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Intra-Batch Dups</span>
                        <span className="text-sm font-bold text-zinc-400 font-mono">{discoveryResult.totalDuplicates}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Existing Matches</span>
                        <span className="text-sm font-bold text-sky-400 font-mono">{discoveryResult.totalMatched}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">
                          {discoveryResult.dryRun ? 'Potential Promotions' : 'New Startups Created'}
                        </span>
                        <span className="text-sm font-bold text-emerald-400 font-mono">{discoveryResult.totalPromoted}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Needs Review</span>
                        <span className="text-sm font-bold text-amber-400 font-mono">{discoveryResult.totalNeedsReview}</span>
                      </div>
                    </div>

                    <div className="text-[11px] text-zinc-400 pt-1 font-mono">
                      Batch ID: <span className="text-zinc-300">{discoveryResult.batchId}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setDiscoveryModalOpen(false);
                    setDiscoveryResult(null);
                  }}
                  disabled={discoveryRunning}
                  className="px-3.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-medium"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleRunDiscovery}
                  disabled={discoveryRunning}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-semibold flex items-center gap-1.5 shadow disabled:opacity-50"
                >
                  {discoveryRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Running Startup Crawler…
                    </>
                  ) : (
                    <>
                      <Compass className="w-3.5 h-3.5" />
                      {discoveryDryRun ? 'Simulate Startup Crawler' : 'Run Startup Crawler'}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
