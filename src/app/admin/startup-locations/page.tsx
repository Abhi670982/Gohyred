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
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

interface QueueItem {
  startupId: string;
  name: string;
  website: string | null;
  city: string | null;
  statusLabel: string;
  statusTone: 'pending' | 'retrying' | 'exhausted' | 'submitted';
  enrichmentStatus: string | null;
  attempts: number;
  lastErrorCategory: string | null;
  createdAt: string;
}

interface QueueResponse {
  success: boolean;
  data?: {
    items: QueueItem[];
    nextCursor: string | null;
    total: number;
    pageSize: number;
  };
  error?: string;
}

// Leaflet must not SSR — same pattern as the public Startup Radar map.
const ManualPinPicker = dynamic(() => import('@/components/admin/ManualPinPicker'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-64 rounded-xl border border-border bg-muted/40 flex items-center justify-center text-xs text-muted-foreground">
      Loading map…
    </div>
  ),
});

const TONE_STYLES: Record<QueueItem['statusTone'], string> = {
  pending:   'bg-amber-500/10 text-amber-400 border-amber-500/30',
  retrying:  'bg-blue-500/10 text-blue-400 border-blue-500/30',
  exhausted: 'bg-red-500/10 text-red-400 border-red-500/30',
  submitted: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
};

export default function AdminStartupLocations() {
  // ── Queue state ─────────────────────────────────────────────────────────
  const [items, setItems]           = useState<QueueItem[]>([]);
  const [total, setTotal]           = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading]       = useState(true);
  const [listError, setListError]   = useState<string | null>(null);

  const [search, setSearch]               = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pageSize] = useState(20);

  // Cursor stack for Previous navigation.
  const [cursorStack, setCursorStack] = useState<(string | null)[]>([null]);
  const [pageIndex, setPageIndex]     = useState(0);

  // ── Review panel state ─────────────────────────────────────────────────
  const [selected, setSelected]   = useState<QueueItem | null>(null);
  const [address, setAddress]     = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [manualPin, setManualPin] = useState<{ latitude: number; longitude: number } | null>(null);
  /** Controlled string values for the lat/lng text inputs — kept separate so
   *  the user can type freely without the inputs snapping while they type. */
  const [latInput, setLatInput]   = useState('');
  const [lngInput, setLngInput]   = useState('');
  /** True when the admin explicitly opened the pin picker (before or after geocode failure). */
  const [pinMode, setPinMode]         = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving]           = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // ── Auto-enrichment modal state ──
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

  const handleRunEnrichment = async () => {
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
        throw new Error(data.error || 'Enrichment failed');
      }
      setEnrichResult(data.data);
      showToast('success', data.message || 'Enrichment run finished');
      if (!enrichDryRun) {
        refresh();
      }
    } catch (err: any) {
      showToast('error', err.message || 'Enrichment failed');
    } finally {
      setEnrichRunning(false);
    }
  };

  const handleEnrichSingle = async (startupId: string) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/startup-locations/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startupId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Auto-discovery could not find physical office.');
      }
      showToast('success', data.message || 'Startup location enriched successfully!');
      refresh();
      closeReview();
    } catch (err: any) {
      showToast('error', err.message || 'Auto-enrichment failed');
    } finally {
      setSaving(false);
    }
  };

  // ── Search debounce ────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);


  // ── Queue fetch ────────────────────────────────────────────────────────
  const fetchPage = useCallback(async (cursor: string | null) => {
    setLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams({ pageSize: String(pageSize) });
      if (cursor) params.set('cursor', cursor);
      if (debouncedSearch.length >= 2) params.set('q', debouncedSearch);
      const res  = await fetch(`/api/admin/startup-locations?${params}`);
      const data: QueueResponse = await res.json();
      if (data.success && data.data) {
        setItems(data.data.items);
        setTotal(data.data.total);
        setNextCursor(data.data.nextCursor);
      } else {
        setListError(data.error || 'Failed to load queue.');
      }
    } catch {
      setListError('Network error while loading the queue.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, pageSize]);

  useEffect(() => {
    setCursorStack([null]);
    setPageIndex(0);
    fetchPage(null);
  }, [debouncedSearch, fetchPage]);

  const goToNext = () => {
    if (!nextCursor) return;
    setCursorStack((prev) => { const c = [...prev]; c[pageIndex + 1] = nextCursor; return c; });
    setPageIndex((p) => p + 1);
    fetchPage(nextCursor);
  };
  const goToPrev = () => {
    if (pageIndex === 0) return;
    const prev = cursorStack[pageIndex - 1] ?? null;
    setPageIndex((p) => Math.max(0, p - 1));
    fetchPage(prev);
  };

  // ── Review panel helpers ───────────────────────────────────────────────
  const openReview = (item: QueueItem) => {
    setSelected(item);
    setAddress('');
    setSourceUrl('');
    setManualPin(null);
    setLatInput('');
    setLngInput('');
    setPinMode(false);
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
        body.latitude  = manualPin.latitude;
        body.longitude = manualPin.longitude;
      }
      const res  = await fetch(`/api/admin/startup-locations/${selected.startupId}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (data.success) {
        showToast('success', data.message || 'Location verified — marker is live on Startup Radar.');
        // Optimistically remove from queue; refetch confirms.
        setItems((prev) => prev.filter((i) => i.startupId !== selected.startupId));
        setTotal((t) => Math.max(0, t - 1));
        closeReview();
      } else {
        const msg = data.error || 'Location could not be verified.';
        showToast('error', msg);
        setReviewError(msg);
        // Geocode miss → auto-surface the pin picker as the next step.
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

  const refresh = () => fetchPage(cursorStack[pageIndex] ?? null);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const canSave = Boolean(address.trim()) && !saving;
  const canSavePin = canSave && Boolean(manualPin);

  /**
   * Parse and validate the raw lat/lng strings typed by the admin.
   * Returns a valid pin object when both are finite numbers in valid
   * geographic ranges. No regional bounds check — the server accepts
   * any valid coordinate.
   */
  const DELHI_NCR_BOUNDS = { south: 27.9, north: 29.0, west: 76.5, east: 77.9 } as const;
  function parseLatLng(lat: string, lng: string): { latitude: number; longitude: number } | null {
    const la = parseFloat(lat.trim());
    const lo = parseFloat(lng.trim());
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null;
    if (la < -90 || la > 90 || lo < -180 || lo > 180) return null;
    return { latitude: la, longitude: lo };
  }

  /** Sync typed lat/lng into manualPin state. */
  const handleLatLngInput = (lat: string, lng: string) => {
    setManualPin(parseLatLng(lat, lng));
  };

  /** Inline validation message for the coordinate inputs — null when silent. */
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

  // ── Render ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-5 pb-12">

      {/* Toast */}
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
            {toast.kind === 'success'
              ? <CheckCircle className="w-3.5 h-3.5 flex-shrink-0" />
              : <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />}
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <MapPin className="w-5 h-5 text-primary" />
            Startup Locations Needed
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Companies with no verified map marker. Enter a physical address or place a pin to add them to Startup Radar.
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


      {/* Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 bg-card/60 border border-border/60 px-3 py-2 rounded-xl">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Clock className="w-3.5 h-3.5" />
          <span><span className="font-bold text-foreground">{total}</span> pending</span>
        </div>
        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company…"
            className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50"
          />
        </div>
      </div>

      {listError && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl p-3 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" /> {listError}
        </div>
      )}

      {/* Queue table */}
      <div className="bg-card border border-border/60 rounded-2xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-10 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-xs">Loading queue…</p>
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <Building2 className="w-7 h-7 text-muted-foreground mx-auto opacity-40" />
            <p className="text-sm font-semibold text-foreground">
              {debouncedSearch ? 'No companies match.' : 'Nothing pending.'}
            </p>
            <p className="text-xs text-muted-foreground">
              Companies appear here when automation cannot resolve their physical address.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th className="py-2.5 px-4">Company</th>
                  <th className="py-2.5 px-4">City</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 text-foreground">
                {items.map((item) => (
                  <tr key={item.startupId} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-foreground">{item.name}</div>
                      {item.website && (
                        <a href={item.website} target="_blank" rel="noreferrer"
                          className="text-primary hover:underline text-[10px] flex items-center gap-1 mt-0.5 w-fit">
                          <Globe className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate max-w-[200px]">{item.website}</span>
                          <ExternalLink className="w-2.5 h-2.5 flex-shrink-0 opacity-60" />
                        </a>
                      )}
                    </td>
                    <td className="py-3 px-4 text-muted-foreground text-[11px]">{item.city || '—'}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider whitespace-nowrap ${TONE_STYLES[item.statusTone]}`}>
                        {item.statusLabel}
                      </span>
                      {item.attempts > 0 && (
                        <div className="text-[10px] text-muted-foreground mt-0.5">
                          {item.attempts} attempt{item.attempts === 1 ? '' : 's'}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => openReview(item)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500 hover:text-white transition-all text-xs font-semibold"
                      >
                        Add location
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && items.length > 0 && (
          <div className="px-4 py-3 border-t border-border/60 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Page {pageIndex + 1} / ~{totalPages} · {total} pending</span>
            <div className="flex items-center gap-2">
              <button disabled={pageIndex === 0} onClick={goToPrev}
                className="px-2.5 py-1 rounded-lg border border-border bg-card disabled:opacity-40 hover:bg-muted transition-all flex items-center gap-1">
                <ChevronLeft className="w-3.5 h-3.5" /> Prev
              </button>
              <button disabled={!nextCursor} onClick={goToNext}
                className="px-2.5 py-1 rounded-lg border border-border bg-card disabled:opacity-40 hover:bg-muted transition-all flex items-center gap-1">
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Review modal ───────────────────────────────────────────────────── */}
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
              {/* Modal header */}
              <div className="flex items-start justify-between px-5 pt-4 pb-3 border-b border-border/60 flex-shrink-0">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">{selected.name}</h3>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    {selected.city && (
                      <span className="text-[11px] text-muted-foreground">{selected.city}</span>
                    )}
                    {selected.website && (
                      <a href={selected.website} target="_blank" rel="noreferrer"
                        className="text-[11px] text-primary hover:underline flex items-center gap-1">
                        <Globe className="w-3 h-3" />website
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    <span className={`px-1.5 py-0.5 rounded-full border text-[9px] font-bold uppercase tracking-wider ${TONE_STYLES[selected.statusTone]}`}>
                      {selected.statusLabel}
                    </span>
                  </div>
                </div>
                <button onClick={closeReview}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted flex-shrink-0 ml-2">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Scrollable body */}
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4">

                {/* Address input */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-foreground block">
                    Physical address <span className="text-red-400">*</span>
                  </label>
                  <textarea
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={"e.g. 11th Floor, Tower A, DLF Cyber City\nPhase 2, Sector 24, Gurugram 122002, India"}
                    className="w-full p-2.5 rounded-xl bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-primary text-xs resize-none"
                    rows={3}
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Must include street/sector, city, and ideally a 6-digit PIN. City-only addresses are rejected. Geocoded and verified against Delhi NCR before the marker is created.
                  </p>
                </div>

                {/* Source URL */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-foreground block">
                    Source URL <span className="text-muted-foreground font-normal">(optional)</span>
                  </label>
                  <input
                    type="url"
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://company.com/contact or careers page"
                    className="w-full p-2.5 rounded-xl bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-primary text-xs"
                  />
                </div>

                {/* Manual pin section — visible when toggled OR after geocode failure */}
                {pinMode && (
                  <div className="space-y-2 bg-muted/30 border border-border/50 rounded-xl p-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                      <MapPinned className="w-3.5 h-3.5 text-indigo-400" />
                      Place Pin Manually
                    </div>

                    {/* ── Direct coordinate inputs ─────────────────────── */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-foreground block">
                          Latitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={latInput}
                          onChange={(e) => {
                            setLatInput(e.target.value);
                            handleLatLngInput(e.target.value, lngInput);
                          }}
                          placeholder="e.g. 28.4595"
                          className="w-full p-2 rounded-lg bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-indigo-500/60 text-xs font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-semibold text-foreground block">
                          Longitude
                        </label>
                        <input
                          type="number"
                          step="any"
                          value={lngInput}
                          onChange={(e) => {
                            setLngInput(e.target.value);
                            handleLatLngInput(latInput, e.target.value);
                          }}
                          placeholder="e.g. 77.0266"
                          className="w-full p-2 rounded-lg bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-indigo-500/60 text-xs font-mono"
                        />
                      </div>
                    </div>

                    {/* Validation feedback */}
                    {latLngInputError && (
                      <p className="text-[10px] text-red-400 flex items-center gap-1">
                        <AlertCircle className="w-3 h-3 flex-shrink-0" />
                        {latLngInputError}
                      </p>
                    )}
                    {!latLngInputError && manualPin && (
                      <p className="text-[10px] text-emerald-400 flex items-center gap-1">
                        <CheckCircle className="w-3 h-3 flex-shrink-0" />
                        Valid coordinates — marker will appear at this location.
                      </p>
                    )}

                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground pt-1">
                      <span className="border-t border-border/50 flex-1" />
                      <span className="uppercase tracking-wider font-semibold">or click the map</span>
                      <span className="border-t border-border/50 flex-1" />
                    </div>

                    <p className="text-[10px] text-muted-foreground">
                      Click the exact building on the map, drag to fine-tune, then click
                      <strong className="text-foreground"> Save Location</strong> below. Coordinates are saved exactly as placed.
                    </p>
                    {/* Map — clicking/dragging also fills the lat/lng inputs */}
                    <ManualPinPicker
                      city={selected.city}
                      pin={manualPin}
                      onPinChange={(pin) => {
                        setManualPin(pin);
                        if (pin) {
                          setLatInput(String(pin.latitude));
                          setLngInput(String(pin.longitude));
                        } else {
                          setLatInput('');
                          setLngInput('');
                        }
                      }}
                    />
                  </div>
                )}

                {/* Inline error */}
                {reviewError && (
                  <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl p-2.5 flex items-start gap-2 text-[11px]">
                    <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                    <span>{reviewError}</span>
                  </div>
                )}
              </div>

              {/* Action footer */}
              <div className="px-5 py-3 border-t border-border/60 flex items-center justify-between gap-2 flex-shrink-0">
                {/* Left: pin toggle + auto-enrich */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !pinMode;
                      setPinMode(next);
                      if (!next) {
                        setManualPin(null);
                        setLatInput('');
                        setLngInput('');
                      }
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                      pinMode
                        ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40'
                        : 'bg-transparent text-muted-foreground border-border hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {pinMode ? 'Hide map' : 'Place pin'}
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => selected && handleEnrichSingle(selected.startupId)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-500/30 bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 transition-all disabled:opacity-50"
                    title="Attempt automated discovery and verification"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Auto-Enrich
                  </button>
                </div>

                {/* Right: cancel + primary action */}
                <div className="flex items-center gap-2">
                  <button
                    disabled={saving}
                    onClick={closeReview}
                    className="px-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted disabled:opacity-50"
                  >
                    Cancel
                  </button>

                  {/* Manual-pin mode: show "Save Location" → opens confirm dialog */}
                  {pinMode && manualPin ? (
                    <button
                      disabled={!canSavePin}
                      onClick={() => setConfirmOpen(true)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold hover:bg-indigo-600 transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Save Location
                    </button>
                  ) : (
                    /* Geocode mode: verify directly */
                    <button
                      disabled={!canSave}
                      onClick={handleVerify}
                      className="px-3 py-1.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold hover:bg-indigo-600 transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {saving
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <CheckCircle className="w-3.5 h-3.5" />}
                      Verify &amp; Add to Radar
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── Manual-pin confirmation dialog ────────────────────────────────── */}
      <AnimatePresence>
        {confirmOpen && selected && manualPin && (
          <div className="fixed inset-0 z-[100001] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-card border border-border rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-indigo-500/10 text-indigo-400">
                  <MapPinned className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">Confirm Location</h3>
                  <p className="text-muted-foreground text-[11px]">This marker will go live on Startup Radar immediately.</p>
                </div>
              </div>

              <div className="bg-muted/30 p-3 rounded-xl border border-border/50 space-y-1 text-[11px]">
                <div><span className="text-muted-foreground">Company: </span><span className="font-semibold">{selected.name}</span></div>
                <div><span className="text-muted-foreground">Address: </span><span>{address.trim()}</span></div>
                <div>
                  <span className="text-muted-foreground">Pin: </span>
                  <span className="font-mono text-foreground">
                    {manualPin.latitude.toFixed(6)}, {manualPin.longitude.toFixed(6)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1 border-t border-border/60">
                <button
                  disabled={saving}
                  onClick={() => setConfirmOpen(false)}
                  className="px-3 py-1.5 rounded-xl border border-border bg-card text-foreground text-xs font-semibold hover:bg-muted"
                >
                  Back
                </button>
                <button
                  disabled={saving}
                  onClick={handleVerify}
                  className="px-3 py-1.5 rounded-xl bg-indigo-500 text-white text-xs font-semibold hover:bg-indigo-600 transition-all flex items-center gap-1.5 disabled:opacity-50"
                >
                  {saving
                    ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    : <CheckCircle className="w-3.5 h-3.5" />}
                  Confirm &amp; Add to Startup Radar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── Auto-Enrichment Batch Modal ────────────────────────────────────── */}
      <AnimatePresence>
        {enrichModalOpen && (
          <div className="fixed inset-0 z-[100001] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-card border border-border rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-2 text-indigo-400">
                  <Navigation className="w-5 h-5" />
                  <h3 className="text-base font-bold text-foreground">Automated Location Enrichment</h3>
                </div>
                <button
                  onClick={() => {
                    setEnrichModalOpen(false);
                    setEnrichResult(null);
                  }}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-muted-foreground">
                Discovers official company websites, extracts physical office addresses via JSON-LD and contact pages, and resolves verified coordinates using the cached geocoder pipeline.
              </p>

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block mb-1">
                      Batch Ingestion Limit
                    </label>
                    <select
                      value={enrichMaxCompanies}
                      onChange={(e) => setEnrichMaxCompanies(parseInt(e.target.value, 10))}
                      disabled={enrichRunning}
                      className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                    >
                      <option value={10}>10 Startups (Fast)</option>
                      <option value={20}>20 Startups (Standard)</option>
                      <option value={50}>50 Startups (Extended)</option>
                      <option value={100}>100 Startups (Maximum)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block mb-1">
                      Execution Mode
                    </label>
                    <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-background border border-border">
                      <input
                        type="checkbox"
                        id="enrich-dry-run-check"
                        checked={enrichDryRun}
                        onChange={(e) => setEnrichDryRun(e.target.checked)}
                        disabled={enrichRunning}
                        className="rounded border-border text-primary focus:ring-0"
                      />
                      <label htmlFor="enrich-dry-run-check" className="text-xs text-foreground font-medium cursor-pointer">
                        Dry Run (Simulation)
                      </label>
                    </div>
                  </div>
                </div>

                {enrichDryRun && (
                  <p className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                    <strong>Dry Run Enabled:</strong> Simulates website contact discovery without modifying database records or calling geocoders.
                  </p>
                )}

                {enrichResult && (
                  <div className="bg-background border border-border/80 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-border/60 pb-2">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <CheckCircle className="w-4 h-4 text-emerald-400" />
                        Enrichment Results ({enrichResult.dryRun ? 'Dry Run' : 'Completed'})
                      </span>
                      {enrichResult.durationMs && (
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {enrichResult.durationMs}ms
                        </span>
                      )}
                    </div>

                    {enrichResult.dryRun ? (
                      <div className="text-xs space-y-1">
                        <p className="text-muted-foreground">Analyzed: <strong className="text-foreground">{enrichResult.analyzed}</strong> startups</p>
                        <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                          {enrichResult.rows?.map((r: any, idx: number) => (
                            <div key={idx} className="bg-muted/40 p-2 rounded-lg text-[11px] flex items-center justify-between">
                              <span className="font-semibold">{r.name}</span>
                              <span className="text-muted-foreground">{r.officesFound} offices ({r.ncrCityOffices} NCR)</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="bg-muted/40 rounded-lg p-2.5 border border-border/40">
                          <span className="text-[10px] text-muted-foreground block uppercase font-medium">Claimed</span>
                          <span className="text-sm font-bold text-foreground font-mono">{enrichResult.claimed || 0}</span>
                        </div>
                        <div className="bg-muted/40 rounded-lg p-2.5 border border-border/40">
                          <span className="text-[10px] text-muted-foreground block uppercase font-medium">Succeeded</span>
                          <span className="text-sm font-bold text-emerald-400 font-mono">{enrichResult.succeeded || 0}</span>
                        </div>
                        <div className="bg-muted/40 rounded-lg p-2.5 border border-border/40">
                          <span className="text-[10px] text-muted-foreground block uppercase font-medium">Radar Eligible</span>
                          <span className="text-sm font-bold text-indigo-400 font-mono">{enrichResult.radarEligibleLocations || 0}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => {
                    setEnrichModalOpen(false);
                    setEnrichResult(null);
                  }}
                  disabled={enrichRunning}
                  className="px-3.5 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs text-foreground font-medium"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleRunEnrichment}
                  disabled={enrichRunning}
                  className="px-4 py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-xs text-primary-foreground font-semibold flex items-center gap-1.5 shadow"
                >
                  {enrichRunning ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Enriching Locations…
                    </>
                  ) : (
                    <>
                      <Navigation className="w-3.5 h-3.5" />
                      {enrichDryRun ? 'Simulate Enrichment' : 'Run Location Enrichment'}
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

