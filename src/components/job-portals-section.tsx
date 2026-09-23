'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RefreshCw, AlertTriangle,
  SlidersHorizontal, X, Upload,
  Activity, Clock, ChevronRight
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { trackGAEvent } from '@/lib/analytics';
import PortalJobCard from '@/components/portal-job-card';
import { SourceLogo } from '@/components/source-logo';
import { PortalUnifiedJob as PortalJobDTOV1 } from '@/lib/portal-fetcher/adapters/base-adapter';
import { parsePostedDate } from '@/lib/parse-posted-date';
import Link from 'next/link';
import { JobsErrorBoundary } from '@/components/error-boundary';
import NumberedPagination from '@/components/jobs/numbered-pagination';
import JobsResultsColumn from '@/components/jobs/jobs-results-column';
import FindJobsPromotionCard, { FindJobsPromotion } from '@/components/advertising/find-jobs-promotion-card';
import FindJobsPromotionPlaceholder from '@/components/advertising/find-jobs-promotion-placeholder';
import { UpgradeModal } from '@/components/pricing/UpgradeModal';
import { AuthRequiredModal } from '@/components/auth-required-modal';
import { fetchCurrentUser, fetchSavedJobs, fetchUserPlanStatus } from '@/lib/api-helper';

// ─── Types & Config ───────────────────────────────────────────────────────────

function matchesSidebarFilters(
  job: any,
  selectedJobTypes: string[],
  selectedExpLevels: string[],
  remoteOnly: boolean,
  datePosted: string,
  selectedSkills: string[]
): boolean {
  if (!job) return false;

  if (selectedJobTypes.length > 0) {
    const jobType = (job.jobType || job.type || '').toLowerCase();
    const matchesType = selectedJobTypes.some(t => {
      const target = t.toLowerCase();
      if (target === 'full-time') return jobType.includes('full');
      if (target === 'part-time') return jobType.includes('part');
      return jobType.includes(target);
    });
    if (!matchesType) return false;
  }

  if (selectedExpLevels.length > 0) {
    const exp = (job.experienceLevel || job.experience || '').toLowerCase();
    const matchesExp = selectedExpLevels.some(l => exp.includes(l.toLowerCase()));
    if (!matchesExp) return false;
  }

  if (remoteOnly) {
    const loc = (job.location || '').toLowerCase();
    const workMode = (job.workMode || '').toLowerCase();
    const isRemote = job.isRemote === true || workMode === 'remote' || loc.includes('remote') || loc.includes('anywhere') || loc.includes('wfh');
    if (!isRemote) return false;
  }

  if (datePosted) {
    const rawDate = job.postedAtISO || job.postedAt || job.createdAt;
    if (rawDate) {
      const jobTime = new Date(rawDate).getTime();
      if (!isNaN(jobTime)) {
        const now = Date.now();
        const diffHours = (now - jobTime) / (1000 * 60 * 60);
        if (datePosted === '24h' && diffHours > 24) return false;
        if (datePosted === '3d' && diffHours > 72) return false;
        if (datePosted === '7d' && diffHours > 168) return false;
      }
    }
  }

  if (selectedSkills.length > 0) {
    const jobSkills = Array.isArray(job.skills)
      ? job.skills.map((s: any) => (typeof s === 'string' ? s : s?.name || '').toLowerCase())
      : [];
    const jobText = `${job.title || ''} ${job.description || ''} ${job.company || ''}`.toLowerCase();
    const matchesSkills = selectedSkills.every(skill => {
      const target = skill.toLowerCase();
      return jobSkills.some((s: string) => s.includes(target)) || jobText.includes(target);
    });
    if (!matchesSkills) return false;
  }

  return true;
}

interface PortalTab {
  id: string;
  label: string;
  activeBg: string;
  activeBorder: string;
  activeText: string;
}

const PORTAL_TABS: PortalTab[] = [
  {
    id: 'all',
    label: 'All Portals',
    activeBg: 'bg-indigo-500/10',
    activeBorder: 'border-indigo-500/40',
    activeText: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    activeBg: 'bg-blue-500/10',
    activeBorder: 'border-blue-500/40',
    activeText: 'text-blue-600 dark:text-blue-400',
  },
  {
    id: 'indeed',
    label: 'Indeed',
    activeBg: 'bg-violet-500/10',
    activeBorder: 'border-violet-500/40',
    activeText: 'text-violet-600 dark:text-violet-400',
  },
  {
    id: 'internshala',
    label: 'Internshala',
    activeBg: 'bg-orange-500/10',
    activeBorder: 'border-orange-500/40',
    activeText: 'text-orange-600 dark:text-orange-400',
  },
  {
    id: 'wellfound',
    label: 'Wellfound',
    activeBg: 'bg-teal-500/10',
    activeBorder: 'border-teal-500/40',
    activeText: 'text-teal-600 dark:text-teal-400',
  },
  {
    id: 'naukri',
    label: 'Naukri',
    activeBg: 'bg-emerald-500/10',
    activeBorder: 'border-emerald-500/40',
    activeText: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    id: 'foundit',
    label: 'Foundit',
    activeBg: 'bg-rose-500/10',
    activeBorder: 'border-rose-500/40',
    activeText: 'text-rose-600 dark:text-rose-400',
  },
  {
    id: 'glassdoor',
    label: 'Glassdoor',
    activeBg: 'bg-green-600/10',
    activeBorder: 'border-green-600/40',
    activeText: 'text-green-600 dark:text-green-400',
  },
  {
    id: 'other',
    label: 'Other',
    activeBg: 'bg-slate-500/10',
    activeBorder: 'border-slate-500/40',
    activeText: 'text-slate-600 dark:text-slate-400',
  },
];

const JOB_TYPES = [
  { label: 'Full-time', value: 'full-time' },
  { label: 'Part-time', value: 'part-time' },
  { label: 'Contract', value: 'contract' },
  { label: 'Internship', value: 'internship' },
  { label: 'Freelance', value: 'freelance' }
];

