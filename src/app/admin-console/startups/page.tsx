'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Compass,
  Search,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  X,
  Building2,
  Globe,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  MapPin,
  ExternalLink,
  Plus,
  Trash2,
  RotateCcw,
  ShieldCheck,
  ShieldAlert,
  AlertCircle,
  HelpCircle,
  Eye,
  SlidersHorizontal,
  Info,
  Activity,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

// Types
type CategoryKey =
  | 'ALL'
  | 'WEBSITE_MISSING'
  | 'ADDRESS_MISSING'
  | 'NO_MARKER'
  | 'SUSPICIOUS_WEBSITE'
  | 'SUSPICIOUS_LOCATION'
  | 'NEEDS_REVIEW'
  | 'VERIFIED'
  | 'REMOVED';

interface LocationRecord {
  id: string;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  precision: string;
  isRadarEligible: boolean;
  isPrimary: boolean;
  verified: boolean;
  source: string;
}

interface StartupItem {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  website: string | null;
  domain: string | null;
  description: string | null;
  sector: string | null;
  fundingStage: string;
  employeeCountRange: string | null;
  city: string | null;
  area: string | null;
  verified: boolean;
  dataSource: string;
  activeJobCount: number;
  isWebsiteReachable: boolean | null;
  websiteHttpCode: number | null;
  websiteTlsValid: boolean | null;
  websiteCheckedAt: string | null;
  isSuspiciousWebsite: boolean;
  isSuspiciousLocation: boolean;
  needsReviewReason: string | null;
  reviewedByAdminEmail: string | null;
  reviewedAt: string | null;
  lastVerifiedAt: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  locations?: LocationRecord[];
}

interface CategoryCounts {
  ALL: number;
  WEBSITE_MISSING: number;
  ADDRESS_MISSING: number;
  NO_MARKER: number;
  SUSPICIOUS_WEBSITE: number;
  SUSPICIOUS_LOCATION: number;
  NEEDS_REVIEW: number;
  VERIFIED: number;
  REMOVED: number;
}

const CATEGORY_TABS: { key: CategoryKey; label: string; icon: any; tone: string }[] = [
  { key: 'ALL', label: 'All Startups', icon: Compass, tone: 'text-zinc-400 border-zinc-700' },
  { key: 'NEEDS_REVIEW', label: 'Needs Review', icon: AlertTriangle, tone: 'text-amber-400 border-amber-500/30' },
  { key: 'WEBSITE_MISSING', label: 'Website Missing', icon: Globe, tone: 'text-rose-400 border-rose-500/30' },
  { key: 'ADDRESS_MISSING', label: 'Address Missing', icon: MapPin, tone: 'text-orange-400 border-orange-500/30' },
  { key: 'NO_MARKER', label: 'No Radar Marker', icon: HelpCircle, tone: 'text-yellow-400 border-yellow-500/30' },
  { key: 'SUSPICIOUS_WEBSITE', label: 'Suspicious Website', icon: ShieldAlert, tone: 'text-red-400 border-red-500/30' },
  { key: 'SUSPICIOUS_LOCATION', label: 'Suspicious Location', icon: AlertCircle, tone: 'text-red-400 border-red-500/30' },
  { key: 'VERIFIED', label: 'Verified', icon: ShieldCheck, tone: 'text-emerald-400 border-emerald-500/30' },
  { key: 'REMOVED', label: 'Removed', icon: Trash2, tone: 'text-zinc-400 border-zinc-700' },
];

