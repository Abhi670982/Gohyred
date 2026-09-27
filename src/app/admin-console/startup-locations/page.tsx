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
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CATEGORY_TABS,
  type StartupRadarCategory,
  type CoreStartupCategory,
} from '@/lib/startup-radar/classification';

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
  category: CoreStartupCategory;
  categoryLabel: string;
  categoryBadgeClass: string;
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

interface ListResponse {
  success: boolean;
  data?: {
    items: AdminStartupItem[];
    nextCursor: string | null;
    total: number;
    categoryCounts: Record<StartupRadarCategory, number>;
    pageSize: number;
  };
  error?: string;
}

// Leaflet Manual Pin Picker must not SSR
const ManualPinPicker = dynamic(() => import('@/components/admin/ManualPinPicker'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-64 rounded-xl border border-border bg-muted/40 flex items-center justify-center text-xs text-muted-foreground">
      Loading map…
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
    UNVERIFIED_WEBSITE: 0,
    MISSING_ADDRESS: 0,
    SUSPICIOUS: 0,
    HISTORY: 0,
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
  const [manualPin, setManualPin] = useState<{ latitude: number; longitude: number } | null>(null);
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [pinMode, setPinMode] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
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
    if (makeLive && (item.latitude == null || item.longitude == null)) {
      showToast('error', 'Latitude and longitude are required before this startup can be made live.');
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

  // ── Archive (Soft-Delete) / Restore ──────────────────────────────────────
  const handleArchive = async (item: AdminStartupItem) => {
    if (!confirm(`Archive "${item.name}"? It will be removed from live radar and active lists but preserved in HISTORY.`)) {
      return;
    }
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/admin/startups/${item.id}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Archived via Startup Locations console' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to archive startup');
      }
      showToast('success', 'Startup archived successfully');
      refresh();
    } catch (err: any) {
      showToast('error', err.message || 'Could not archive startup');
    } finally {
      setActionInProgress(null);
    }
  };

  const handleRestore = async (item: AdminStartupItem) => {
    setActionInProgress(item.id);
    try {
      const res = await fetch(`/api/admin/startups/${item.id}/restore`, {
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
    if (item.latitude != null && item.longitude != null) {
      setManualPin({ latitude: item.latitude, longitude: item.longitude });
      setLatInput(String(item.latitude));
      setLngInput(String(item.longitude));
      setPinMode(true);
    } else {
      setManualPin(null);
      setLatInput('');
      setLngInput('');
      setPinMode(false);
    }
    setConfirmOpen(false);
    setReviewError(null);
  };

  const closeReview = () => {
    setSelected(null);
    setAddress('');
    setSourceUrl('');
    setManualPin(null);
    setLatInput('');
    setLngInput('');
    setPinMode(false);
    setConfirmOpen(false);
    setReviewError(null);
  };

  const handleVerify = async () => {
    if (!selected || !address.trim()) return;
    setSaving(true);
    setReviewError(null);
    try {
      const body: Record<string, unknown> = { address: address.trim() };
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
        if (data.code === 'geocode_failed' && !pinMode) setPinMode(true);
      }
    } catch {
      const msg = 'Network error while saving the location.';
      showToast('error', msg);
      setReviewError(msg);
    } finally {
      setSaving(false);
      setConfirmOpen(false);
    }
  };

  function parseLatLng(lat: string, lng: string): { latitude: number; longitude: number } | null {
    const la = parseFloat(lat.trim());
    const lo = parseFloat(lng.trim());
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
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
    return null;
  })();

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const canSave = Boolean(address.trim()) && !saving;
  const canSavePin = canSave && Boolean(manualPin);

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
            Startup Radar — Locations & Classification
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Manage company coordinates, classification categories, live radar eligibility, and verification queues.
          </p>
        </div>
        <div className="flex items-center gap-2">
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

      {/* ── Category Navigation Tabs (EXACT ORDER ENFORCED) ── */}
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
              {selectedCategory === 'VERIFIED'
                ? 'Startups with both website and verified coordinates will appear here.'
                : selectedCategory === 'MISSING_ADDRESS'
                ? 'Startups with a website needing physical coordinates appear here.'
                : 'Use search or switch categories to explore other records.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">Location & Coordinates</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Live Status</th>
                  <th className="py-2.5 px-4">Provenance</th>
                  <th className="py-2.5 px-4">Audit / History</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {items.map((item) => {
                  const isBusy = actionInProgress === item.id;
                  const hasCoords = item.latitude != null && item.longitude != null;

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-muted/20 transition-colors ${
                        item.isDeleted ? 'opacity-60 bg-red-950/10' : ''
                      }`}
                    >
                      {/* Company & Website */}
                      <td className="py-3 px-4 min-w-[180px]">
                        <div className="font-semibold text-foreground flex items-center gap-1.5">
                          {item.name}
                          {item.isDeleted && (
                            <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-red-500/20 text-red-400 border border-red-500/30">
                              ARCHIVED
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
                      </td>

                      {/* Location & Coordinates */}
                      <td className="py-3 px-4 min-w-[180px]">
                        {hasCoords ? (
                          <div className="space-y-0.5">
                            <div className="font-mono text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                              <MapPinned className="w-3 h-3 text-emerald-400" />
                              {item.latitude?.toFixed(4)}, {item.longitude?.toFixed(4)}
                            </div>
                            <div className="text-[10px] text-muted-foreground truncate max-w-[200px]">
                              {item.address || item.city || 'NCR Location'}
                            </div>
                          </div>
                        ) : (
                          <div className="text-muted-foreground text-[11px] italic flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-muted-foreground/60" />
                            No coordinates
                          </div>
                        )}
                      </td>

                      {/* Classification Category Badge */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${item.categoryBadgeClass}`}
                        >
                          {item.categoryLabel}
                        </span>
                        {item.isSuspicious && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.isSuspiciousWebsite && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-red-500/10 text-red-400 border border-red-500/30">
                                SUSPECT SITE
                              </span>
                            )}
                            {item.isSuspiciousLocation && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                                SUSPECT LOCATION
                              </span>
                            )}
                          </div>
                        )}
                        {item.needsReviewReason && (
                          <div className="text-[9px] text-amber-400 mt-0.5 max-w-[140px] truncate" title={item.needsReviewReason}>
                            {item.needsReviewReason}
                          </div>
                        )}
                      </td>

                      {/* Live Status */}
                      <td className="py-3 px-4 whitespace-nowrap">
                        {item.isLive ? (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border-emerald-500/30 flex items-center gap-1 w-fit">
                            <Radio className="w-2.5 h-2.5 text-emerald-400 animate-pulse" />
                            LIVE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider bg-zinc-500/10 text-zinc-400 border-zinc-500/30 flex items-center gap-1 w-fit">
                            OFFLINE
                          </span>
                        )}
                      </td>

                      {/* Source / Provenance */}
                      <td className="py-3 px-4 whitespace-nowrap text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground/80">{item.source || item.dataSource || 'CRAWLER'}</span>
                        {item.attempts > 0 && (
                          <div className="text-[10px] text-muted-foreground mt-0.5">
                            {item.attempts} attempt{item.attempts === 1 ? '' : 's'}
                          </div>
                        )}
                      </td>

                      {/* Audit / History */}
                      <td className="py-3 px-4 text-[10px] text-muted-foreground min-w-[140px]">
                        <div>Added: {new Date(item.createdAt).toLocaleDateString()}</div>
                        {item.lastVerifiedAt && (
                          <div className="text-emerald-400/80">
                            Verified: {new Date(item.lastVerifiedAt).toLocaleDateString()}
                          </div>
                        )}
                        {item.verifiedByAdminEmail && (
                          <div className="truncate max-w-[130px]" title={item.verifiedByAdminEmail}>
                            By: {item.verifiedByAdminEmail}
                          </div>
                        )}
                        {item.isDeleted && item.deletedAt && (
                          <div className="text-red-400">
                            Archived: {new Date(item.deletedAt).toLocaleDateString()}
                          </div>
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
                            title="Verify or adjust coordinates"
                          >
                            <MapPin className="w-3 h-3" />
                            {hasCoords ? 'Edit Location' : 'Add Location'}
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

      {/* ── Location Verification Modal (Exact Pin / Coordinate Picker) ── */}
      <AnimatePresence>
        {selected && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className={`bg-card border border-border rounded-2xl w-full shadow-2xl flex flex-col max-h-[96vh] transition-all duration-200 ${
                pinMode ? 'max-w-3xl' : 'max-w-md'
              }`}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between px-5 pt-4 pb-3 border-b border-border/60 flex-shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">{selected.name}</h3>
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

                {/* Office Address (Optional label) */}
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                    <span>Office Address</span>
                    <span className="text-[10px] text-muted-foreground font-normal">
                      Optional metadata
                    </span>
                  </label>
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="e.g. Tower A, DLF Cyber City, Phase 2, Gurugram, Haryana 122002"
                    className="w-full text-xs px-3 py-2 rounded-xl bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground resize-none"
                  />
                </div>

                {/* Pin Placement Mode Toggle */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <MapPinned className="w-3.5 h-3.5 text-primary" />
                      Map Coordinates (Latitude & Longitude)
                      <span className="text-red-400 font-bold">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setPinMode(!pinMode)}
                      className="text-[11px] text-primary hover:underline font-medium flex items-center gap-1"
                    >
                      {pinMode ? 'Hide interactive map' : 'Open interactive map picker'}
                    </button>
                  </div>

                  {pinMode && (
                    <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-2.5">
                      <p className="text-[11px] text-muted-foreground">
                        Click on the map to set exact coordinates or adjust the numbers below. Manual coordinates are authoritative and will be rendered exactly on Startup Radar.
                      </p>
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
                  )}

                  {/* Manual Coordinate Text Inputs */}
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
                        placeholder="28.4595"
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
                        placeholder="77.0266"
                        className="w-full text-xs px-2.5 py-1.5 font-mono rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground"
                      />
                    </div>
                  </div>

                  {latLngInputError && (
                    <p className="text-[11px] text-red-400">{latLngInputError}</p>
                  )}
                </div>

                {/* Evidence URL (Optional) */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-foreground">
                    Evidence / Source URL (Optional)
                  </label>
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://company.com/contact"
                    className="w-full text-xs px-3 py-1.5 rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground"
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
                Runs background location discovery on startups missing physical office markers. Scrapes contact/career pages, parses addresses, and geocodes verified street-level locations.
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
                  Run Discovery
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