const EXP_LEVELS = [
  { label: 'Entry Level', value: 'entry' },
  { label: 'Mid Level', value: 'mid' },
  { label: 'Senior Level', value: 'senior' },
  { label: 'Lead / Principal', value: 'lead' }
];

const DATE_POSTED = [
  { label: 'Last 24 Hours', value: '24h' },
  { label: 'Last 3 Days', value: '3d' },
  { label: 'Last 7 Days', value: '7d' },
];

function PortalJobSkeleton() {
  return (
    <div className="rounded-xl border border-border/60 bg-card/50 p-4 animate-pulse">
      <div className="flex items-center gap-3">
        <Skeleton className="w-10 h-10 rounded-lg flex-shrink-0" />
        <div className="flex-1 space-y-1.5 min-w-0">
          <Skeleton className="h-3.5 w-3/5 rounded" />
          <Skeleton className="h-3 w-2/5 rounded" />
        </div>
        <Skeleton className="h-7 w-16 rounded-lg flex-shrink-0" />
      </div>
      <div className="flex gap-1.5 mt-3">
        <Skeleton className="h-5 w-14 rounded-md" />
        <Skeleton className="h-5 w-16 rounded-md" />
      </div>
    </div>
  );
}

interface JobPortalsSectionProps {
  keyword?: string;
  locationInput?: string;
  profileSkills?: string[];
  hasResume?: boolean;
  isLoggedOut?: boolean;
  mobileFilters: boolean;
  setMobileFilters: React.Dispatch<React.SetStateAction<boolean>>;
  filtersCollapsed: boolean;
  setFiltersCollapsed: React.Dispatch<React.SetStateAction<boolean>>;
  /** Pre-fetched user data from parent to avoid duplicate API calls. */
  initialUser?: any;
  initialSavedJobIds?: Set<string>;
  /** Client-side skill match mode — filter portal jobs by user skills. */
  skillMatchActive?: boolean;
  userSkills?: string[];
  /** Pre-scored matched portal jobs from server-side /api/jobs/match. */
  matchedPortalJobs?: any[];
  onClearSkillMatch?: () => void;
  /** Plan-aware limit handler (FREE → upgrade, PRO → reset card). */
  onLimitReached?: (code?: string, message?: string) => void;
  /** Already-fetched Find Jobs ads from the Jobs page parent — REUSED, never
   *  refetched here (same request powers both tabs). */
  findJobsAds?: (FindJobsPromotion | null)[];
  onOpenAdRequestForm?: () => void;
}

// ─── Server dataset-version probe (freshness guard) ──────────────────────────
// The portal session-storage snapshot is a 5-minute paint optimization. After a
// crawler mutation the server bumps its dataset version and invalidates the
// server cache, so an unchanged-but-fresh snapshot would otherwise mask the
// newly-created jobs until it expires. Mirrors the Careers page mechanism: a
// short-lived probe promise keeps this to at most ONE cheap version check per
// restore burst, and snapshots that predate the bump are discarded + refetched.
let portalVersionProbe: Promise<{ serverVersion: string | null; sourceVersion: string | null }> | null = null;
let portalVersionProbeAt = 0;
const PORTAL_VERSION_PROBE_TTL_MS = 10 * 1000;

function probePortalDatasetVersion() {
  const now = Date.now();
  if (portalVersionProbe && now - portalVersionProbeAt < PORTAL_VERSION_PROBE_TTL_MS) {
    return portalVersionProbe;
  }
  portalVersionProbeAt = now;
  portalVersionProbe = (async () => {
    try {
      const res = await fetch('/api/portal-jobs?portal=all&location=India&page=1&limit=1', {
        signal: AbortSignal.timeout(5000),
      });
      return {
        serverVersion: res.headers.get('X-Jobs-Version'),
        sourceVersion: res.headers.get('X-Jobs-Source-Version'),
      };
    } catch {
      return { serverVersion: null, sourceVersion: null };
    }
  })();
  return portalVersionProbe;
}

async function isPortalSnapshotStale(
  snapshotServerVersion?: string,
  snapshotSourceVersion?: string
): Promise<boolean> {
  if (!snapshotServerVersion && !snapshotSourceVersion) return false;
  const probe = await probePortalDatasetVersion();
  // The portals source version is the precise signal (bumped only when a portal
  // dataset mutates); fall back to the global version when it is absent.
  if (snapshotSourceVersion && probe.sourceVersion) {
    return snapshotSourceVersion !== probe.sourceVersion;
  }
  if (snapshotServerVersion && probe.serverVersion) {
    return snapshotServerVersion !== probe.serverVersion;
  }
  return false;
}