export default function AdminStartupsPage() {
  // Master list state
  const [items, setItems] = useState<StartupItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [category, setCategory] = useState<CategoryKey>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [dataSource, setDataSource] = useState('');
  const [verifiedFilter, setVerifiedFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('');

  // Counts
  const [counts, setCounts] = useState<CategoryCounts>({
    ALL: 0,
    WEBSITE_MISSING: 0,
    ADDRESS_MISSING: 0,
    NO_MARKER: 0,
    SUSPICIOUS_WEBSITE: 0,
    SUSPICIOUS_LOCATION: 0,
    NEEDS_REVIEW: 0,
    VERIFIED: 0,
    REMOVED: 0,
  });

  // Modals & Drawers
  const [selectedStartup, setSelectedStartup] = useState<StartupItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'metadata' | 'locations' | 'review' | 'lifecycle'>('metadata');
  const [drawerLoading, setDrawerLoading] = useState(false);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [startupToDelete, setStartupToDelete] = useState<StartupItem | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);

  // Discovery Modal State
  const [discoveryModalOpen, setDiscoveryModalOpen] = useState(false);
  const [discoverySource, setDiscoverySource] = useState('echai_delhi_grid');
  const [discoveryLimit, setDiscoveryLimit] = useState(30);
  const [discoveryDryRun, setDiscoveryDryRun] = useState(false);
  const [discoveryRunning, setDiscoveryRunning] = useState(false);
  const [discoveryResult, setDiscoveryResult] = useState<any>(null);

  // Manual Location State (Drawer)
  const [manualLocationAddress, setManualLocationAddress] = useState('');
  const [manualLocationLat, setManualLocationLat] = useState('');
  const [manualLocationLng, setManualLocationLng] = useState('');

  // Toast
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const showToast = (kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Fetch list
  const fetchStartups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(pageSize));
      params.set('category', category);
      if (debouncedSearch) params.set('q', debouncedSearch);
      if (dataSource) params.set('dataSource', dataSource);
      if (verifiedFilter) params.set('verified', verifiedFilter);
      if (cityFilter) params.set('city', cityFilter);

      const res = await fetch(`/api/admin/startups?${params.toString()}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to fetch startups');
      }

      setItems(json.data.items || []);
      setTotal(json.data.pagination.total || 0);
      setTotalPages(json.data.pagination.totalPages || 1);
      if (json.data.counts) {
        setCounts(json.data.counts);
      }
    } catch (err: any) {
      setError(err.message || 'An error occurred while loading startups');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, category, debouncedSearch, dataSource, verifiedFilter, cityFilter]);

  useEffect(() => {
    fetchStartups();
  }, [fetchStartups]);

  // Open detail drawer
  const openDetail = async (startup: StartupItem) => {
    setSelectedStartup(startup);
    setManualLocationAddress(startup.area || startup.locations?.[0]?.address || '');
    setManualLocationLat(startup.locations?.[0]?.latitude ? String(startup.locations[0].latitude) : '');
    setManualLocationLng(startup.locations?.[0]?.longitude ? String(startup.locations[0].longitude) : '');
    setDrawerOpen(true);
    setActiveTab('metadata');
    setDrawerLoading(true);
    try {
      const res = await fetch(`/api/admin/startups/${startup.id}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setSelectedStartup(json.data);
        setManualLocationAddress(json.data.area || json.data.locations?.[0]?.address || '');
        setManualLocationLat(json.data.locations?.[0]?.latitude ? String(json.data.locations[0].latitude) : '');
        setManualLocationLng(json.data.locations?.[0]?.longitude ? String(json.data.locations[0].longitude) : '');
      }
    } catch (err) {
      console.warn('Failed to load deep details:', err);
    } finally {
      setDrawerLoading(false);
    }
  };

  // Quick Action Handler
  const handleAction = async (startupId: string, action: string, extraData?: Record<string, any>) => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/startups/${startupId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extraData }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Action failed');
      }
      showToast('success', json.message || 'Updated successfully');
      fetchStartups();
      if (selectedStartup && selectedStartup.id === startupId) {
        setSelectedStartup(json.data);
      }
    } catch (err: any) {
      showToast('error', err.message || 'Action failed');
    } finally {
      setActionLoading(false);
    }
  };

  // Soft Delete Handler
  const handleSoftDelete = async () => {
    if (!startupToDelete) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/startups/${startupToDelete.id}/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: deleteReason }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to remove startup');
      }
      showToast('success', 'Startup soft-deleted successfully');
      setDeleteConfirmOpen(false);
      setStartupToDelete(null);
      setDeleteReason('');
      if (drawerOpen && selectedStartup?.id === startupToDelete.id) {
        setDrawerOpen(false);
      }
      fetchStartups();
    } catch (err: any) {
      showToast('error', err.message || 'Failed to remove startup');
    } finally {
      setActionLoading(false);
    }
  };

  // Restore Handler
  const handleRestore = async (startupId: string) => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/startups/${startupId}/restore`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to restore startup');
      }
      showToast('success', 'Startup restored successfully');
      fetchStartups();
      if (selectedStartup && selectedStartup.id === startupId) {
        setSelectedStartup(json.data);
      }
    } catch (err: any) {
      showToast('error', err.message || 'Failed to restore startup');
    } finally {
      setActionLoading(false);
    }
  };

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
        throw new Error(json.error || 'Startup crawler failed');
      }
      setDiscoveryResult(json.data);
      showToast('success', json.message || 'Startup crawler completed successfully');
      if (!discoveryDryRun) {
        fetchStartups();
      }
    } catch (err: any) {
      showToast('error', err.message || 'Startup crawler run failed');
    } finally {
      setDiscoveryRunning(false);
    }
  };


  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-6 right-6 z-50 px-4 py-3 rounded-xl border shadow-xl flex items-center gap-3 ${
              toast.kind === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                : 'bg-rose-950/90 border-rose-500/50 text-rose-200'
            }`}
          >
            {toast.kind === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-400" /> : <AlertCircle className="w-5 h-5 text-rose-400" />}
            <span className="text-sm font-medium">{toast.text}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
            <Compass className="w-7 h-7 text-indigo-400" />
            Startup Management & Data Quality
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            Master directory for Delhi NCR startups on Startup Radar. Inspect, verify, correct, and manage quality states.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setDiscoveryModalOpen(true)}
            className="px-3 py-2 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-300 text-xs font-medium border border-indigo-500/40 flex items-center gap-1.5 transition-colors shadow-sm"
          >
            <Compass className="w-3.5 h-3.5 text-indigo-400" />
            Run Startup Crawler
          </button>

          <Link
            href="/admin-console/startup-locations"
            className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-medium border border-zinc-700 flex items-center gap-1.5 transition-colors"
          >
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            Location Review Queue
          </Link>
          <button
            onClick={() => setAddModalOpen(true)}
            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 shadow-lg shadow-indigo-500/20 transition-all"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Startup
          </button>
        </div>
      </div>

      {/* Category Tabs Bar */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
        {CATEGORY_TABS.map((tab) => {
          const count = counts[tab.key] ?? 0;
          const isActive = category === tab.key;
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              onClick={() => {
                setCategory(tab.key);
                setPage(1);
              }}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium whitespace-nowrap border transition-all ${
                isActive
                  ? 'bg-indigo-600/20 border-indigo-500 text-indigo-300 shadow-sm'
                  : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  isActive
                    ? 'bg-indigo-500/30 text-indigo-200'
                    : count > 0 && ['NEEDS_REVIEW', 'WEBSITE_MISSING', 'ADDRESS_MISSING', 'SUSPICIOUS_WEBSITE', 'SUSPICIOUS_LOCATION'].includes(tab.key)
                    ? 'bg-amber-500/20 text-amber-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3 flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by name, website, domain, slug…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
          />
          {search && (
            <button onClick={() => setSearch('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Data Source Filter */}
        <select
          value={dataSource}
          onChange={(e) => {
            setDataSource(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 focus:outline-none focus:border-indigo-500"
        >
          <option value="">All Sources</option>
          <option value="manual">Manual</option>
          <option value="crawler">Crawler</option>
          <option value="discovery">Discovery</option>
          <option value="self_serve">Self-Serve</option>
          <option value="imported">Imported</option>
          <option value="ats">ATS</option>
        </select>

        {/* Verification Filter */}
        <select
          value={verifiedFilter}
          onChange={(e) => {
            setVerifiedFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 focus:outline-none focus:border-indigo-500"
        >
          <option value="">Verification (All)</option>
          <option value="true">Verified</option>
          <option value="false">Unverified</option>
        </select>

        {/* City Filter */}
        <select
          value={cityFilter}
          onChange={(e) => {
            setCityFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 focus:outline-none focus:border-indigo-500"
        >
          <option value="">All Regions</option>
          <option value="Delhi">Delhi</option>
          <option value="Gurugram">Gurugram</option>
          <option value="Noida">Noida</option>
          <option value="Faridabad">Faridabad</option>
          <option value="Ghaziabad">Ghaziabad</option>
        </select>

        {/* Refresh */}
        <button
          onClick={fetchStartups}
          disabled={loading}
          className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Main Table */}
      <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl overflow-hidden shadow-xl">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center text-zinc-400 gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-indigo-500" />
            <span className="text-xs font-medium">Loading startups…</span>
          </div>
        ) : error ? (
          <div className="py-16 px-4 text-center">
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto mb-2" />
            <p className="text-sm font-medium text-rose-300">{error}</p>
            <button
              onClick={fetchStartups}
              className="mt-3 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3 h-3" /> Try Again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center text-zinc-400">
            <Building2 className="w-8 h-8 mx-auto mb-2 opacity-40 text-zinc-500" />
            <p className="text-sm font-medium text-zinc-300">No startups found</p>
            <p className="text-xs text-zinc-500 mt-1">Try changing your search or category filter.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950/70 text-zinc-400 uppercase tracking-wider font-semibold">
                  <th className="py-3 px-4">Startup</th>
                  <th className="py-3 px-3">Official Website</th>
                  <th className="py-3 px-3">City / Area</th>
                  <th className="py-3 px-3">Location & Marker</th>
                  <th className="py-3 px-3">Data Quality / Flags</th>
                  <th className="py-3 px-3">Source</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {items.map((startup) => {
                  const hasRadarMarker = startup.locations?.some((loc) => loc.isRadarEligible);
                  const hasPhysicalAddress = (startup.locations?.length ?? 0) > 0;

                  return (
                    <tr
                      key={startup.id}
                      className={`hover:bg-zinc-800/40 transition-colors ${
                        startup.isDeleted ? 'opacity-60 bg-zinc-950/40' : ''
                      }`}
                    >
                      {/* Startup Identity */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {startup.logoUrl ? (
                            <img
                              src={startup.logoUrl}
                              alt=""
                              className="w-8 h-8 rounded-lg object-contain bg-zinc-950 border border-zinc-800 p-0.5 flex-shrink-0"
                              onError={(e) => {
                                (e.target as HTMLElement).style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center font-bold text-zinc-400 flex-shrink-0">
                              {startup.name.slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-white truncate max-w-[180px]">{startup.name}</span>
                              {startup.verified && (
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" title="Verified Startup" />
                              )}
                              {startup.isDeleted && (
                                <span className="px-1.5 py-0.2 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded text-[9px] font-mono">
                                  REMOVED
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-zinc-500 font-mono block truncate">
                              /{startup.slug}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Official Website */}
                      <td className="py-3 px-3">
                        {startup.website ? (
                          <div className="flex items-center gap-1.5">
                            <a
                              href={startup.website}
                              target="_blank"
                              rel="noreferrer"
                              className="text-indigo-400 hover:text-indigo-300 flex items-center gap-1 truncate max-w-[150px]"
                            >
                              <span className="truncate">{startup.domain || startup.website}</span>
                              <ExternalLink className="w-2.5 h-2.5 flex-shrink-0 opacity-70" />
                            </a>
                            {startup.isSuspiciousWebsite && (
                              <span className="px-1 py-0.2 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded text-[9px]">
                                Suspicious
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-500 italic text-[11px]">Missing</span>
                        )}
                      </td>

                      {/* City / Area */}
                      <td className="py-3 px-3 text-zinc-300">
                        <div>
                          <span>{startup.city || 'Delhi NCR'}</span>
                          {startup.area && <span className="text-[10px] text-zinc-500 block truncate">{startup.area}</span>}
                        </div>
                      </td>

                      {/* Location & Marker State */}
                      <td className="py-3 px-3">
                        {hasRadarMarker ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-[10px]">
                            <MapPin className="w-2.5 h-2.5" /> Marker Live
                          </span>
                        ) : hasPhysicalAddress ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-300 border border-amber-500/30 text-[10px]">
                            <MapPin className="w-2.5 h-2.5" /> Address Only
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-400 text-[10px]">
                            No Address
                          </span>
                        )}
                      </td>

                      {/* Data Quality / Review Flags */}
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {startup.needsReviewReason && (
                            <span className="px-1.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded text-[10px]" title={startup.needsReviewReason}>
                              Review Required
                            </span>
                          )}
                          {startup.isSuspiciousWebsite && (
                            <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded text-[10px]">
                              Suspicious Site
                            </span>
                          )}
                          {startup.isSuspiciousLocation && (
                            <span className="px-1.5 py-0.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded text-[10px]">
                              Suspicious Loc
                            </span>
                          )}
                          {!startup.needsReviewReason && !startup.isSuspiciousWebsite && !startup.isSuspiciousLocation && startup.verified && (
                            <span className="px-1.5 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded text-[10px]">
                              Clean
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Source */}
                      <td className="py-3 px-3">
                        <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700 text-[10px] font-mono">
                          {startup.dataSource}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => openDetail(startup)}
                            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition-colors"
                          >
                            Inspect
                          </button>

                          {startup.isDeleted ? (
                            <button
                              onClick={() => handleRestore(startup.id)}
                              disabled={actionLoading}
                              className="p-1 rounded bg-zinc-800 hover:bg-emerald-900/50 text-emerald-400 border border-emerald-500/30 transition-colors"
                              title="Restore Startup"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setStartupToDelete(startup);
                                setDeleteReason('');
                                setDeleteConfirmOpen(true);
                              }}
                              disabled={actionLoading}
                              className="p-1 rounded bg-zinc-800 hover:bg-rose-900/50 text-zinc-400 hover:text-rose-400 transition-colors"
                              title="Soft-Delete Startup"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

        {/* Pagination Bar */}
        {!loading && total > 0 && (
          <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950/70 flex items-center justify-between text-xs text-zinc-400">
            <div>
              Showing <span className="font-semibold text-zinc-200">{(page - 1) * pageSize + 1}</span> to{' '}
              <span className="font-semibold text-zinc-200">{Math.min(page * pageSize, total)}</span> of{' '}
              <span className="font-semibold text-zinc-200">{total}</span> startups
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:pointer-events-none text-zinc-300"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-mono">
                {page} / {totalPages}
              </span>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:pointer-events-none text-zinc-300"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Startup Detail & Edit Drawer */}
      <AnimatePresence>
        {drawerOpen && selectedStartup && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="relative w-full max-w-2xl bg-zinc-900 border-l border-zinc-800 h-full flex flex-col shadow-2xl z-10 overflow-hidden"
            >
              {/* Drawer Header */}
              <div className="p-4 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/80">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-zinc-800 border border-zinc-700 flex items-center justify-center font-bold text-zinc-300 flex-shrink-0">
                    {selectedStartup.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-white truncate">{selectedStartup.name}</h2>
                    <span className="text-xs text-zinc-400 font-mono truncate block">
                      ID: {selectedStartup.id}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Drawer Navigation Tabs */}
              <div className="flex border-b border-zinc-800 bg-zinc-950/40 px-4 text-xs font-medium">
                {[
                  { key: 'metadata', label: 'Overview & Metadata' },
                  { key: 'locations', label: `Locations (${selectedStartup.locations?.length || 0})` },
                  { key: 'review', label: 'Quality & Review' },
                  { key: 'lifecycle', label: 'Lifecycle' },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key as any)}
                    className={`py-2.5 px-3 border-b-2 transition-colors ${
                      activeTab === tab.key
                        ? 'border-indigo-500 text-indigo-300 font-semibold'
                        : 'border-transparent text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                {drawerLoading ? (
                  <div className="py-20 flex justify-center text-zinc-400">
                    <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
                  </div>
                ) : activeTab === 'metadata' ? (
                  /* Metadata Tab */
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          Startup Name
                        </label>
                        <input
                          type="text"
                          value={selectedStartup.name}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, name: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          Official Website
                        </label>
                        <input
                          type="text"
                          value={selectedStartup.website || ''}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, website: e.target.value })}
                          placeholder="https://example.com"
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          Sector / Industry
                        </label>
                        <input
                          type="text"
                          value={selectedStartup.sector || ''}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, sector: e.target.value })}
                          placeholder="Fintech, SaaS, AI…"
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          Funding Stage
                        </label>
                        <select
                          value={selectedStartup.fundingStage}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, fundingStage: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        >
                          <option value="unknown">Unknown</option>
                          <option value="bootstrapped">Bootstrapped</option>
                          <option value="pre_seed">Pre-Seed</option>
                          <option value="seed">Seed</option>
                          <option value="series_a">Series A</option>
                          <option value="series_b">Series B</option>
                          <option value="series_c">Series C</option>
                          <option value="series_d_plus">Series D+</option>
                          <option value="growth">Growth</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          City
                        </label>
                        <input
                          type="text"
                          value={selectedStartup.city || ''}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, city: e.target.value })}
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                          Area / Locality
                        </label>
                        <input
                          type="text"
                          value={selectedStartup.area || ''}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, area: e.target.value })}
                          placeholder="Cyber City, Sector 62…"
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold block mb-1">
                        Short Description
                      </label>
                      <textarea
                        rows={3}
                        value={selectedStartup.description || ''}
                        onChange={(e) => setSelectedStartup({ ...selectedStartup, description: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                      />
                    </div>

                    <div className="pt-3 flex justify-end">
                      <button
                        onClick={() =>
                          handleAction(selectedStartup.id, 'update_metadata', {
                            name: selectedStartup.name,
                            website: selectedStartup.website,
                            sector: selectedStartup.sector,
                            fundingStage: selectedStartup.fundingStage,
                            city: selectedStartup.city,
                            area: selectedStartup.area,
                            description: selectedStartup.description,
                          })
                        }
                        disabled={actionLoading}
                        className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow"
                      >
                        Save Metadata Changes
                      </button>
                    </div>
                  </div>
                ) : activeTab === 'locations' ? (
                  /* Locations Tab */
                  <div className="space-y-4">
                    <div className="bg-indigo-950/20 border border-indigo-500/20 rounded-xl p-3 text-xs text-indigo-300 flex items-start gap-2">
                      <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
                      <span>
                        <strong>Physical Location Source of Truth:</strong> Startup coordinates are managed exclusively via StartupLocation records. Radar markers require street-level precision and verification inside Delhi NCR.
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-white uppercase tracking-wider">
                        Registered Physical Offices
                      </h3>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={async () => {
                            setActionLoading(true);
                            try {
                              const res = await fetch('/api/admin/startup-locations/enrich', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ startupId: selectedStartup.id }),
                              });
                              const json = await res.json();
                              if (!res.ok || !json.success) {
                                throw new Error(json.error || 'Location auto-enrichment failed');
                              }
                              showToast('success', json.message || 'Location enriched successfully');
                              // Reload details
                              const detailRes = await fetch(`/api/admin/startups/${selectedStartup.id}`);
                              const detailJson = await detailRes.json();
                              if (detailRes.ok && detailJson.success) {
                                setSelectedStartup(detailJson.data);
                              }
                              fetchStartups();
                            } catch (err: any) {
                              showToast('error', err.message || 'Enrichment failed');
                            } finally {
                              setActionLoading(false);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium flex items-center gap-1 shadow transition-all disabled:opacity-50"
                        >
                          <MapPin className="w-3 h-3" />
                          Auto-Enrich Location
                        </button>
                        <Link
                          href={`/admin/startup-locations?q=${encodeURIComponent(selectedStartup.name)}`}
                          target="_blank"
                          className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center gap-1 font-medium"
                        >
                          Review Queue <ExternalLink className="w-3 h-3" />
                        </Link>
                      </div>
                    </div>

                    {/* Manual Location Management Form */}
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-white uppercase tracking-wider flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-indigo-400" />
                          Add or Update Physical Location
                        </h4>
                      </div>

                      <div className="space-y-2.5">
                        <div>
                          <label className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                            Physical Street Address
                          </label>
                          <input
                            type="text"
                            value={manualLocationAddress}
                            onChange={(e) => setManualLocationAddress(e.target.value)}
                            placeholder="e.g. 57, Charak Sadan, Vikas Puri, New Delhi, 110018"
                            className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <label className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                              Latitude (Optional Override)
                            </label>
                            <input
                              type="number"
                              step="any"
                              value={manualLocationLat}
                              onChange={(e) => setManualLocationLat(e.target.value)}
                              placeholder="e.g. 28.6301"
                              className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                              Longitude (Optional Override)
                            </label>
                            <input
                              type="number"
                              step="any"
                              value={manualLocationLng}
                              onChange={(e) => setManualLocationLng(e.target.value)}
                              placeholder="e.g. 77.0682"
                              className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                            />
                          </div>
                        </div>

                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            disabled={actionLoading || !manualLocationAddress.trim()}
                            onClick={async () => {
                              setActionLoading(true);
                              try {
                                const payload: Record<string, any> = {
                                  area: manualLocationAddress.trim(),
                                };
                                if (manualLocationLat.trim() && manualLocationLng.trim()) {
                                  payload.latitude = Number(manualLocationLat.trim());
                                  payload.longitude = Number(manualLocationLng.trim());
                                }
                                const res = await fetch(`/api/admin/startups/${selectedStartup.id}`, {
                                  method: 'PATCH',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify(payload),
                                });
                                const json = await res.json();
                                if (!res.ok || !json.success) {
                                  throw new Error(json.error || 'Failed to update location');
                                }
                                showToast('success', 'Physical location saved and processed successfully');
                                // Reload startup detail
                                const detailRes = await fetch(`/api/admin/startups/${selectedStartup.id}`);
                                const detailJson = await detailRes.json();
                                if (detailRes.ok && detailJson.success) {
                                  setSelectedStartup(detailJson.data);
                                }
                                fetchStartups();
                              } catch (err: any) {
                                showToast('error', err.message || 'Failed to save location');
                              } finally {
                                setActionLoading(false);
                              }
                            }}
                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow disabled:opacity-50 flex items-center gap-1.5"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Save & Geocode Location
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Stored Location Records List */}
                    {selectedStartup.locations && selectedStartup.locations.length > 0 ? (
                      <div className="space-y-2">
                        {selectedStartup.locations.map((loc) => (
                          <div
                            key={loc.id}
                            className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-medium text-white text-xs">{loc.address || 'Address on record'}</span>
                              {loc.isRadarEligible ? (
                                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded text-[10px] flex-shrink-0 font-medium">
                                  Radar Marker Active
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 bg-zinc-800 text-zinc-400 rounded text-[10px] flex-shrink-0">
                                  Not Radar Eligible
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-3 gap-2 text-[11px] text-zinc-400 pt-1 border-t border-zinc-900">
                              <div>
                                <span className="text-zinc-600 block">Precision:</span>
                                {loc.precision}
                              </div>
                              <div>
                                <span className="text-zinc-600 block">Source:</span>
                                {loc.source}
                              </div>
                              <div>
                                <span className="text-zinc-600 block">Verified:</span>
                                {loc.verified ? 'Yes' : 'No'}
                              </div>
                            </div>
                            {loc.latitude != null && loc.longitude != null && (
                              <div className="text-[10px] font-mono text-zinc-500 pt-0.5">
                                Coords: {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="py-8 text-center text-zinc-500 border border-dashed border-zinc-800 rounded-xl">
                        <MapPin className="w-6 h-6 mx-auto mb-1 opacity-40" />
                        <p className="text-xs">No physical locations currently stored for this startup.</p>
                      </div>
                    )}
                  </div>
                ) : activeTab === 'review' ? (
                  /* Data Quality & Review Tab */
                  <div className="space-y-4">
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-white uppercase tracking-wider">Verification Controls</h4>
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-xs font-medium text-zinc-200 block">Startup Verification</span>
                          <span className="text-[11px] text-zinc-500">Curated/Verified startup status</span>
                        </div>
                        {selectedStartup.verified ? (
                          <button
                            onClick={() => handleAction(selectedStartup.id, 'unverify')}
                            disabled={actionLoading}
                            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-medium"
                          >
                            Unverify
                          </button>
                        ) : (
                          <button
                            onClick={() => handleAction(selectedStartup.id, 'verify')}
                            disabled={actionLoading}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs text-white font-medium shadow"
                          >
                            Verify Startup
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-white uppercase tracking-wider">Suspicion Flags</h4>
                      <div className="flex items-center justify-between border-b border-zinc-900 pb-2">
                        <div>
                          <span className="text-xs font-medium text-zinc-200 block">Suspicious Website</span>
                          <span className="text-[11px] text-zinc-500">Flagged if domain is parked/mismatched</span>
                        </div>
                        <button
                          onClick={() =>
                            handleAction(
                              selectedStartup.id,
                              selectedStartup.isSuspiciousWebsite ? 'clear_suspicious_website' : 'mark_suspicious_website'
                            )
                          }
                          disabled={actionLoading}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                            selectedStartup.isSuspiciousWebsite
                              ? 'bg-rose-950/80 border border-rose-500/40 text-rose-300'
                              : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {selectedStartup.isSuspiciousWebsite ? 'Clear Flag' : 'Mark Suspicious'}
                        </button>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <div>
                          <span className="text-xs font-medium text-zinc-200 block">Suspicious Location</span>
                          <span className="text-[11px] text-zinc-500">Flagged if address/coordinates are doubtful</span>
                        </div>
                        <button
                          onClick={() =>
                            handleAction(
                              selectedStartup.id,
                              selectedStartup.isSuspiciousLocation ? 'clear_suspicious_location' : 'mark_suspicious_location'
                            )
                          }
                          disabled={actionLoading}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                            selectedStartup.isSuspiciousLocation
                              ? 'bg-rose-950/80 border border-rose-500/40 text-rose-300'
                              : 'bg-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {selectedStartup.isSuspiciousLocation ? 'Clear Flag' : 'Mark Suspicious'}
                        </button>
                      </div>
                    </div>

                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-white uppercase tracking-wider">Review Reason & Audit</h4>
                      <div>
                        <label className="text-[11px] text-zinc-500 block mb-1">Needs Review Reason</label>
                        <input
                          type="text"
                          value={selectedStartup.needsReviewReason || ''}
                          onChange={(e) => setSelectedStartup({ ...selectedStartup, needsReviewReason: e.target.value })}
                          placeholder="e.g. Website unreachable, location mismatch…"
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-2">
                        {selectedStartup.needsReviewReason && (
                          <button
                            onClick={() => handleAction(selectedStartup.id, 'resolve_review')}
                            disabled={actionLoading}
                            className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-emerald-400 font-medium"
                          >
                            Resolve Review
                          </button>
                        )}
                        <button
                          onClick={() =>
                            handleAction(selectedStartup.id, 'request_review', { reason: selectedStartup.needsReviewReason })
                          }
                          disabled={actionLoading}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium"
                        >
                          Save Review Note
                        </button>
                      </div>
                      {selectedStartup.reviewedByAdminEmail && (
                        <p className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-900">
                          Last reviewed by <strong>{selectedStartup.reviewedByAdminEmail}</strong> on{' '}
                          {selectedStartup.reviewedAt ? new Date(selectedStartup.reviewedAt).toLocaleString() : 'N/A'}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Lifecycle Tab */
                  <div className="space-y-4">
                    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                      <h4 className="text-xs font-semibold text-white uppercase tracking-wider">Status & Removal</h4>
                      <p className="text-xs text-zinc-400">
                        Soft-deleting a startup immediately drops it from public Startup Radar queries while retaining all historical location and review data.
                      </p>

                      {selectedStartup.isDeleted ? (
                        <div className="p-3 bg-rose-950/20 border border-rose-500/30 rounded-lg text-xs space-y-2">
                          <div className="text-rose-300 font-semibold flex items-center gap-1.5">
                            <Trash2 className="w-4 h-4" /> This startup is currently removed (soft-deleted).
                          </div>
                          {selectedStartup.deletedBy && (
                            <p className="text-zinc-400 text-[11px]">
                              Deleted by: {selectedStartup.deletedBy} on{' '}
                              {selectedStartup.deletedAt ? new Date(selectedStartup.deletedAt).toLocaleString() : 'N/A'}
                            </p>
                          )}
                          {selectedStartup.rejectionReason && (
                            <p className="text-zinc-300 text-[11px]">
                              <strong>Reason:</strong> {selectedStartup.rejectionReason}
                            </p>
                          )}
                          <div className="pt-2">
                            <button
                              onClick={() => handleRestore(selectedStartup.id)}
                              disabled={actionLoading}
                              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 shadow"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Restore to Active
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="pt-2">
                          <button
                            onClick={() => {
                              setStartupToDelete(selectedStartup);
                              setDeleteReason('');
                              setDeleteConfirmOpen(true);
                            }}
                            className="px-4 py-2 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-medium flex items-center gap-1.5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove Startup (Soft Delete)
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manual Add Startup Modal */}
      <AnimatePresence>
        {addModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Plus className="w-5 h-5 text-indigo-400" /> Add New Startup
                </h3>
                <button onClick={() => setAddModalOpen(false)} className="text-zinc-400 hover:text-white">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const formData = new FormData(form);
                  const payload: Record<string, any> = {
                    name: formData.get('name'),
                    website: formData.get('website'),
                    sector: formData.get('sector'),
                    fundingStage: formData.get('fundingStage'),
                    city: formData.get('city'),
                    area: formData.get('area'),
                    description: formData.get('description'),
                    verified: formData.get('verified') === 'on',
                  };
                  const latStr = formData.get('latitude') as string | null;
                  const lngStr = formData.get('longitude') as string | null;
                  if (latStr && latStr.trim() && lngStr && lngStr.trim()) {
                    payload.latitude = Number(latStr.trim());
                    payload.longitude = Number(lngStr.trim());
                  }

                  setActionLoading(true);
                  try {
                    const res = await fetch('/api/admin/startups', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify(payload),
                    });
                    const json = await res.json();
                    if (!res.ok || !json.success) {
                      throw new Error(json.error || 'Failed to create startup');
                    }
                    showToast('success', 'Startup created successfully');
                    setAddModalOpen(false);
                    fetchStartups();
                  } catch (err: any) {
                    showToast('error', err.message || 'Failed to create startup');
                  } finally {
                    setActionLoading(false);
                  }
                }}
                className="space-y-3"
              >
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                    Startup Name *
                  </label>
                  <input
                    name="name"
                    required
                    type="text"
                    placeholder="e.g. Zomato, Blinkit, InCred"
                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Official Website
                    </label>
                    <input
                      name="website"
                      type="text"
                      placeholder="https://example.com"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Sector
                    </label>
                    <input
                      name="sector"
                      type="text"
                      defaultValue="Technology"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      City
                    </label>
                    <input
                      name="city"
                      type="text"
                      defaultValue="Delhi NCR"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Funding Stage
                    </label>
                    <select
                      name="fundingStage"
                      defaultValue="seed"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="unknown">Unknown</option>
                      <option value="bootstrapped">Bootstrapped</option>
                      <option value="pre_seed">Pre-Seed</option>
                      <option value="seed">Seed</option>
                      <option value="series_a">Series A</option>
                      <option value="series_b">Series B</option>
                      <option value="series_c">Series C</option>
                      <option value="growth">Growth</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                    Area / Locality
                  </label>
                  <input
                    name="area"
                    type="text"
                    placeholder="e.g. DLF Cyber City, Sector 18 Noida"
                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Latitude (Optional)
                    </label>
                    <input
                      name="latitude"
                      type="number"
                      step="any"
                      placeholder="e.g. 28.4595"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Longitude (Optional)
                    </label>
                    <input
                      name="longitude"
                      type="number"
                      step="any"
                      placeholder="e.g. 77.0266"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white font-mono focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                    Description
                  </label>
                  <textarea
                    name="description"
                    rows={2}
                    placeholder="Brief summary of what the startup does…"
                    className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input type="checkbox" name="verified" id="add-verified" className="rounded bg-zinc-950 border-zinc-800 text-indigo-600" />
                  <label htmlFor="add-verified" className="text-xs text-zinc-300 font-medium">
                    Mark verified immediately
                  </label>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setAddModalOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionLoading}
                    className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-semibold flex items-center gap-1.5 shadow"
                  >
                    {actionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Create Startup'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Soft Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteConfirmOpen && startupToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center gap-3 text-rose-400">
                <AlertTriangle className="w-6 h-6 flex-shrink-0" />
                <h3 className="text-base font-bold text-white">Soft-Delete Startup</h3>
              </div>

              <p className="text-xs text-zinc-300">
                Are you sure you want to remove <strong>{startupToDelete.name}</strong>? This will hide the company from Startup Radar while preserving all location and historical records for future restoration.
              </p>

              <div>
                <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                  Reason for removal (optional)
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="e.g. Ceased operations, duplicate entry, non-NCR…"
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-800">
                <button
                  onClick={() => setDeleteConfirmOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSoftDelete}
                  disabled={actionLoading}
                  className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs text-white font-semibold flex items-center gap-1.5 shadow"
                >
                  {actionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Confirm Removal'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Independent Discovery Modal */}
      <AnimatePresence>
        {discoveryModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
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
                Execute bounded external startup discovery. Discovered candidates are normalized, deduplicated in-memory, matched against existing records in ONE indexed database lookup, and promoted with zero-coordinate provenance.
              </p>

              <div className="space-y-4">
                {/* Source Selection */}
                <div>
                  <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                    Discovery Source
                  </label>
                  <select
                    value={discoverySource}
                    onChange={(e) => setDiscoverySource(e.target.value)}
                    disabled={discoveryRunning}
                    className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  >
                    <option value="echai_delhi_grid">eChai Delhi-NCR Startup Grid (Live Source)</option>
                    <option value="delhi_ncr_ecosystem_seed">Delhi NCR Tech Ecosystem Registry (Curated Seed)</option>
                  </select>
                </div>

                {/* Candidate Ingestion Limit */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Max Batch Ingestion Limit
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

                  {/* Dry Run Toggle */}
                  <div>
                    <label className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold block mb-1">
                      Execution Mode
                    </label>
                    <div className="flex items-center gap-2 h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800">
                      <input
                        type="checkbox"
                        id="dry-run-check"
                        checked={discoveryDryRun}
                        onChange={(e) => setDiscoveryDryRun(e.target.checked)}
                        disabled={discoveryRunning}
                        className="rounded bg-zinc-900 border-zinc-700 text-indigo-600 focus:ring-0"
                      />
                      <label htmlFor="dry-run-check" className="text-xs text-zinc-300 font-medium cursor-pointer">
                        Dry Run (Simulation)
                      </label>
                    </div>
                  </div>
                </div>

                {discoveryDryRun && (
                  <p className="text-[11px] text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded-lg p-2.5">
                    <strong>Dry Run Enabled:</strong> Candidates will be fetched, normalized, and tested against the database for duplicates/matches, but NO new Startups or Candidates will be persisted.
                  </p>
                )}

                {/* Discovery Execution Results Table */}
                {discoveryResult && (
                  <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-3">
                    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-2">
                      <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        Batch Results ({discoveryResult.dryRun ? 'Dry Run' : 'Live Execution'})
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
                          {discoveryResult.dryRun ? 'Potential Promotions' : 'New Startups'}
                        </span>
                        <span className="text-sm font-bold text-emerald-400 font-mono">{discoveryResult.totalPromoted}</span>
                      </div>
                      <div className="bg-zinc-900/80 rounded-lg p-2.5 border border-zinc-800">
                        <span className="text-[10px] text-zinc-400 block uppercase font-medium">Needs Review</span>
                        <span className="text-sm font-bold text-amber-400 font-mono">{discoveryResult.totalNeedsReview}</span>
                      </div>
                    </div>

                    {/* Data Quality Breakdown */}
                    {discoveryResult.dataQuality && (
                      <div className="bg-zinc-900/90 rounded-xl p-3 border border-zinc-800 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-indigo-400" />
                            Data Quality Breakdown
                          </span>
                          <span className="text-[10px] text-zinc-400 font-mono">
                            Denominator: {discoveryResult.totalDiscovered} candidates
                          </span>
                        </div>

                        {/* Mutually Exclusive Breakdown Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div className="bg-zinc-950/80 rounded-lg p-2 border border-emerald-500/20">
                            <span className="text-[10px] text-emerald-400 block font-medium">Website + Address</span>
                            <div className="flex items-baseline justify-between mt-0.5">
                              <span className="text-sm font-bold text-white font-mono">
                                {discoveryResult.dataQuality.websiteAndAddress ?? discoveryResult.dataQuality.both}
                              </span>
                              <span className="text-[10px] text-emerald-400 font-mono font-semibold">
                                {discoveryResult.dataQuality.bothPct ?? 0}%
                              </span>
                            </div>
                          </div>

                          <div className="bg-zinc-950/80 rounded-lg p-2 border border-sky-500/20">
                            <span className="text-[10px] text-sky-400 block font-medium">Website only</span>
                            <div className="flex items-baseline justify-between mt-0.5">
                              <span className="text-sm font-bold text-white font-mono">
                                {discoveryResult.dataQuality.websiteOnly}
                              </span>
                              <span className="text-[10px] text-sky-400 font-mono font-semibold">
                                {discoveryResult.totalDiscovered > 0
                                  ? Number(((discoveryResult.dataQuality.websiteOnly / discoveryResult.totalDiscovered) * 100).toFixed(1))
                                  : 0}%
                              </span>
                            </div>
                          </div>

                          <div className="bg-zinc-950/80 rounded-lg p-2 border border-amber-500/20">
                            <span className="text-[10px] text-amber-400 block font-medium">Address only</span>
                            <div className="flex items-baseline justify-between mt-0.5">
                              <span className="text-sm font-bold text-white font-mono">
                                {discoveryResult.dataQuality.addressOnly}
                              </span>
                              <span className="text-[10px] text-amber-400 font-mono font-semibold">
                                {discoveryResult.totalDiscovered > 0
                                  ? Number(((discoveryResult.dataQuality.addressOnly / discoveryResult.totalDiscovered) * 100).toFixed(1))
                                  : 0}%
                              </span>
                            </div>
                          </div>

                          <div className="bg-zinc-950/80 rounded-lg p-2 border border-zinc-700/40">
                            <span className="text-[10px] text-zinc-400 block font-medium">Neither</span>
                            <div className="flex items-baseline justify-between mt-0.5">
                              <span className="text-sm font-bold text-zinc-300 font-mono">
                                {discoveryResult.dataQuality.neitherWebsiteNorAddress ?? discoveryResult.dataQuality.neither}
                              </span>
                              <span className="text-[10px] text-zinc-400 font-mono font-semibold">
                                {discoveryResult.dataQuality.neitherPct ?? 0}%
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Aggregate Presence Bars */}
                        <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] border-t border-zinc-800/80">
                          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-zinc-950/60 border border-zinc-800/60">
                            <span className="text-zinc-400">Website Present:</span>
                            <span className="font-mono font-bold text-indigo-300">
                              {discoveryResult.dataQuality.websitePresent} / {discoveryResult.totalDiscovered} ({discoveryResult.dataQuality.websitePresentPct ?? 0}%)
                            </span>
                          </div>
                          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-zinc-950/60 border border-zinc-800/60">
                            <span className="text-zinc-400">Address Present:</span>
                            <span className="font-mono font-bold text-emerald-300">
                              {discoveryResult.dataQuality.addressPresent} / {discoveryResult.totalDiscovered} ({discoveryResult.dataQuality.addressPresentPct ?? 0}%)
                            </span>
                          </div>
                        </div>
                      </div>
                    )}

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