export default function JobPortalsSection({
  keyword = '',
  locationInput = '',
  profileSkills = [],
  hasResume = false,
  isLoggedOut = false,
  mobileFilters,
  setMobileFilters,
  filtersCollapsed,
  setFiltersCollapsed,
  initialUser,
  initialSavedJobIds,
  skillMatchActive = false,
  userSkills = [],
  matchedPortalJobs,
  onClearSkillMatch,
  onLimitReached,
  findJobsAds = [null, null],
  onOpenAdRequestForm,
}: JobPortalsSectionProps) {
  const [activePortal, setActivePortal] = useState('all');
  const [showAuthModal, setShowAuthModal] = useState(false);

  // Mobile chip-row scroll affordance: tracks whether more portal chips
  // exist beyond the right edge of the horizontal scroller (presentation
  // only — no data/fetch implications).
  const chipScrollerRef = useRef<HTMLDivElement | null>(null);
  const [chipCanScrollRight, setChipCanScrollRight] = useState(false);
  const updateChipScrollState = useCallback(() => {
    const el = chipScrollerRef.current;
    if (!el) return;
    setChipCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);
  const handleChipScrollRight = useCallback(() => {
    const el = chipScrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: 160, behavior: 'smooth' });
  }, []);
  useEffect(() => {
    updateChipScrollState();
    window.addEventListener('resize', updateChipScrollState);
    return () => window.removeEventListener('resize', updateChipScrollState);
  }, [updateChipScrollState]);

  // Per-portal state. When the "All Portals" tab is active the API is queried
  // ONCE with portal=all (server-side global dedup + accurate totals) and the
  // result is stored under the 'all' key, so the same job from LinkedIn and
  // company ATS can never render twice.
  const [portalJobs, setPortalJobs] = useState<Record<string, PortalJobDTOV1[]>>({
    all: [],
    linkedin: [],
    indeed: [],
    internshala: [],
    wellfound: [],
    naukri: [],
    foundit: [],
    glassdoor: [],
    other: [],
  });
  const [portalLoading, setPortalLoading] = useState<Record<string, boolean>>({
    all: false,
    linkedin: false,
    indeed: false,
    internshala: false,
    wellfound: false,
    naukri: false,
    foundit: false,
    glassdoor: false,
    other: false,
  });
  const [portalErrors, setPortalErrors] = useState<Record<string, string | null>>({
    all: null,
    linkedin: null,
    indeed: null,
    internshala: null,
    wellfound: null,
    naukri: null,
    foundit: null,
    glassdoor: null,
    other: null,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  // NOTE: per-portal result counts were removed from the tab UI. The API is
  // keyset-based (no exact totals — a COUNT per tab would be pure egress for
  // decoration), so the only number the tabs ever had was the page size (20)
  // mispresented as a count. Tabs are now label-only; pagination is driven
  // purely by hasNext/nextCursor.

  useEffect(() => {
    fetchUserPlanStatus().catch(() => {});
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    document.body.scrollTo({ top: 0, behavior: 'smooth' });
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [currentPage]);

  const [selectedJobType, setSelectedJobType] = useState<string>('');
  const [selectedExpLevel, setSelectedExpLevel] = useState<string>('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [datePosted, setDatePosted] = useState<string>('');
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState<string>('');
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const portalActiveFilterCount = useMemo(() => {
    let count = 0;
    if (selectedJobType) count++;
    if (selectedExpLevel) count++;
    if (datePosted) count++;
    if (remoteOnly) count++;
    if (selectedSkills.length > 0) count += selectedSkills.length;
    return count;
  }, [selectedJobType, selectedExpLevel, datePosted, remoteOnly, selectedSkills]);

  useEffect(() => {
    if (mobileFilters) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      const mainEls = document.querySelectorAll('main');
      mainEls.forEach(el => (el.style.overflow = 'hidden'));
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      const mainEls = document.querySelectorAll('main');
      mainEls.forEach(el => (el.style.overflow = ''));
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && mobileFilters) {
        setMobileFilters(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      const mainEls = document.querySelectorAll('main');
      mainEls.forEach(el => (el.style.overflow = ''));
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileFilters, setMobileFilters]);

  const lastFetchedKeys = useRef<Record<string, string>>({});
  const abortControllersRef = useRef<Record<string, AbortController | null>>({});
  // No per-portal total counts/pages state: the keyset API returns no exact
  // totals (by design — no COUNT queries), and the only value the old state
  // ever held was the page size misread as a count.

  // Keyset continuation cursors per portal (audit rule 6/13): cursors[fromPage]
  // = cursor to send when fetching page fromPage+1. The API has no OFFSET
  // support, so page 2+ MUST carry the cursor captured from the previous page.
  const portalCursorStackRef = useRef<Record<string, (string | null)[]>>({});
  // Last fetched filter signature per portal (without page) — a filter change
  // invalidates the cursor walk and forces a fresh page-1 fetch.
  const lastPortalFilterKeyRef = useRef<Record<string, string>>({});
  // Per-portal hasNext from the keyset API (replaces total-driven pagination).
  const [portalHasNext, setPortalHasNext] = useState<Record<string, boolean>>({});
  const [currentUser, setCurrentUser] = useState<any>(initialUser ?? null);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(initialSavedJobIds ?? new Set());

  useEffect(() => {
    // Use parent-provided data when available, otherwise fetch independently
    if (initialUser) {
      setCurrentUser(initialUser);
      if (initialSavedJobIds) setSavedJobIds(initialSavedJobIds);
      return;
    }
    const loadUserData = async () => {
      const user = await fetchCurrentUser();
      if (user) {
        setCurrentUser(user);
        const savedJobs = await fetchSavedJobs(user._id);
        const savedIds = new Set(savedJobs.map((sj: any) => sj.jobId._id));
        setSavedJobIds(savedIds);
      }
    };
    loadUserData();
  }, [initialUser, initialSavedJobIds]);

  const hasExplicitInput = useMemo(() => Boolean(
    (keyword && keyword.trim()) ||
    (locationInput && locationInput.trim()) ||
    selectedSkills.length > 0 ||
    skillInput.trim() ||
    selectedJobType ||
    selectedExpLevel ||
    remoteOnly ||
    datePosted
  ), [keyword, locationInput, selectedSkills, skillInput, selectedJobType, selectedExpLevel, remoteOnly, datePosted]);

  const canShowPortalJobs = true;
  const isRestricted = isLoggedOut;

  const resolveTs = (job: PortalJobDTOV1): number => {
    if (!job.postedAtISO) return 0;
    const parsed = parsePostedDate(String(job.postedAtISO));
    if (parsed) return parsed.timestamp.getTime();
    const d = new Date(job.postedAtISO);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  };

  const rawJobs = useMemo(() => {
    // Portal results keep the API's recency ordering; the sort control was
    // removed from the toolbar together with the view toggles.
    const jobs = portalJobs[activePortal] || [];
    return [...jobs].sort((a, b) => resolveTs(b) - resolveTs(a));
  }, [portalJobs, activePortal]);

  const pagedJobs = rawJobs;

  // Client-side skill filtering: when skillMatchActive is true, filter portal
  // jobs to only those matching the user's resume skills. Uses canonical
  // normalization so ReactJS = React, Node.js = Node, etc.
  // Also scans title + description when skills array is empty.
  const displayJobs = useMemo(() => {
    if (!canShowPortalJobs) return [];
    if (isLoggedOut) {
      const base = (portalJobs['all'] || []).slice(0, 40);
      return base.filter((job) =>
        matchesSidebarFilters(
          job,
          selectedJobType ? [selectedJobType] : [],
          selectedExpLevel ? [selectedExpLevel] : [],
          remoteOnly,
          datePosted,
          selectedSkills
        )
      );
    }
    if (skillMatchActive && matchedPortalJobs && matchedPortalJobs.length > 0) {
      return matchedPortalJobs;
    }
    if (skillMatchActive && matchedPortalJobs && matchedPortalJobs.length === 0) {
      return [];
    }
    return pagedJobs;
  }, [canShowPortalJobs, isLoggedOut, portalJobs, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillMatchActive, matchedPortalJobs, pagedJobs]);

  // Keyset mode (audit): the server reports no totals — "Page N" + a
  // hasNext-driven Next button replace "Page N of M". No synthetic page cap:
  // the Next button must stay enabled whenever the portal's hasNext flag is
  // true, no matter how many pages exist.
  const activePortalHasNext = portalHasNext[activePortal] === true;

  const renderableJobs = useMemo(() => {
    if (isLoggedOut) {
      return displayJobs.slice((currentPage - 1) * 10, currentPage * 10);
    }
    return displayJobs;
  }, [isLoggedOut, displayJobs, currentPage]);

  // NOTE (audit rule 12/13): the old effectiveTotalCount (live per-portal
  // total) was removed — pagination is hasNext-driven, so no exact total is
  // displayed anymore.

  const clearAllFilters = () => {
    trackGAEvent('job_filter', { filter_type: 'clear_all_portals', filter_value: 'true' });
    setSelectedJobType('');
    setSelectedExpLevel('');
    setRemoteOnly(false);
    setDatePosted('');
    setSelectedSkills([]);
    setSkillInput('');
  };

  const fetchSinglePortal = useCallback(async (
    portal: string,
    kw: string,
    loc: string,
    optSkills: boolean,
    pageNum = 1,
    forceRefresh = false
  ) => {
    if (isRestricted && pageNum > 2) return;
    const skillsQuery = selectedSkills.length > 0
      ? selectedSkills.join(",")
      : skillInput.trim();
    const jobTypeStr = selectedJobType;
    const expStr = selectedExpLevel;
    const datePostedStr = datePosted;
    const queryKey = `${kw}::${loc}::${skillsQuery}::${pageNum}::${jobTypeStr}::${expStr}::${remoteOnly}::${datePostedStr}`;
    const PORTAL_CACHE_PREFIX = 'gohyred_portal_cache_';
    const cacheKey = `${PORTAL_CACHE_PREFIX}${portal}_${kw}_${loc}_${skillsQuery}_p${pageNum}_${jobTypeStr}_${expStr}_${remoteOnly}_${datePostedStr}`;

    // Keyset continuation: a changed filter signature invalidates the cursor
    // walk; page 1 always starts fresh.
    const filterKey = `${kw}::${loc}::${skillsQuery}::${jobTypeStr}::${expStr}::${remoteOnly}::${datePostedStr}`;
    if (lastPortalFilterKeyRef.current[portal] !== undefined && lastPortalFilterKeyRef.current[portal] !== filterKey) {
      portalCursorStackRef.current[portal] = [null];
    }
    lastPortalFilterKeyRef.current[portal] = filterKey;

    const portalStack = portalCursorStackRef.current[portal] ?? [null];
    const continuationCursor = pageNum > 1 ? (portalStack[pageNum - 1] ?? null) : null;
    if (pageNum === 1) portalCursorStackRef.current[portal] = [null];

    if (!forceRefresh) {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          const { jobs, timestamp, hasNext, nextCursor } = parsed;
          const isFresh = (Date.now() - timestamp) < 5 * 60 * 1000;

          if (isFresh && Array.isArray(jobs) && jobs.length > 0) {
            setPortalJobs(prev => ({ ...prev, [portal]: jobs }));
            setPortalHasNext(prev => ({ ...prev, [portal]: Boolean(hasNext) }));
            // Keep the cursor walk consistent with the restored page.
            const stack = [...(portalCursorStackRef.current[portal] ?? [null])];
            stack[pageNum - 1] = pageNum > 1 ? (stack[pageNum - 1] ?? null) : null;
            stack[pageNum] = nextCursor ?? null;
            portalCursorStackRef.current[portal] = stack;
            setPortalLoading(prev => ({ ...prev, [portal]: false }));
            setPortalErrors(prev => ({ ...prev, [portal]: null }));
            lastFetchedKeys.current[portal] = queryKey;

            // Freshness guard: if the crawler mutated portal data and bumped
            // the server version, this snapshot is stale — drop it and fall
            // through to a network fetch instead of masking the new jobs.
            const staleSnapshot = await isPortalSnapshotStale(parsed.serverVersion, parsed.sourceVersion);
            if (!staleSnapshot) return;
            sessionStorage.removeItem(cacheKey);
          }
        } catch {
          // ignore parsing errors
        }
      }

      if (lastFetchedKeys.current[portal] === queryKey) {
        // Only return early if we are currently loading this exact query, 
        // or we already have data for this exact query.
        // If it was aborted, portalLoading is false and we should retry.
        const isLoading = portalLoading[portal];
        if (isLoading) {
          return;
        }
      }
    } else {
      sessionStorage.removeItem(cacheKey);
      delete lastFetchedKeys.current[portal];
    }

    lastFetchedKeys.current[portal] = queryKey;

    if (abortControllersRef.current[portal]) {
      abortControllersRef.current[portal]?.abort();
    }
    if (typeof AbortController !== 'undefined') {
      abortControllersRef.current[portal] = new AbortController();
    }

    setPortalLoading(prev => ({ ...prev, [portal]: true }));
    setPortalErrors(prev => ({ ...prev, [portal]: null }));

    const params = new URLSearchParams({
      portal,
      location: loc.trim() || 'India',
      page: pageNum.toString(),
      limit: isLoggedOut ? '40' : '10',
    });

    // Page 2+ continues after the previous page's last row via the keyset
    // cursor (the API no longer supports OFFSET).
    if (continuationCursor) params.append('cursor', continuationCursor);

    if (kw.trim()) params.append('keyword', kw.trim());
    if (skillsQuery) params.append('skills', skillsQuery);
    if (selectedJobType) params.append('jobType', selectedJobType);
    if (selectedExpLevel) params.append('experienceLevel', selectedExpLevel);
    if (remoteOnly) params.append('remote', 'true');
    if (datePosted) params.append('datePosted', datePosted);

    try {
      const res = await fetch(`/api/portal-jobs?${params}`, {
        signal: abortControllersRef.current[portal]?.signal
      });
      const data = await res.json();
      const respServerVersion = res.headers.get('X-Jobs-Version') || undefined;
      const respSourceVersion = res.headers.get('X-Jobs-Source-Version') || undefined;

      if (data.success) {
        const jobsList: PortalJobDTOV1[] = data.jobs || data.data || [];
        setPortalJobs(prev => ({ ...prev, [portal]: jobsList }));
        // hasNext is THE pagination signal: derive it once here — reading
        // data.hasNext inline elsewhere re-tests the whole Record object
        // (always truthy), which dead-locked Next at page 2.
        const hasNext = Boolean(data.hasNext);
        setPortalHasNext(prev => ({ ...prev, [portal]: hasNext }));
        portalCursorStackRef.current[portal] = [...(portalCursorStackRef.current[portal] ?? [null])];
        portalCursorStackRef.current[portal][pageNum - 1] = continuationCursor;
        portalCursorStackRef.current[portal][pageNum] = data.nextCursor ?? null;

        if (jobsList.length > 0) {
          sessionStorage.setItem(cacheKey, JSON.stringify({
            jobs: jobsList,
            hasNext,
            nextCursor: data.nextCursor ?? null,
            timestamp: Date.now(),
            serverVersion: respServerVersion,
            sourceVersion: respSourceVersion,
          }));
        }

        if (data.errors?.length) {
          setPortalErrors(prev => ({ ...prev, [portal]: data.errors.join(", ") }));
        }
      } else {
        setPortalErrors(prev => ({ ...prev, [portal]: data.error || 'Failed to fetch jobs' }));
      }
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      setPortalErrors(prev => ({ ...prev, [portal]: 'Network error' }));
    } finally {
      setPortalLoading(prev => ({ ...prev, [portal]: false }));
    }
  }, [activePortal, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput, isLoggedOut]);

  const triggerFetch = useCallback((
    targetPortal: string,
    kw: string,
    loc: string,
    optSkills: boolean,
    pageNum = 1,
    forceRefresh = false
  ) => {
    if (!canShowPortalJobs) return;
    if (isRestricted && pageNum > 2) return;
    if (isLoggedOut && (portalJobs['all']?.length || 0) > 0 && !forceRefresh) return;
    // 'all' is served by ONE globally-deduplicated portal=all query.
    const portalsToCrawl = targetPortal === 'all' ? ['all'] : [targetPortal];

    if (forceRefresh) {
      portalsToCrawl.forEach(p => {
        setPortalJobs(prev => ({ ...prev, [p]: [] }));
        setPortalErrors(prev => ({ ...prev, [p]: null }));
      });
    }

    portalsToCrawl.forEach(p => {
      fetchSinglePortal(p, kw, loc, optSkills, pageNum, forceRefresh);
    });
  }, [canShowPortalJobs, isLoggedOut, fetchSinglePortal]);

  const effectiveLocation = locationInput;

  useEffect(() => {
    // Skip portal API fetch when skill matching is active and pre-scored results exist
    if (skillMatchActive && matchedPortalJobs !== undefined) return;
    // Filter/keyword changes reset pagination to page 1 (effect below). If
    // this effect races ahead with a stale page number for the NEW filter
    // signature, skip it — issuing that request would OFFSET-skip into the
    // new result set and land wrong rows. The page-reset re-render triggers
    // the real page-1 fetch immediately after.
    const skillsQuery = selectedSkills.length > 0 ? selectedSkills.join(',') : skillInput.trim();
    const pendingFilterKey = `${keyword}::${effectiveLocation}::${skillsQuery}::${selectedJobType}::${selectedExpLevel}::${remoteOnly}::${datePosted}`;
    if (currentPage > 1 && lastPortalFilterKeyRef.current[activePortal] !== undefined && lastPortalFilterKeyRef.current[activePortal] !== pendingFilterKey) {
      return;
    }
    triggerFetch(activePortal, keyword, effectiveLocation, false, currentPage);
  }, [activePortal, keyword, effectiveLocation, currentPage, triggerFetch, skillMatchActive, matchedPortalJobs, selectedSkills, skillInput, selectedJobType, selectedExpLevel, remoteOnly, datePosted]);

  // Any filter or query change starts a NEW result set: pagination must reset
  // to page 1 so the next fetch begins a fresh keyset walk (no reused cursor,
  // no OFFSET skip into unrelated rows).
  useEffect(() => {
    setCurrentPage(1);
  }, [keyword, effectiveLocation, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput]);

  useEffect(() => {
    const currentControllers = abortControllersRef.current;
    return () => {
      Object.values(currentControllers).forEach(ctrl => ctrl?.abort());
      // Also clear fetched keys so a remount (like in StrictMode) can refetch
      lastFetchedKeys.current = {};
    };
  }, []);

  const handleTabChange = (portalId: string) => {
    if (isLoggedOut && portalId !== 'all') {
      setShowAuthModal(true);
      return;
    }
    if (portalId === activePortal) return;
    setActivePortal(portalId);
    setCurrentPage(1);
  };

  const doRefresh = () => {
    const portalsToFetch = activePortal === 'all' ? ['all'] : [activePortal];

    portalsToFetch.forEach(p => {
      delete lastFetchedKeys.current[p];

      // Reset the keyset walk: a refresh is a fresh page-1 fetch. Cursor and
      // filter-signature refs must be cleared so stale cursors can never be
      // replayed against the new result set.
      portalCursorStackRef.current[p] = [null];
      delete lastPortalFilterKeyRef.current[p];

      if (abortControllersRef.current[p]) {
        abortControllersRef.current[p]?.abort();
        abortControllersRef.current[p] = null;
      }
    });

    if (currentPage !== 1) setCurrentPage(1);
    triggerFetch(activePortal, keyword, effectiveLocation, false, 1, true);
  };

  const isAnyLoading = useMemo(() => {
    return portalLoading[activePortal] || false;
  }, [portalLoading, activePortal]);

  const portalErrorMessage = useMemo(() => {
    return portalErrors[activePortal] || null;
  }, [portalErrors, activePortal]);

  const renderPortalFilterFields = () => (
    <>
      {/* 1. Job Type */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Job Type</h4>
        <div className="space-y-2">
          {JOB_TYPES.map(type => (
            <div key={type.value} className="flex items-center gap-2.5">
              <input
                type="radio"
                id={`portal-type-${type.value}`}
                name="portalJobType"
                checked={selectedJobType === type.value}
                onChange={() => {
                  const nextVal = selectedJobType === type.value ? '' : type.value;
                  setSelectedJobType(nextVal);
                  trackGAEvent('job_filter', { filter_type: 'job_type', filter_value: type.value });
                }}
                className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
              />
              <Label htmlFor={`portal-type-${type.value}`} className="text-xs font-medium cursor-pointer select-none text-foreground/90">
                {type.label}
              </Label>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* 2. Experience Level */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Experience Level</h4>
        <div className="space-y-2">
          {EXP_LEVELS.map(lvl => (
            <div key={lvl.value} className="flex items-center gap-2.5">
              <input
                type="radio"
                id={`portal-lvl-${lvl.value}`}
                name="portalExpLevel"
                checked={selectedExpLevel === lvl.value}
                onChange={() => {
                  const nextVal = selectedExpLevel === lvl.value ? '' : lvl.value;
                  setSelectedExpLevel(nextVal);
                  trackGAEvent('job_filter', { filter_type: 'experience_level', filter_value: lvl.value });
                }}
                className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
              />
              <Label htmlFor={`portal-lvl-${lvl.value}`} className="text-xs font-medium cursor-pointer select-none text-foreground/90">
                {lvl.label}
              </Label>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* 3. Remote Only */}
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="portal-remote-toggle" className="text-xs font-medium cursor-pointer select-none text-foreground/90">Remote Only</Label>
          <p className="text-[10px] text-muted-foreground mt-0.5">Show only work-from-home roles</p>
        </div>
        <Checkbox
          id="portal-remote-toggle"
          checked={remoteOnly}
          onCheckedChange={() => {
            const nextVal = !remoteOnly;
            setRemoteOnly(nextVal);
            trackGAEvent('job_filter', { filter_type: 'remote', filter_value: nextVal ? 'true' : 'false' });
          }}
          className="rounded-lg border-border"
        />
      </div>

      <Separator />

      {/* 4. Date Posted */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Date Posted</h4>
        <div className="space-y-2">
          {DATE_POSTED.map(item => (
            <div key={item.value} className="flex items-center gap-2.5">
              <input
                type="radio"
                id={`portal-date-${item.value}`}
                name="portalDatePosted"
                checked={datePosted === item.value}
                onChange={() => {
                  setDatePosted(item.value);
                  trackGAEvent('job_filter', { filter_type: 'date_posted', filter_value: item.value });
                }}
                className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
              />
              <Label htmlFor={`portal-date-${item.value}`} className="text-xs font-medium cursor-pointer select-none text-foreground/90">
                {item.label}
              </Label>
            </div>
          ))}
          <div className="flex items-center gap-2.5">
            <input
              type="radio"
              id="portal-date-all"
              name="portalDatePosted"
              checked={datePosted === ''}
              onChange={() => {
                setDatePosted('');
                trackGAEvent('job_filter', { filter_type: 'date_posted', filter_value: 'any_time' });
              }}
              className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
            />
            <Label htmlFor="portal-date-all" className="text-xs font-medium cursor-pointer select-none text-foreground/90">
              Any Time
            </Label>
          </div>
        </div>
      </div>

      <Separator />

      {/* 5. Filter by Skills */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Filter by Skills</h4>
        {selectedSkills.length > 0 && (
          <div className="flex gap-1.5 flex-wrap mb-2">
            {selectedSkills.map(skill => (
              <span key={skill} className="inline-flex items-center gap-1 text-xs bg-secondary text-secondary-foreground rounded-full px-2.5 py-0.5 capitalize">
                {skill}
                <button
                  onClick={() => setSelectedSkills(prev => prev.filter(s => s !== skill))}
                  className="hover:text-foreground text-muted-foreground ml-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
        <Input
          value={skillInput}
          onChange={(e) => setSkillInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && skillInput.trim()) {
              e.preventDefault();
              const newSkill = skillInput.trim().toLowerCase();
              if (!selectedSkills.includes(newSkill)) {
                setSelectedSkills(prev => [...prev, newSkill]);
              }
              setSkillInput('');
            }
          }}
          placeholder="Type skill (e.g. React)..."
          className="h-10 text-xs rounded-xl border-border bg-background"
        />
      </div>
    </>
  );

  return (
    <div className={cn("grid grid-cols-1 gap-5 items-start", !filtersCollapsed && "lg:grid-cols-[240px_1fr]")}>

      {/* 1. Left Filtering Sidebar (Desktop Only) — height follows content */}
      <aside className={cn(
        "hidden lg:block card-premium rounded-xl p-4 space-y-5",
        filtersCollapsed && "lg:hidden"
      )}>
        {renderPortalFilterFields()}
        <Button onClick={clearAllFilters} variant="outline" className="w-full rounded-lg text-xs h-8 font-medium">
          Reset All Filters
        </Button>
      </aside>

      {/* ─── Mobile Filter Overlay (Portal to document.body) ────────────────── */}
      {mounted && mobileFilters && createPortal(
        <div className="fixed inset-0 z-[9999] bg-background flex flex-col animate-in fade-in-0 slide-in-from-bottom-3 duration-200 lg:hidden">
          {/* Mobile Header (Sticky at top) */}
          <div className="sticky top-0 z-20 flex items-center justify-between px-5 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] border-b border-border/80 bg-background/95 backdrop-blur-md">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-base text-foreground">Filters</h3>
              {portalActiveFilterCount > 0 && (
                <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-primary/10 text-primary">
                  {portalActiveFilterCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {portalActiveFilterCount > 0 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs text-muted-foreground hover:text-foreground font-medium px-2 py-1 rounded-lg hover:bg-muted transition-colors cursor-pointer"
                >
                  Clear all
                </button>
              )}
              <Button
                size="icon"
                variant="ghost"
                onClick={() => setMobileFilters(false)}
                className="h-9 w-9 rounded-full bg-muted/60 hover:bg-muted text-foreground flex items-center justify-center cursor-pointer transition-colors"
                aria-label="Close filters"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
          </div>

          {/* Scrollable Filter Options */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 overscroll-contain no-scrollbar">
            {renderPortalFilterFields()}
          </div>

          {/* Mobile Sticky Footer */}
          <div className="sticky bottom-0 z-20 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border/80 bg-background/95 backdrop-blur-md flex items-center gap-3">
            <Button
              onClick={clearAllFilters}
              variant="outline"
              className="flex-1 rounded-xl text-xs h-11 font-medium"
            >
              Reset All
            </Button>
            <Button
              onClick={() => setMobileFilters(false)}
              className="flex-1 rounded-xl gradient-brand text-white text-xs h-11 font-semibold shadow-md"
            >
              Apply Filters
            </Button>
          </div>
        </div>,
        document.body
      )}

      {/* 2. Right Content feed — shared results geometry (identical to Careers) */}
      <JobsResultsColumn>

        {/* Toolbar row matching Careers. */}
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMobileFilters(true)}
            className="lg:hidden rounded-lg gap-1.5 h-8 text-xs relative"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Filters</span>
            {portalActiveFilterCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-primary text-primary-foreground">
                {portalActiveFilterCount}
              </span>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setFiltersCollapsed(!filtersCollapsed)}
            className="hidden lg:flex rounded-lg gap-1.5 h-8 text-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {filtersCollapsed ? 'Show Filters' : 'Hide Filters'}
          </Button>

          {!canShowPortalJobs && (
            <p className="text-xs text-muted-foreground font-medium">
              Upload your resume to see matched jobs
            </p>
          )}

        </div>

        {/* Portal source chips (label-only — no result-count badges).
            Mobile-only right-arrow affordance signals more portals →. */}
        <div className="relative flex-1 min-w-0">
          <div
            ref={chipScrollerRef}
            onScroll={updateChipScrollState}
            className="flex overflow-x-auto gap-1.5 pb-1.5 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          >
          {PORTAL_TABS.map((tab) => {
                const isActive = tab.id === activePortal;

                return (
                  <button
                    key={tab.id}
                    onClick={() => handleTabChange(tab.id)}
                    aria-pressed={isActive}
                    className={cn(
                      'flex flex-shrink-0 whitespace-nowrap items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-all duration-200',
                      'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                      isActive
                        ? `${tab.activeBg} ${tab.activeBorder} ${tab.activeText} font-semibold`
                        : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:bg-card hover:text-foreground'
                    )}
                  >
                    <SourceLogo source={tab.id} label={tab.label} size={14} decorative />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
          </div>
          {chipCanScrollRight && (
            <button
              type="button"
              onClick={handleChipScrollRight}
              aria-label="Scroll to see more portals"
              className="lg:hidden absolute right-0 top-0 w-[30px] h-[30px] rounded-sm bg-background border border-border/50 shadow-sm flex items-center justify-center text-primary hover:bg-accent transition-colors before:absolute before:-inset-1.5 before:content-['']"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Main listing container */}
        <div className="min-h-[320px]">
          <AnimatePresence>
            {portalErrorMessage && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-start gap-2 p-3 mb-4 rounded-xl bg-amber-500/5 border border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs"
              >
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                <span>{portalErrorMessage}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <JobsErrorBoundary
            fallback={
              <div className="flex flex-col items-center justify-center py-10 bg-destructive/10 text-destructive rounded-2xl border border-destructive/20 p-8 space-y-4">
                <p className="font-semibold text-sm">Something went wrong loading portal jobs.</p>
                <Button size="sm" variant="outline" onClick={() => window.location.reload()} className="rounded-xl text-xs h-9">
                  Retry
                </Button>
              </div>
            }
          >
            {displayJobs.length > 0 ? (
              <div className="space-y-4">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${activePortal}-${currentPage}-${selectedJobType}-${selectedExpLevel}-${remoteOnly}-${datePosted}-${selectedSkills.join(',')}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    className='flex flex-col gap-2.5'
                  >
                    {renderableJobs.map((job, i) => (
                      <React.Fragment key={`${job.id || `${job.title}-${i}`}`}>
                        <PortalJobCard
                          job={job}
                          index={i}
                          userId={currentUser?._id}
                          initialIsSaved={job.id ? savedJobIds.has(job.id) : false}
                          onLimitReached={onLimitReached ?? (() => setShowUpgradeModal(true))}
                          onSavedToggle={(jobId, nowSaved) => {
                            if (nowSaved) {
                              setSavedJobIds(prev => new Set(prev).add(jobId));
                            } else {
                              setSavedJobIds(prev => {
                                const next = new Set(prev);
                                next.delete(jobId);
                                return next;
                              });
                            }
                          }}
                        />
                        {/* Ad slot 1 — reuses the SAME parent-fetched ad data as
                            Company Careers (position 1 after job 4). No extra fetch. */}
                        {((renderableJobs.length > 4 && i === 3) ||
                          (renderableJobs.length <= 4 && i === renderableJobs.length - 1)) && (
                          findJobsAds[0] ? (
                            <FindJobsPromotionCard promotion={findJobsAds[0]} index={i + 1} />
                          ) : (
                            <FindJobsPromotionPlaceholder
                              onOpenRequestForm={() => onOpenAdRequestForm?.()}
                              index={i + 1}
                            />
                          )
                        )}

                        {/* Ad slot 2 — reuses the SAME parent-fetched ad data
                            (position 2 after job 15). No extra fetch. */}
                        {((renderableJobs.length > 15 && i === 14) ||
                          (renderableJobs.length <= 15 && i === renderableJobs.length - 1)) && (
                          findJobsAds[1] ? (
                            <FindJobsPromotionCard promotion={findJobsAds[1]} index={i + 2} />
                          ) : (
                            <FindJobsPromotionPlaceholder
                              onOpenRequestForm={() => onOpenAdRequestForm?.()}
                              index={i + 2}
                            />
                          )
                        )}
                      </React.Fragment>
                    ))}
                  </motion.div>
                </AnimatePresence>

                {isAnyLoading && (
                  <div className='flex flex-col gap-2.5 mt-2.5'>
                    {Array.from({ length: 2 }).map((_, i) => (
                      <PortalJobSkeleton key={`loading-more-${i}`} />
                    ))}
                  </div>
                )}
              </div>
            ) : isAnyLoading ? (
              <div className='flex flex-col gap-2.5'>
                {Array.from({ length: 5 }).map((_, i) => (
                  <PortalJobSkeleton key={i} />
                ))}
              </div>
            ) : skillMatchActive ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-16 text-center space-y-4"
              >
                <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-2">
                  <Activity className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-semibold text-base">No matching portal jobs</h3>
                  <p className="text-muted-foreground text-xs max-w-xs mx-auto">
                    No live portal jobs matched your skills. Try broadening your skills or browsing normally.
                  </p>
                </div>
              </motion.div>
            ) : !canShowPortalJobs ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-16 text-center bg-card/40 border border-dashed border-red-500/30 rounded-3xl p-8 space-y-4"
              >
                <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500 mb-2">
                  <AlertTriangle className="w-8 h-8 text-red-500 animate-pulse" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-bold text-lg text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                    Upload your resume to discover jobs matched to your skills
                  </h3>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    JobFusion requires a resume or explicit skills to match relevant roles. Upload your resume to unlock personalized AI job recommendations.
                  </p>
                </div>
                <Link href="/resume">
                  <Button className="rounded-xl gradient-brand text-white border-0 font-semibold shadow-md btn-press text-xs px-5 h-10">
                    <Upload className="w-4 h-4 mr-2" />
                    Upload Resume
                  </Button>
                </Link>
              </motion.div>
            ) : (activePortal !== 'all') ? (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-16 text-center space-y-4"
              >
                <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mb-2 text-amber-500">
                  <Clock className="w-8 h-8 animate-pulse" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-bold text-lg text-foreground">Jobs adding soon</h3>
                  <p className="text-muted-foreground text-xs max-w-sm mx-auto leading-relaxed">
                    New job listings will be live shortly. In the meantime, please check out the other active portals!
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center py-16 text-center space-y-4"
              >
                <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-2">
                  <Activity className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-semibold text-base">No jobs found</h3>
                  <p className="text-muted-foreground text-xs max-w-xs mx-auto">
                    {rawJobs.length > 0
                      ? 'No live portal jobs match your filter criteria. Try adjusting them.'
                      : 'No jobs match your search keywords on this portal.'}
                  </p>
                </div>
                <div className="flex gap-2">
                  {rawJobs.length > 0 && (
                    <Button onClick={clearAllFilters} variant="outline" className="rounded-xl text-xs">
                      Clear All Filters
                    </Button>
                  )}
                  <Button onClick={doRefresh} variant="outline" className="rounded-xl text-xs gap-1.5">
                    <RefreshCw className="w-3.5 h-3.5" /> Retry
                  </Button>
                </div>
              </motion.div>
            )}
          </JobsErrorBoundary>



          {!isAnyLoading && displayJobs.length > 0 && (activePortalHasNext || currentPage > 1) && !skillMatchActive && (
            <NumberedPagination
              currentPage={currentPage}
              maxKnownPage={activePortalHasNext ? currentPage + 1 : currentPage}
              hasNext={activePortalHasNext}
              isLoading={isAnyLoading}
              onPageChange={(page) => setCurrentPage(page)}
            />
          )}
        </div>
      </JobsResultsColumn>

      <UpgradeModal open={showUpgradeModal} onClose={() => setShowUpgradeModal(false)} />
      <AuthRequiredModal open={showAuthModal} onOpenChange={setShowAuthModal} />
    </div>
  );
}
