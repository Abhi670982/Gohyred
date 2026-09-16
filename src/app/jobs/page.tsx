'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
  Search, SlidersHorizontal, X, MapPin,
  LayoutGrid, List, Target,
  Building2, AlertTriangle, Check,
  Activity, ArrowRight, ArrowLeft, Globe, Upload, FileText, Loader2, RefreshCw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutocompleteInput } from '@/components/ui/autocomplete';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import JobCard from '@/components/job-card';
import JobPortalsSection from '@/components/job-portals-section';
import { CompanyCareersPagination } from '@/components/company-careers-pagination';
import { JobsErrorBoundary } from '@/components/error-boundary';
import { UpgradeModal } from '@/components/pricing/UpgradeModal';
import { ProLimitReachedCard } from '@/components/plans/ProLimitReachedCard';
import { cn } from '@/lib/utils';
import { trackGAEvent } from '@/lib/analytics';
import {
  fetchCurrentUser,
  fetchProfile,
  fetchSavedJobs,
  fetchApplications,
  fetchUserPlanStatus,
  fetchUserUsage,
  safeJsonResponse,
  DbUser,
  DbJob,
  DbSavedJob,
  DbProfile,
  DbApplication
} from '@/lib/api-helper';
import { ResumePromptModal } from '@/components/resume-prompt-modal';
import QuickQuestionsCard from '@/components/quick-questions-card';
import RotatingAdCard from '@/components/advertising/rotating-ad-card';


const EXPERIENCE_LEVELS = [
  { label: 'Entry Level', value: 'entry' },
  { label: 'Mid Level', value: 'mid' },
  { label: 'Senior Level', value: 'senior' },
  { label: 'Lead / Principal', value: 'lead' }
];

const JOB_TYPES = [
  { label: 'Full-time', value: 'full-time' },
  { label: 'Part-time', value: 'part-time' },
  { label: 'Contract', value: 'contract' },
  { label: 'Internship', value: 'internship' },
  { label: 'Freelance', value: 'freelance' }
];

const DATE_POSTED = [
  { label: 'Last 24 Hours', value: '24h' },
  { label: 'Last 3 Days', value: '3d' },
  { label: 'Last 7 Days', value: '7d' }
];

// ── In-memory jobs cache (module scope) ─────────────────────────────────────
// Keyed by the /api/jobs query string. Lives for the lifetime of the browser
// tab: it survives client-side navigation (component unmount → remount) so
// returning to this page reuses cached results WITHOUT refetching, but it is
// NOT persisted to sessionStorage/localStorage, so a browser refresh or a
// freshly opened tab always fetches fresh data.
const JOBS_CACHE_PREFIX = 'gohyred_jobs_cache_';
const JOBS_CACHE_TTL = 5 * 60 * 1000; // 5 minutes — fresh enough for browsing, long enough to prevent refetch on navigation
type CachedJobsData = { jobs: DbJob[]; total: number; totalPages: number; timestamp: number; serverVersion?: string; sourceVersion?: string };
const jobsMemoryCache = new Map<string, CachedJobsData>();

// ── Server version tracking (module scope — survives remounts) ─────────
// The last-known server jobs version and source version from API responses.
// Used to detect when the crawler has bumped versions, making client cache stale.
let lastKnownServerVersion: string | null = null;
let lastKnownSourceVersion: string | null = null;

// In-flight /api/jobs requests per query string, so concurrent calls for the
// same query (e.g. the optimistic fetch + the post-profile default fetch)
// share one network request instead of firing duplicates.
const jobsInFlight = new Map<string, Promise<void>>();

// Search debounce timer (module scope — survives remounts)
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

// ── Session-storage key for the last Careers cache entry ───────────────
// On remount, we read this key and probe the module-scope in-memory cache
// to restore Company Careers jobs BEFORE any fetch pipeline fires.
const CAREERS_CACHE_KEY_SESSION = 'gohyred_careers_cache_key';

// ── DEBUG: Cross-route cache diagnostics ─────────────────────────────────────
// Temporary logging to trace exactly where cached jobs are lost on remount.
// Remove all __CC_DEBUG__ lines after the bug is identified and fixed.
const __CC_DEBUG = typeof window !== 'undefined';
function __ccLog(...args: any[]) { if (__CC_DEBUG) console.log('%c[CC-CACHE]', 'color:#10b981;font-weight:bold', ...args); }

/**
 * Build a stable, order-independent cache key for /api/jobs queries.
 * - Normalizes 'sortBy=postedAt' → 'sortBy=latest' (same sort)
 * - Sorts params alphabetically so insertion order never matters
 */
function normalizeJobsQueryString(raw: string): string {
  const p = new URLSearchParams(raw);
  // 'postedAt' is the legacy default for 'latest' — unify them
  if (p.get('sortBy') === 'postedAt') p.set('sortBy', 'latest');
  // Strip dynamic timestamp so cache key is deterministic and stable across calls
  p.delete('postedAfter');
  return new URLSearchParams(
    Array.from(p.entries()).sort(([a], [b]) => a.localeCompare(b))
  ).toString();
}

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

export default function JobsPage() {
  const router = useRouter();

  // Unauthenticated users can view and search all jobs; auth is required when applying
  const isLoggedOut = false;
  const isRestricted = false;

  const [loading, setLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [isManualSearching, setIsManualSearching] = useState(false);
  const [filterLoading, setFilterLoading] = useState(false);
  const [staleRefresh, setStaleRefresh] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const [user, setUser] = useState<DbUser | null>(null);
  const [profile, setProfile] = useState<DbProfile | null>(null);
  const [jobs, setJobs] = useState<DbJob[]>([]);
  const [basePreviewJobs, setBasePreviewJobs] = useState<DbJob[]>([]);
  const [totalJobsCount, setTotalJobsCount] = useState(0);
  const [totalPortalJobsCount, setTotalPortalJobsCount] = useState(0);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [activeAds, setActiveAds] = useState<any[]>([]);

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Input states
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [activeLocation, setActiveLocation] = useState('');
  const [skillSearch, setSkillSearch] = useState('');

  // Layout states
  const [mobileFilters, setMobileFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [activeTab, setActiveTab] = useState<'careers' | 'portals'>('careers');
  const [sortBy, setSortBy] = useState<'latest' | 'oldest' | 'relevance'>('latest');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');

  // Filter states
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selectedJobTypes, setSelectedJobTypes] = useState<string[]>([]);
  const [selectedExpLevels, setSelectedExpLevels] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [datePosted, setDatePosted] = useState<string>('');
  const [remoteOnly, setRemoteOnly] = useState(false);

  // AI Matching States
  const [skillMatchActive, setSkillMatchActive] = useState(false);
  const [matching, setMatching] = useState(false);
  const [showResumeModal, setShowResumeModal] = useState(false);
  const [skillWarning, setSkillWarning] = useState(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [showFeatureUnavailable, setShowFeatureUnavailable] = useState(false);
  const [matchPage, setMatchPage] = useState(1); // Client-side pagination for matched results
  const [matchedAllJobs, setMatchedAllJobs] = useState<any[]>([]); // ALL matched jobs from server-side /api/jobs/match

  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const careersActiveFilterCount = useMemo(() => {
    let count = 0;
    count += selectedJobTypes.length;
    count += selectedExpLevels.length;
    if (datePosted) count++;
    if (remoteOnly) count++;
    count += selectedSkills.length;
    return count;
  }, [selectedJobTypes, selectedExpLevels, datePosted, remoteOnly, selectedSkills]);

  // Prevent background scroll and allow ESC to close when mobile filter drawer is open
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
  }, [mobileFilters]);

  // API error state — distinguishes server errors from genuine zero-results
  const [apiError, setApiError] = useState<string | null>(null);

  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [usageStats, setUsageStats] = useState<any>(null);
  const [isPro, setIsPro] = useState<boolean>(false);
  // Free limit → Upgrade to Pro modal · Pro limit → reset card
  const [upgradeInfo, setUpgradeInfo] = useState<{ title?: string; subtitle?: string; featureName?: string } | null>(null);
  const [showProLimitCard, setShowProLimitCard] = useState(false);
  const [proLimitInfo, setProLimitInfo] = useState<{ title?: string; description?: string; resetLabel?: string } | null>(null);

  /**
   * Unified limit handler used by job cards, portal cards and match/search
   * errors. FREE → Upgrade to Pro experience · PRO → professional reset card.
   */
  const handleLimitReached = (code?: string, message?: string) => {
    if (code === 'PRO_JOB_LIMIT_REACHED' || code?.startsWith('PRO_')) {
      setProLimitInfo({
        title: code?.includes('ATS') || code?.includes('ANALYSIS') ? 'Weekly limit reached' : 'Daily limit reached',
        description: message || "You've reached your current limit for this feature.",
        resetLabel: code?.includes('ATS') || code?.includes('ANALYSIS') ? 'Resets Monday' : 'Resets tomorrow',
      });
      setShowProLimitCard(true);
      return;
    }
    setUpgradeInfo({
      title: 'Unlock more with Pro',
      subtitle: message || "You've reached your free limit for this feature. Upgrade to Pro to continue with a higher allowance.",
    });
    setShowUpgradeModal(true);
  };

  useEffect(() => {
    // Retrieve cached isPro state to avoid visual delay
    const cachedIsPro = sessionStorage.getItem('gohyred_is_pro') === 'true';
    if (cachedIsPro) setIsPro(true);

    fetchUserPlanStatus().then(data => {
      if (data && (data.status?.isPro || data.isPro)) {
        const statusPro = data.status?.isPro || data.isPro;
        setIsPro(statusPro);
        sessionStorage.setItem('gohyred_is_pro', String(statusPro));
      }
    }).catch(() => {});
  }, []);

  // Fetch portal jobs count once on mount (lightweight — only needs totalJobs from portal=all)
  // This replaces the redundant /api/jobs/total-count call. The careers count comes
  // from the main /api/jobs response (totalJobsCount), and combinedJobsCount is
  // derived as the sum of both.
  const fetchPortalCount = async () => {
    try {
      const res = await fetch('/api/portal-jobs?portal=all&limit=1');
      const data = await res.json();
      if (data.success && typeof data.totalJobs === 'number') {
        setTotalPortalJobsCount(data.totalJobs || 0);
      }
    } catch {
      // Non-critical — hero text may show partial count until portal tab loads
    }
  };
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const initialDataLoaded = useRef(false);
  const __jobsPrevLen = useRef(jobs.length);

  // DEBUG: Track every jobs state change to detect overwrites
  useEffect(() => {
    const prev = __jobsPrevLen.current;
    const curr = jobs.length;
    if (prev !== curr) {
      __ccLog('JOBS STATE:', prev, '→', curr, 'jobs | loading:', loading, '| filterLoading:', filterLoading, '| staleRefresh:', staleRefresh);
      if (curr === 0 && prev > 0) {
        __ccLog('⚠️ JOBS WENT TO ZERO — possible overwrite!');
        console.trace('[CC-CACHE] trace for jobs→0');
      }
    }
    __jobsPrevLen.current = curr;
  }, [jobs.length, loading, filterLoading, staleRefresh]);

  // Fetch portal count on mount (replaces /api/jobs/total-count)
  useEffect(() => {
    fetchPortalCount();
  }, []);

  // AbortController to cancel stale in-flight requests when a newer one starts
  const abortControllerRef = useRef<AbortController | null>(null);

  // Helper to build the current careers query string from filter state.
  // Used by tab switch handlers to check cache without triggering a fetch.
  const buildCurrentCareersQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (activeQuery) params.set('q', activeQuery);
    if (activeLocation) params.set('location', activeLocation);
    if (remoteOnly) params.set('remote', 'true');
    const effectiveSortBy = sortBy === 'oldest' ? 'oldest' : sortBy === 'relevance' ? 'relevance' : 'latest';
    const effectiveOrder = sortBy === 'oldest' ? 'asc' : 'desc';
    params.set('sortBy', effectiveSortBy);
    params.set('order', effectiveOrder);
    const effectiveSources = selectedSources.length > 0 ? selectedSources : ['careers'];
    params.set('source', effectiveSources.join(','));
    params.set('sourceCategory', 'COMPANY_CAREER');
    if (selectedJobTypes.length > 0) params.set('jobType', selectedJobTypes.join(','));
    if (selectedExpLevels.length > 0) params.set('experienceLevel', selectedExpLevels.join(','));
    if (selectedSkills.length > 0) params.set('skills', selectedSkills.join(','));
    if (datePosted) {
      const date = new Date();
      if (datePosted === '24h') date.setHours(date.getHours() - 24);
      else if (datePosted === '3d') date.setDate(date.getDate() - 3);
      else if (datePosted === '7d') date.setDate(date.getDate() - 7);
      params.set('postedAfter', date.toISOString());
      params.set('datePosted', datePosted);
    }
    params.set('page', String(currentPage));
    params.set('limit', isLoggedOut ? '40' : '20');
    return params.toString();
  }, [activeQuery, activeLocation, remoteOnly, sortBy, selectedSources, selectedJobTypes, selectedExpLevels, selectedSkills, datePosted, currentPage, isLoggedOut]);

  // 2. Fetch jobs — serve from the in-memory cache when possible.
  //    The cache survives client-side navigation (component remount) but is
  //    cleared on browser refresh / tab close, so returning to this page does
  //    NOT hit the API again, while a hard refresh always refetches.
  const fetchFilteredJobs = async (searchParamsString: string, isManual = false, backgroundRefresh = false) => {
    __ccLog('FETCH called | query:', searchParamsString, '| manual:', isManual, '| bg:', backgroundRefresh);
    if (!backgroundRefresh) {
      setIsSearching(true);
      setApiError(null); // Clear any previous error on new request
      if (isManual) {
        setIsManualSearching(true);
      }
    }
    const parsedParams = new URLSearchParams(searchParamsString);
    const requestedPage = parseInt(parsedParams.get('page') || '1', 10);
    setCurrentPage(requestedPage);
    const normalizedQuery = normalizeJobsQueryString(searchParamsString);
    const cacheKey = JOBS_CACHE_PREFIX + normalizedQuery;

    // 1) Cache hit within TTL → restore the previous results instantly, no API call.
    const cached = jobsMemoryCache.get(cacheKey);
    const cacheIsValid = cached && (Date.now() - cached.timestamp) < JOBS_CACHE_TTL;
    __ccLog('FETCH key:', cacheKey, '| hit:', !!cached, '| valid:', cacheIsValid, '| age:', cached ? Date.now() - cached.timestamp : 'N/A', '| ttl:', JOBS_CACHE_TTL);
    if (cacheIsValid) {
      __ccLog('FETCH → fresh cache hit, restoring', cached!.jobs?.length, 'jobs, returning early');
      setJobs(cached!.jobs || []);
      setTotalJobsCount(cached!.total || 0);
      setTotalPages(cached!.totalPages || 1);
      setLoading(false);
      setIsSearching(false);
      setIsManualSearching(false);
      setFilterLoading(false);
      if (isManual) {
        trackGAEvent('job_search', {
          search_term: activeQuery,
          location: activeLocation,
          filters: {
            jobTypes: selectedJobTypes,
            experienceLevels: selectedExpLevels,
            remoteOnly,
            skills: selectedSkills,
            datePosted,
          },
          results_count: cached!.total || 0,
        });
      }
      return;
    }
    // Expired cache → stale-while-revalidate: keep stale jobs visible,
    // set staleRefresh for a subtle refresh indicator instead of a full skeleton.
    if (cached) {
      setJobs(cached.jobs || []);
      setTotalJobsCount(cached.total || 0);
      setTotalPages(cached.totalPages || 1);
      setStaleRefresh(true); // subtle refresh indicator, not full skeleton
      setLoading(false);
    } else {
      jobsMemoryCache.delete(cacheKey);
    }

    // 2) Same query already in flight → wait for it instead of duplicating,
    //    then restore whatever the in-flight fetch just cached.
    const pending = jobsInFlight.get(cacheKey);
    if (pending) {
      await pending;
      const settled = jobsMemoryCache.get(cacheKey);
      if (settled) {
        setJobs(settled.jobs || []);
        setTotalJobsCount(settled.total || 0);
        setTotalPages(settled.totalPages || 1);
      }
      setLoading(false);
      setIsSearching(false);
      setIsManualSearching(false);
      setFilterLoading(false);
      return;
    }

    // 3) No cache and no in-flight request → fetch from the API.
    //    Cancel any previous stale request before starting a new one.
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const fetchPromise = (async () => {
      try {
        const queryParams = new URLSearchParams(searchParamsString);
        if (!queryParams.has('limit') && isLoggedOut) {
          queryParams.set('limit', '40');
        }
        const effectiveQueryString = queryParams.toString();
        const res = await fetch(`/api/jobs?${effectiveQueryString}`, { signal: controller.signal });
        if (!res.ok) {
          setJobs([]);
          setTotalJobsCount(0);
          setTotalPages(1);
          setApiError('Jobs are temporarily unavailable. We\'re having trouble loading jobs right now. Please try again in a moment.');
          setFilterLoading(false);
          return;
        }
        const data = await safeJsonResponse(res, "We couldn't load jobs right now. Please try again.");
        if (data.success) {
          setApiError(null);
          const fetchedJobs = data.data || [];
          setJobs(fetchedJobs);
          setTotalJobsCount(data.total || 0);
          setTotalPages(data.totalPages || 1);
          setBasePreviewJobs(fetchedJobs);

          if (isManual) {
            trackGAEvent('job_search', {
              search_term: activeQuery,
              location: activeLocation,
              filters: {
                jobTypes: selectedJobTypes,
                experienceLevels: selectedExpLevels,
                remoteOnly,
                skills: selectedSkills,
                datePosted,
              },
              results_count: data.total || 0,
            });
          }

          if (data.data && data.data.length > 0) {
            const respVersion = res.headers.get('X-Jobs-Version') || undefined;
            const respSourceVersion = res.headers.get('X-Jobs-Source-Version') || undefined;
            if (respVersion) lastKnownServerVersion = respVersion;
            if (respSourceVersion) lastKnownSourceVersion = respSourceVersion;
            jobsMemoryCache.set(cacheKey, {
              jobs: data.data,
              total: data.total || 0,
              totalPages: data.totalPages || 1,
              timestamp: Date.now(),
              serverVersion: respVersion,
              sourceVersion: respSourceVersion,
            });
            // Persist the Careers cache key so a remount can restore instantly
            // without waiting for the fetch pipeline to build the key.
            if (normalizedQuery.includes('sourceCategory=COMPANY_CAREER')) {
              try {
                sessionStorage.setItem(CAREERS_CACHE_KEY_SESSION, cacheKey);
                sessionStorage.setItem('gohyred_initial_careers_jobs', JSON.stringify(data.data.slice(0, 20)));
                sessionStorage.setItem('gohyred_careers_total', String(data.total || 0));
              } catch {}
              __ccLog('STORE key:', cacheKey, '| jobs:', data.data?.length, '| total:', data.total, '| ts:', Date.now());
            }
          } else {
            jobsMemoryCache.delete(cacheKey);
          }
        } else if (!data.success) {
          // API returned success=false (non-500 error response)
          setJobs([]);
          setTotalJobsCount(0);
          setTotalPages(1);
          setApiError(data.error || 'Jobs are temporarily unavailable. Please try again in a moment.');
        } else if (data.code === 'FREE_SEARCH_LIMIT_REACHED') {
          setUpgradeInfo({
            title: "You've used today's free searches",
            subtitle: data.message || data.error || "Your free searches will reset tomorrow. Upgrade to Pro for unlimited job searches.",
          });
          setShowUpgradeModal(true);
          // Clear active filters to revert to default state without consuming credit
          setQueryInput('');
          setActiveQuery('');
          setActiveLocation('');
          // Re-fetch default careers
          fetchFilteredJobs('source=careers&sourceCategory=COMPANY_CAREER&sortBy=postedAt&order=desc&page=1&limit=20', false);
        }
      } catch (err: any) {
        // Ignore aborted requests — a newer request has taken over
        if (err?.name === 'AbortError') return;
        console.error("Failed to fetch jobs from API:", err);
        setJobs([]);
        setTotalJobsCount(0);
        setTotalPages(1);
        setApiError('Jobs are temporarily unavailable. We\'re having trouble loading jobs right now. Please try again in a moment.');
      }
    })();

    jobsInFlight.set(cacheKey, fetchPromise);
    try {
      await fetchPromise;
    } finally {
      jobsInFlight.delete(cacheKey);
      setLoading(false);
      if (!backgroundRefresh) {
        setIsSearching(false);
        setIsManualSearching(false);
        setFilterLoading(false);
      }
      setStaleRefresh(false);
    }
  };

  // 1. Initial Load: Fetch auth, saved jobs, applied jobs, health stats, and initial query string
  useEffect(() => {
    // 0. Synchronously restore cached session data on client mount to eliminate layout lag without SSR mismatch
    try {
      const u = sessionStorage.getItem('gohyred_user');
      if (u) setUser(JSON.parse(u));
      const p = sessionStorage.getItem('gohyred_profile');
      if (p) {
        setProfile(JSON.parse(p));
        setProfileLoading(false);
      }
      const hasExplicitUrlParams = Boolean(typeof window !== 'undefined' && window.location.search && window.location.search.length > 1);
      if (!hasExplicitUrlParams) {
        const rawCareers = sessionStorage.getItem('gohyred_initial_careers_jobs');
        const totalCareers = Number(sessionStorage.getItem('gohyred_careers_total') || 0);
        if (rawCareers) {
          const parsed = JSON.parse(rawCareers);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setJobs(parsed);
            setBasePreviewJobs(parsed);
            setTotalJobsCount(totalCareers);
            setLoading(false);
          }
        }
      }
      const portalCount = Number(sessionStorage.getItem('gohyred_portal_count') || 0);
      if (portalCount) setTotalPortalJobsCount(portalCount);
      if (sessionStorage.getItem('gohyred_is_pro') === 'true') {
        setIsPro(true);
      }
    } catch {}

    // Clear guest search if it was used to route here
    sessionStorage.removeItem('guestSearch');

    async function loadData() {
      try {
        // Parse search params from URL immediately (no async needed)
        let searchString = window.location.search;
        if (!searchString) {
          const cachedQuery = sessionStorage.getItem('gohyred_filter_query');
          if (cachedQuery) {
            searchString = '?' + cachedQuery;
            window.history.replaceState(null, '', searchString);
          }
        }

        const params = new URLSearchParams(searchString.replace(/^\?/, ''));

        // 1. Restore filter UI state from URL params immediately before cache check or fetch
        const initialQ = params.get('q') || '';
        const initialLoc = params.get('location') || '';
        const initialRemote = params.get('remote') === 'true';
        const initialSortBy = (params.get('sortBy') as any) || 'latest';
        const initialOrder = (params.get('order') as any) || (initialSortBy === 'oldest' ? 'asc' : 'desc');
        const initialDatePosted = params.get('datePosted') || '';
        const initialPage = parseInt(params.get('page') || '1', 10);
        const initialSources = params.get('source') ? params.get('source')!.split(',') : ['careers'];
        const initialJobTypes = params.get('jobType') ? params.get('jobType')!.split(',') : [];
        const initialExpLevels = params.get('experienceLevel') ? params.get('experienceLevel')!.split(',') : [];
        const initialSkills = params.get('skills') ? params.get('skills')!.split(',') : [];

        if (initialQ) {
          setQueryInput(initialQ);
          setActiveQuery(initialQ);
        }
        if (initialLoc) {
          setLocationInput(initialLoc);
          setActiveLocation(initialLoc);
        }
        if (initialRemote) setRemoteOnly(true);
        if (params.get('sortBy')) setSortBy(initialSortBy);
        if (params.get('order')) setOrder(initialOrder);
        if (initialDatePosted) setDatePosted(initialDatePosted);
        if (params.get('page')) setCurrentPage(initialPage);
        if (params.get('source')) setSelectedSources(initialSources);
        if (params.get('jobType')) setSelectedJobTypes(initialJobTypes);
        if (params.get('experienceLevel')) setSelectedExpLevels(initialExpLevels);
        if (initialSkills.length > 0) setSelectedSkills(initialSkills);

        // 2. Build canonical Careers query string with STRICT COMPANY_CAREER category
        // This ensures the initial fetch and in-memory cache key exactly match buildCurrentCareersQuery()
        const canonicalCareersParams = new URLSearchParams();
        if (initialQ) canonicalCareersParams.set('q', initialQ);
        if (initialLoc) canonicalCareersParams.set('location', initialLoc);
        if (initialRemote) canonicalCareersParams.set('remote', 'true');
        canonicalCareersParams.set('sortBy', initialSortBy === 'oldest' ? 'oldest' : 'latest');
        canonicalCareersParams.set('order', initialSortBy === 'oldest' || initialOrder === 'asc' ? 'asc' : 'desc');
        canonicalCareersParams.set('source', initialSources.join(','));
        canonicalCareersParams.set('sourceCategory', 'COMPANY_CAREER');
        if (initialJobTypes.length > 0) canonicalCareersParams.set('jobType', initialJobTypes.join(','));
        if (initialExpLevels.length > 0) canonicalCareersParams.set('experienceLevel', initialExpLevels.join(','));
        if (initialSkills.length > 0) canonicalCareersParams.set('skills', initialSkills.join(','));
        if (initialDatePosted) {
          const date = new Date();
          if (initialDatePosted === '24h') date.setHours(date.getHours() - 24);
          else if (initialDatePosted === '3d') date.setDate(date.getDate() - 3);
          else if (initialDatePosted === '7d') date.setDate(date.getDate() - 7);
          canonicalCareersParams.set('postedAfter', date.toISOString());
          canonicalCareersParams.set('datePosted', initialDatePosted);
        }
        canonicalCareersParams.set('page', String(initialPage));
        canonicalCareersParams.set('limit', isLoggedOut ? '40' : '20');
        const canonicalCareersQuery = canonicalCareersParams.toString();
        const canonicalCareersCacheKey = JOBS_CACHE_PREFIX + normalizeJobsQueryString(canonicalCareersQuery);

        // ── EARLY CAREERS CACHE CHECK (no skeleton, no fetch) ────────────
        // Before starting any fetch pipeline, probe the module-scope cache
        // using the canonical key or persisted key. This eliminates the skeleton flash
        // and eliminates redundant API egress.
        let careersCacheRestoredFresh = false;
        let careersCacheRestoredStale = false;
        const storedCareersKey = (() => { try { return sessionStorage.getItem(CAREERS_CACHE_KEY_SESSION); } catch { return null; } })();
        const cached = jobsMemoryCache.get(canonicalCareersCacheKey);
        __ccLog('REMOUNT canonicalKey:', canonicalCareersCacheKey, '| mapHit:', !!cached, '| mapSize:', jobsMemoryCache.size);
        if (cached) {
          const age = Date.now() - cached.timestamp;
          __ccLog('REMOUNT cache age:', age, 'ms | ttl:', JOBS_CACHE_TTL, '| fresh:', age < JOBS_CACHE_TTL, '| jobs:', cached.jobs?.length);
          setJobs(cached.jobs || []);
          setTotalJobsCount(cached.total || 0);
          setTotalPages(cached.totalPages || 1);
          setLoading(false);
          __ccLog('REMOUNT → setJobs + setLoading(false) queued');
          if (age < JOBS_CACHE_TTL) {
            careersCacheRestoredFresh = true;
            __ccLog('REMOUNT → FRESH, will skip fetch');
          } else {
            careersCacheRestoredStale = true;
            setStaleRefresh(true);
            __ccLog('REMOUNT → STALE, will background refresh');
          }
        } else {
          __ccLog('REMOUNT → no stored careers key in sessionStorage or memoryMap');
        }

        // ── VERSION CHECK: Detect server-side crawler updates ───────────────
        let serverVersionMismatch = false;
        if (careersCacheRestoredFresh && (storedCareersKey || canonicalCareersCacheKey)) {
          try {
            const vRes = await fetch('/api/jobs?source=careers&sourceCategory=COMPANY_CAREER&sortBy=latest&order=desc&page=1&limit=1', { signal: AbortSignal.timeout(5000) });
            const serverVer = vRes.headers.get('X-Jobs-Version');
            const serverSrcVer = vRes.headers.get('X-Jobs-Source-Version');
            if (serverVer && lastKnownServerVersion && serverVer !== lastKnownServerVersion) {
              __ccLog('REMOUNT → VERSION MISMATCH: cached=', lastKnownServerVersion, 'server=', serverVer, '→ invalidating cache');
              serverVersionMismatch = true;
              jobsMemoryCache.delete(canonicalCareersCacheKey);
              if (storedCareersKey) jobsMemoryCache.delete(storedCareersKey);
            } else if (serverSrcVer && lastKnownSourceVersion && serverSrcVer !== lastKnownSourceVersion) {
              __ccLog('REMOUNT → SOURCE VERSION MISMATCH: cached=', lastKnownSourceVersion, 'server=', serverSrcVer, '→ invalidating cache');
              serverVersionMismatch = true;
              jobsMemoryCache.delete(canonicalCareersCacheKey);
              if (storedCareersKey) jobsMemoryCache.delete(storedCareersKey);
            } else if (serverVer) {
              lastKnownServerVersion = serverVer;
              if (serverSrcVer) lastKnownSourceVersion = serverSrcVer;
            }
          } catch {
            // Version probe failed — continue with cached data (safe fallback)
          }
        }

        // ── FIRE JOBS FETCH IMMEDIATELY (don't wait for auth) ──────────────
        // Jobs are public — render them ASAP. Auth/profile arrive later.
        // When the early cache check restored fresh data, we skip the
        // careers fetch entirely (zero network cost, zero egress).
        let jobsFetchPromise: Promise<void>;
        if (serverVersionMismatch) {
          __ccLog('REMOUNT → VERSION CHANGED, fetching fresh data');
          jobsFetchPromise = fetchFilteredJobs(canonicalCareersQuery, false);
        } else if (careersCacheRestoredFresh) {
          __ccLog('REMOUNT → SKIP fetch (fresh cache)');
          jobsFetchPromise = Promise.resolve();
        } else if (careersCacheRestoredStale) {
          jobsFetchPromise = fetchFilteredJobs(canonicalCareersQuery, false, true);
        } else {
          jobsFetchPromise = fetchFilteredJobs(canonicalCareersQuery, false);
        }

        // ── PARALLEL AUTH + DATA FETCH (non-blocking) ─────────────────────────────
        let profVal: DbProfile | null = null;
        const [userRes, savedRes, appsRes, profRes, usageRes] = await Promise.allSettled([
          fetchCurrentUser(),
          fetchSavedJobs('me'),
          fetchApplications('me'),
          fetchProfile('me'),
          fetchUserUsage()
        ]);

        if (userRes.status === 'fulfilled' && userRes.value) {
          setUser(userRes.value);
          try { sessionStorage.setItem('gohyred_user', JSON.stringify(userRes.value)); } catch {}
        }
        if (savedRes.status === 'fulfilled' && savedRes.value) {
          setSavedJobIds(new Set(savedRes.value.map((s: DbSavedJob) => s.jobId?._id).filter(Boolean)));
        }
        if (appsRes.status === 'fulfilled' && appsRes.value) {
          setAppliedJobIds(new Set(appsRes.value.map((a: DbApplication) => a.jobId?._id).filter(Boolean)));
        }
        if (profRes.status === 'fulfilled' && profRes.value) {
          profVal = profRes.value;
          setProfile(profVal);
          try { sessionStorage.setItem('gohyred_profile', JSON.stringify(profVal)); } catch {}
        }
        if (usageRes.status === 'fulfilled' && usageRes.value?.success) {
          setUsageStats(usageRes.value.data);
        }

        // Wait for the jobs fetch (started above in parallel with auth) to complete.
        await jobsFetchPromise;
        initialDataLoaded.current = true;

      } catch (err) {
        console.error("Error loading initial jobs data:", err);
      } finally {
        __ccLog('LOADDATA finally → setLoading(false), setProfileLoading(false)');
        setLoading(false);
        setProfileLoading(false);
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fetch active advertisements (non-blocking, independent of auth)
  useEffect(() => {
    fetch('/api/advertising/active')
      .then((r) => r.json())
      .then((d) => { if (d.success && Array.isArray(d.data)) setActiveAds(d.data); })
      .catch(() => {});
  }, []);


  // 3. Build search params, update browser URL, and trigger fetch
  function handleFilterChange(page = currentPage, qOverride?: string, locOverride?: string, isManual = false) {
    if (isRestricted && page > 2) return;
    const params = new URLSearchParams();

    const qToUse = qOverride !== undefined ? qOverride : activeQuery;
    const locToUse = locOverride !== undefined ? locOverride : activeLocation;

    if (qToUse) params.set('q', qToUse);
    if (locToUse) params.set('location', locToUse);
    if (remoteOnly) params.set('remote', 'true');

    // Compute the effective sort mode.
    const effectiveSortBy = sortBy === 'oldest' ? 'oldest' : sortBy === 'relevance' ? 'relevance' : 'latest';
    const effectiveOrder = sortBy === 'oldest' ? 'asc' : 'desc';
    params.set('sortBy', effectiveSortBy);
    params.set('order', effectiveOrder);

    // STRICT source separation — the careers tab always queries ONLY careers
    // jobs (the backend also enforces sourceCategory=COMPANY_CAREER). The live
    // portals tab is served by JobPortalsSection via /api/portal-jobs, which
    // enforces JOB_PORTAL on its own.
    if (activeTab === 'careers') {
      const effectiveSources = selectedSources.length > 0 ? selectedSources : ['careers'];
      params.set('source', effectiveSources.join(','));
      params.set('sourceCategory', 'COMPANY_CAREER');
    }
    if (selectedJobTypes.length > 0) params.set('jobType', selectedJobTypes.join(','));
    if (selectedExpLevels.length > 0) params.set('experienceLevel', selectedExpLevels.join(','));
    if (selectedSkills.length > 0) params.set('skills', selectedSkills.join(','));

    if (datePosted) {
      const date = new Date();
      if (datePosted === '24h') date.setHours(date.getHours() - 24);
      else if (datePosted === '3d') date.setDate(date.getDate() - 3);
      else if (datePosted === '7d') date.setDate(date.getDate() - 7);
      params.set('postedAfter', date.toISOString());
      params.set('datePosted', datePosted); // Keep tag in URL
    }

    params.set('page', String(page));
    params.set('limit', isLoggedOut ? '40' : '20');

    setSkillWarning(false);

    const newQueryString = params.toString();

    // Cache the filter query in sessionStorage
    sessionStorage.setItem('gohyred_filter_query', newQueryString);

    // Update URL string
    const newUrl = newQueryString ? `?${newQueryString}` : window.location.pathname;
    window.history.pushState(null, '', newUrl);

    // Fetch jobs — careers tab only. The portals tab owns its own fetching.
    if (activeTab === 'careers') {
      if (isLoggedOut) {
        // Logged-out user: sidebar filters operate strictly client-side within the 40-job preview.
        return;
      }
      fetchFilteredJobs(newQueryString, isManual);
    }
  };

  const handleManualSearch = () => {
    if (isLoggedOut) return;
    setActiveQuery(queryInput);
    setActiveLocation(locationInput);
    setCurrentPage(1);
    setFilterLoading(true);
    handleFilterChange(1, queryInput, locationInput, true); // Pass true to indicate manual search

    if (activeTab === 'portals') {
      trackGAEvent('job_search', {
        search_term: queryInput,
        location: locationInput,
        filters: {
          jobTypes: selectedJobTypes,
          experienceLevels: selectedExpLevels,
          remoteOnly,
          skills: selectedSkills,
          datePosted,
        }
      });
    }
  };

  const handleSearchInput = (value: string) => {
    if (isLoggedOut) return;
    setQueryInput(value);
    // Clear any pending debounced search
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    if (!value.trim()) {
      searchDebounceTimer = setTimeout(() => {
        setActiveQuery('');
        setCurrentPage(1);
        setFilterLoading(true);
        handleFilterChange(1, '', undefined, false);
      }, 300);
      return;
    }
    searchDebounceTimer = setTimeout(() => {
      setActiveQuery(value);
      setCurrentPage(1);
      setFilterLoading(true);
      handleFilterChange(1, value, undefined, false);
    }, 300);
  };

  // 5. Trigger filter update when checkbox / dropdown filters change.
  //    Debounced by 200ms to batch rapid multi-filter changes into one request.
  const filterDebounceRef = useRef<NodeJS.Timeout | null>(null);
  useEffect(() => {
    if (!initialDataLoaded.current) { __ccLog('FILTER_DEBOUNCE → skipped (initialDataLoaded=false)'); return; }
    __ccLog('FILTER_DEBOUNCE → fired, will call handleFilterChange in 200ms');
    if (filterDebounceRef.current) clearTimeout(filterDebounceRef.current);
    filterDebounceRef.current = setTimeout(() => {
      __ccLog('FILTER_DEBOUNCE → timeout fired, calling handleFilterChange(1)');
      setCurrentPage(1);
      setFilterLoading(true);
      setStaleRefresh(false);
      handleFilterChange(1);
    }, 200);
    return () => { if (filterDebounceRef.current) clearTimeout(filterDebounceRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSources, selectedJobTypes, selectedExpLevels, selectedSkills, datePosted, remoteOnly, sortBy, order]);

  const handlePageChange = (newPage: number) => {
    if (isRestricted && newPage > 2) return;
    setCurrentPage(newPage);
    handleFilterChange(newPage);
  };

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    };
  }, []);

  // Scroll to top on any page change
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    document.body.scrollTo({ top: 0, behavior: 'smooth' });
    const mainEl = document.querySelector('main');
    if (mainEl) {
      mainEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [currentPage]);

  // Match My Skills — temporarily disabled while improvements are being made.
  // Original server-side /api/jobs/match logic is preserved and will be
  // re-enabled once the underlying issues are resolved.
  const handleAISearch = () => {
    setShowFeatureUnavailable(true);
  };

  // Derive authoritative resume and explicit filter status
  const profileSkills = profile?.skills?.map((s: any) => typeof s === 'string' ? s : s.name) || [];
  const hasResume = Boolean(profile?.resumeUrl || profile?.resumeText || profileSkills.length > 0);
  const hasExplicitInput = Boolean(
    queryInput.trim() ||
    locationInput.trim() ||
    activeQuery.trim() ||
    activeLocation.trim() ||
    selectedSkills.length > 0 ||
    selectedJobTypes.length > 0 ||
    selectedExpLevels.length > 0 ||
    remoteOnly ||
    datePosted
  );
  const canShowJobs = true;

  // Stable array derivation — must come before displayedJobs useMemo
  const jobsList = Array.isArray(jobs) ? jobs : [];

  // Derived jobs: when skill match is active, use server-scored results
  // from /api/jobs/match (which scans ALL jobs in DB). Otherwise show
  // the normal paginated jobsList.
  const displayedJobs = useMemo(() => {
    if (isLoggedOut) {
      const base = (basePreviewJobs.length > 0 ? basePreviewJobs : jobsList).slice(0, 40);
      return base.filter(job =>
        matchesSidebarFilters(job, selectedJobTypes, selectedExpLevels, remoteOnly, datePosted, selectedSkills)
      );
    }
    if (!skillMatchActive) return jobsList;
    if (matchedAllJobs.length === 0) return [];
    if (activeTab === 'careers') {
      return matchedAllJobs.filter((j: any) =>
        j.source === 'careers' || j.sourceCategory === 'COMPANY_CAREER'
      );
    }
    return matchedAllJobs.filter((j: any) =>
      j.source !== 'careers' && j.sourceCategory !== 'COMPANY_CAREER'
    );
  }, [isLoggedOut, basePreviewJobs, jobsList, selectedJobTypes, selectedExpLevels, remoteOnly, datePosted, selectedSkills, skillMatchActive, matchedAllJobs, activeTab]);

  // Client-side pagination for matched results (20 per page)
  const MATCH_PAGE_SIZE = 20;
  const matchedTotalPages = skillMatchActive ? Math.max(1, Math.ceil(displayedJobs.length / MATCH_PAGE_SIZE)) : totalPages;
  const matchedTotalCount = skillMatchActive ? displayedJobs.length : totalJobsCount;
  const displayedJobsSlice = (skillMatchActive || isLoggedOut)
    ? displayedJobs.slice(((skillMatchActive ? matchPage : currentPage) - 1) * MATCH_PAGE_SIZE, (skillMatchActive ? matchPage : currentPage) * MATCH_PAGE_SIZE)
    : displayedJobs;

  // Memoize matched portal jobs to avoid creating a new array every render
  const matchedPortalJobs = useMemo(() => {
    if (!skillMatchActive || matchedAllJobs.length === 0) return undefined;
    return matchedAllJobs.filter((j: any) =>
      j.source !== 'careers' && j.sourceCategory !== 'COMPANY_CAREER'
    );
  }, [skillMatchActive, matchedAllJobs]);

  const toggleJobType = (type: string) => {
    const isAdding = !selectedJobTypes.includes(type);
    setSelectedJobTypes(prev =>
      prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]
    );
    if (isAdding) {
      trackGAEvent('job_filter', { filter_type: 'job_type', filter_value: type });
    }
  };

  const toggleExpLevel = (level: string) => {
    const isAdding = !selectedExpLevels.includes(level);
    setSelectedExpLevels(prev =>
      prev.includes(level) ? prev.filter(l => l !== level) : [...prev, level]
    );
    if (isAdding) {
      trackGAEvent('job_filter', { filter_type: 'experience_level', filter_value: level });
    }
  };

  const addSkill = (skill: string) => {
    const s = skill.toLowerCase();
    if (!selectedSkills.includes(s)) {
      setSelectedSkills(prev => [...prev, s]);
      trackGAEvent('job_filter', { filter_type: 'skills', filter_value: s });
    }
    setSkillSearch('');
  };

  const removeSkill = (skill: string) => {
    setSelectedSkills(prev => prev.filter(s => s !== skill));
  };

  const clearAll = () => {
    trackGAEvent('job_filter', { filter_type: 'clear_all', filter_value: 'true' });
    setSelectedSources([]);
    setSelectedJobTypes([]);
    setSelectedExpLevels([]);
    setDatePosted('');
    setRemoteOnly(false);
    setQueryInput('');
    setActiveQuery('');
    setLocationInput('');
    setActiveLocation('');
    setSortBy('latest');
    setOrder('desc');
    setSkillMatchActive(false);
    setMatching(false);
    setMatchPage(1);
    setMatchedAllJobs([]);
    setStaleRefresh(false);

    sessionStorage.removeItem('gohyred_filter_query');
    try { sessionStorage.removeItem(CAREERS_CACHE_KEY_SESSION); } catch {}
    // Drop cached job results so the reset state refetches fresh data.
    jobsMemoryCache.clear();
    window.history.pushState(null, '', window.location.pathname);

    if (profile && profile.skills && profile.skills.length > 0) {
      setSelectedSkills(profile.skills.map((s: any) => s.name.toLowerCase()));
    } else {
      setSelectedSkills([]);
    }
  };

  const handleSavedToggle = (jobId: string, nowSaved: boolean) => {
    setSavedJobIds(prev => {
      const next = new Set(prev);
      if (nowSaved) next.add(jobId);
      else next.delete(jobId);
      return next;
    });
  };

  const effectiveCareersCount = useMemo(() => {
    if (isLoggedOut) return Math.min(displayedJobs.length, 40);
    const count = skillMatchActive ? displayedJobs.length : totalJobsCount;
    return isRestricted ? Math.min(count, 40) : count;
  }, [isLoggedOut, displayedJobs.length, skillMatchActive, totalJobsCount, isRestricted]);

  // combinedJobsCount = careers count + portal count (replaces /api/jobs/total-count)
  const combinedJobsCount = useMemo(() => {
    return effectiveCareersCount + totalPortalJobsCount;
  }, [effectiveCareersCount, totalPortalJobsCount]);

  const activeSectionCount = activeTab === 'careers'
    ? effectiveCareersCount
    : (isRestricted ? Math.min(totalPortalJobsCount, 40) : totalPortalJobsCount);

  const renderCareersFilterFields = () => (
    <>
      {/* Job Type Checklist */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Job Type</h4>
        <div className="space-y-2.5">
          {JOB_TYPES.map(type => (
            <div key={type.value} className="flex items-center gap-2.5">
              <Checkbox
                id={`type-${type.value}`}
                checked={selectedJobTypes.includes(type.value)}
                onCheckedChange={() => toggleJobType(type.value)}
                className="rounded-lg border-border"
              />
              <Label htmlFor={`type-${type.value}`} className="text-xs font-semibold cursor-pointer">
                {type.label}
              </Label>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* Experience Level Checklist */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Experience Level</h4>
        <div className="space-y-2.5">
          {EXPERIENCE_LEVELS.map(lvl => (
            <div key={lvl.value} className="flex items-center gap-2.5">
              <Checkbox
                id={`lvl-${lvl.value}`}
                checked={selectedExpLevels.includes(lvl.value)}
                onCheckedChange={() => toggleExpLevel(lvl.value)}
                className="rounded-lg border-border"
              />
              <Label htmlFor={`lvl-${lvl.value}`} className="text-xs font-semibold cursor-pointer">
                {lvl.label}
              </Label>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* Remote Toggle */}
      <div className="flex items-center justify-between">
        <div>
          <Label htmlFor="remote-toggle" className="text-xs font-bold cursor-pointer">Remote Only</Label>
          <p className="text-[10px] text-muted-foreground mt-0.5">Show only work-from-home roles</p>
        </div>
        <Checkbox
          id="remote-toggle"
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

      {/* Date Posted */}
      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Date Posted</h4>
        <div className="space-y-2.5">
          {DATE_POSTED.map(item => (
            <div key={item.value} className="flex items-center gap-2.5">
              <input
                type="radio"
                id={`date-${item.value}`}
                name="datePosted"
                checked={datePosted === item.value}
                onChange={() => {
                  setDatePosted(item.value);
                  trackGAEvent('job_filter', { filter_type: 'date_posted', filter_value: item.value });
                }}
                className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
              />
              <Label htmlFor={`date-${item.value}`} className="text-xs font-semibold cursor-pointer">
                {item.label}
              </Label>
            </div>
          ))}
          <div className="flex items-center gap-2.5">
            <input
              type="radio"
              id="date-all"
              name="datePosted"
              checked={datePosted === ''}
              onChange={() => {
                setDatePosted('');
                trackGAEvent('job_filter', { filter_type: 'date_posted', filter_value: 'any_time' });
              }}
              className="w-3.5 h-3.5 text-primary border-border focus:ring-primary cursor-pointer accent-primary"
            />
            <Label htmlFor="date-all" className="text-xs font-semibold cursor-pointer">
              Any Time
            </Label>
          </div>
        </div>
      </div>

      <Separator />

      {/* Skills Search */}
      <div className="relative space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Filter by Skills</h4>
        <div className="flex gap-1.5 flex-wrap">
          {selectedSkills.map(skill => (
            <Badge key={skill} variant="secondary" className="rounded-full pl-2 pr-1.5 py-0.5 gap-1 capitalize text-xs">
              {skill}
              <button onClick={() => removeSkill(skill)} className="touch-auto">
                <X className="w-3 h-3 text-muted-foreground hover:text-foreground" />
              </button>
            </Badge>
          ))}
        </div>
        <AutocompleteInput
          value={skillSearch}
          onChange={(e) => setSkillSearch(e.target.value)}
          dataSource="skills"
          onSelect={(skill) => addSkill(skill)}
          placeholder="Type skill (e.g. React)..."
          className="rounded-xl bg-muted/40 text-xs border-border/80"
        />
      </div>
    </>
  );

  return (
    <>
      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5"
      >
        {/* Back Button */}
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push('/dashboard')}
            className="h-8 px-2.5 rounded-xl text-xs gap-1.5 text-muted-foreground hover:text-foreground hover:bg-accent -ml-2 transition-all touch-auto"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </Button>
        </div>

        {/* Search Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold mb-1" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
              Find Your Next Role
            </h1>
            <p className="text-muted-foreground text-sm" suppressHydrationWarning>
              {!canShowJobs && !profileLoading
                ? 'Upload your resume to see matched jobs'
                : combinedJobsCount > 0
                  ? `${combinedJobsCount.toLocaleString()} jobs across all sources`
                  : profileLoading || loading
                    ? 'Searching opportunities...'
                    : `${combinedJobsCount.toLocaleString()} jobs across all sources`
              }
            </p>
          </div>

          <div className="flex flex-col items-end gap-1.5">

            <Button
              onClick={handleAISearch}
              disabled={loading || !user || matching}
              className="gradient-brand text-white border-0 rounded-xl h-10 px-5 font-semibold hover:opacity-90 shadow-md glow-sm flex items-center btn-press"
            >
              {matching ? (
                <Loader2 className="w-4.5 h-4.5 mr-2 animate-spin" />
              ) : (
                <Target className="w-4.5 h-4.5 mr-2" />
              )}
              {matching ? 'Matching...' : 'Match My Skills'}
            </Button>
            {skillWarning && (
              <p className="text-red-500 text-xs font-semibold mt-1">
                Please <Link href="/resume" className="underline font-bold hover:text-red-600 transition-colors">add your skills</Link> in the resume section first!
              </p>
            )}
          </div>
        </div>

        {/* Search Bar */}
        <div className="glass bg-white/90 dark:bg-black/60 backdrop-blur-3xl rounded-2xl p-2.5 border border-white/20 dark:border-white/8 shadow-sm relative z-30">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex items-center gap-2.5 flex-1 px-3">
              <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <Input
                value={queryInput}
                onChange={(e) => handleSearchInput(e.target.value)}
                onKeyDown={(e) => !isLoggedOut && e.key === 'Enter' && handleManualSearch()}
                disabled={isLoggedOut}
                placeholder={isLoggedOut ? "Sign in to search roles or companies..." : "Role, title, or company..."}
                className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              />
            </div>
            <div className="hidden sm:block w-px bg-border/60 my-2" />
            <div className="flex items-center gap-2.5 flex-1 px-3">
              <MapPin className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <Input
                value={locationInput}
                onChange={(e) => !isLoggedOut && setLocationInput(e.target.value)}
                onKeyDown={(e) => !isLoggedOut && e.key === 'Enter' && handleManualSearch()}
                disabled={isLoggedOut}
                placeholder={isLoggedOut ? "Sign in to search locations..." : "City, country or remote..."}
                className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              />
              <Button onClick={() => !isLoggedOut && handleManualSearch()} size="sm" disabled={isLoggedOut || isManualSearching} className="rounded-xl ml-2 gradient-brand text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed">
                {isManualSearching ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                {isManualSearching ? 'Searching...' : 'Search'}
              </Button>
              {(queryInput || locationInput || activeQuery || activeLocation) && (
                <Button
                  onClick={() => {
                    setQueryInput('');
                    setLocationInput('');
                    setActiveQuery('');
                    setActiveLocation('');
                    setCurrentPage(1);
                    handleFilterChange(1, '', '');
                  }}
                  size="icon"
                  variant="ghost"
                  className="rounded-full h-8 w-8 ml-1 shrink-0 bg-muted/50 hover:bg-muted/80 hover:text-foreground transition-colors"
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>





        {/* ─── Tab Switcher ─────────────────────────────────────────────────── */}
        <div className="relative flex items-center justify-center">
          {/* Background pill track */}
          <div className="relative flex items-center gap-1 p-1 rounded-2xl bg-card/60 border border-border/70 backdrop-blur-md shadow-sm">

            {/* Careers Tab */}
            <button
              id="tab-company-careers"
              onClick={() => {
                // Restore careers data from cache before switching tabs.
                // This prevents the skeleton flash when returning to careers.
                const q = buildCurrentCareersQuery();
                const cacheKey = JOBS_CACHE_PREFIX + normalizeJobsQueryString(q);
                const cached = jobsMemoryCache.get(cacheKey);
                const cacheIsValid = cached && (Date.now() - cached.timestamp) < JOBS_CACHE_TTL;
                if (cacheIsValid) {
                  // Fresh cache → restore immediately, no skeleton, no fetch
                  setJobs(cached!.jobs || []);
                  setTotalJobsCount(cached!.total || 0);
                  setTotalPages(cached!.totalPages || 1);
                  setCurrentPage(parseInt(new URLSearchParams(q).get('page') || '1', 10));
                  setLoading(false);
                  setFilterLoading(false);
                  setStaleRefresh(false);
                } else if (cached) {
                  // Stale cache → show stale data + refresh indicator
                  setJobs(cached.jobs || []);
                  setTotalJobsCount(cached.total || 0);
                  setTotalPages(cached.totalPages || 1);
                  setCurrentPage(parseInt(new URLSearchParams(q).get('page') || '1', 10));
                  setLoading(false);
                  setFilterLoading(false);
                  setStaleRefresh(true);
                  // Trigger background refresh without touching UI state
                  fetchFilteredJobs(q, false, true);
                } else {
                  // No cache → fetch fresh data
                  setFilterLoading(true);
                  fetchFilteredJobs(q, false);
                }
                setActiveTab('careers');
              }}
              className={cn(
                'relative flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                activeTab === 'careers'
                  ? 'text-white shadow-lg'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              )}
            >
              {/* Active background */}
              {activeTab === 'careers' && (
                <motion.div
                  layoutId="tab-active-bg"
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 shadow-[0_4px_14px_rgba(16,185,129,0.35)]"
                  initial={false}
                  transition={{ type: 'spring', stiffness: 400, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Building2 className="w-4 h-4" />
                Company Careers
              </span>
            </button>

            {/* Portals Tab */}
            <button
              id="tab-job-portals"
              onClick={() => {
                setActiveTab('portals');
                setFilterLoading(false);
                setStaleRefresh(false);
              }}
              className={cn(
                'relative flex items-center gap-2.5 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                activeTab === 'portals'
                  ? 'text-white shadow-lg'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
              )}
            >
              {activeTab === 'portals' && (
                <motion.div
                  layoutId="tab-active-bg"
                  className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 shadow-[0_4px_14px_rgba(99,102,241,0.35)]"
                  initial={false}
                  transition={{ type: 'spring', stiffness: 400, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-2">
                <Globe className="w-4 h-4" />
                Job Portals
              </span>
            </button>
          </div>

          {/* Decorative divider lines */}
          <div className="hidden sm:block absolute left-0 right-0 top-1/2 -z-10 h-px bg-gradient-to-r from-transparent via-border/60 to-transparent" />
        </div>

        {/* ─── Company Careers Tab Content ──────────────────────────────────── */}
        {activeTab === 'careers' && (
          <AnimatePresence mode="wait">
            <motion.div
              key="careers-tab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
                {/* 1. Left Filtering Sidebar (Desktop Only) */}
                <aside className={cn(
                  "hidden lg:block lg:col-span-1 space-y-6 card-premium p-5",
                  filtersCollapsed && "lg:hidden"
                )}>
                  {renderCareersFilterFields()}
                  <Button onClick={clearAll} variant="outline" className="w-full rounded-xl text-xs h-9">
                    Reset All Filters
                  </Button>
                </aside>

                {/* Mobile Filter Overlay (Portal to document.body) */}
                {mounted && mobileFilters && createPortal(
                  <div className="fixed inset-0 z-[9999] bg-background flex flex-col animate-in fade-in-0 slide-in-from-bottom-3 duration-200 lg:hidden">
                    {/* Mobile Header (Sticky at top) */}
                    <div className="sticky top-0 z-20 flex items-center justify-between px-5 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] border-b border-border/80 bg-background/95 backdrop-blur-md">
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-base text-foreground">Filters</h3>
                        {careersActiveFilterCount > 0 && (
                          <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-primary/10 text-primary">
                            {careersActiveFilterCount}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {careersActiveFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={clearAll}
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
                      {renderCareersFilterFields()}
                    </div>

                    {/* Mobile Sticky Footer */}
                    <div className="sticky bottom-0 z-20 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-border/80 bg-background/95 backdrop-blur-md flex items-center gap-3">
                      <Button
                        onClick={clearAll}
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

                {/* 2. Right Job Cards feed */}
                <div className={cn("space-y-4", filtersCollapsed ? "lg:col-span-4" : "lg:col-span-3")}>

                  {/* Header and Toolbar */}
                  <div className="flex items-center justify-between bg-card/60 backdrop-blur-md p-3 rounded-2xl border border-border/85 shadow-sm">

                    {/* Mobile Filter toggle button */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMobileFilters(true)}
                      className="lg:hidden rounded-xl gap-1.5 h-9 text-xs relative"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      <span>Filters</span>
                      {careersActiveFilterCount > 0 && (
                        <span className="ml-0.5 px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-primary text-primary-foreground">
                          {careersActiveFilterCount}
                        </span>
                      )}
                    </Button>

                    {/* Desktop Filter toggle button */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setFiltersCollapsed(!filtersCollapsed)}
                      className="hidden lg:flex rounded-xl gap-1.5 h-9 text-xs"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      {filtersCollapsed ? 'Show Filters' : 'Hide Filters'}
                    </Button>

                    <div className="flex-1 flex justify-center px-2 sm:px-6 overflow-hidden">
                      <p className="text-[11px] sm:text-xs text-muted-foreground font-semibold text-center truncate">
                        {profileLoading || loading ? (
                          'Searching opportunities...'
                        ) : (
                          <>
                            <strong className="text-foreground text-xs sm:text-sm">{effectiveCareersCount.toLocaleString()}</strong> jobs
                          </>
                        )}
                      </p>
                    </div>

                    <div className="flex items-center gap-3.5">
                      {/* Sorting dropdown */}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" size="sm" className="rounded-xl border-border h-9 font-medium gap-1 text-xs select-none hover:bg-accent touch-auto">
                            Sort: {sortBy === 'oldest' ? 'Oldest Posted' : sortBy === 'relevance' ? 'Best Match' : 'Latest Posted'}
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 p-1.5 rounded-xl">
                          <DropdownMenuCheckboxItem
                            checked={sortBy === 'relevance'}
                            onCheckedChange={() => {
                              setSortBy('relevance');
                              setOrder('desc');
                            }}
                            className="rounded-lg text-xs cursor-pointer"
                          >
                            Best Match (Relevance)
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuCheckboxItem
                            checked={sortBy === 'latest'}
                            onCheckedChange={() => {
                              setSortBy('latest');
                              setOrder('desc');
                            }}
                            className="rounded-lg text-xs cursor-pointer"
                          >
                            Latest Posted
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuCheckboxItem
                            checked={sortBy === 'oldest'}
                            onCheckedChange={() => {
                              setSortBy('oldest');
                              setOrder('asc');
                            }}
                            className="rounded-lg text-xs cursor-pointer"
                          >
                            Oldest Posted
                          </DropdownMenuCheckboxItem>
                        </DropdownMenuContent>
                      </DropdownMenu>

                      {/* Grid/List View switcher */}
                      <div className="hidden sm:flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn('rounded-xl w-8 h-8', viewMode === 'grid' && 'bg-accent')}
                          onClick={() => setViewMode('grid')}
                        >
                          <LayoutGrid className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className={cn('rounded-xl w-8 h-8', viewMode === 'list' && 'bg-accent')}
                          onClick={() => setViewMode('list')}
                        >
                          <List className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  {/* Main Jobs Listing with Error Boundary */}
                  <JobsErrorBoundary
                    fallback={
                      <div className="col-span-full flex flex-col items-center justify-center py-10 bg-destructive/10 text-destructive rounded-2xl border border-destructive/20 p-8 space-y-4">
                        <p className="font-semibold text-sm">Something went wrong loading jobs.</p>
                        <Button size="sm" variant="outline" onClick={() => window.location.reload()} className="rounded-xl text-xs h-9">
                          Retry
                        </Button>
                      </div>
                    }
                  >
                    <div className={cn('grid gap-4', viewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1')}>
                      {(profileLoading || loading || (filterLoading && !staleRefresh)) ? (
                        Array.from({ length: 6 }).map((_, i) => (
                          <div key={i} className="card-premium p-6 rounded-2xl space-y-4 animate-pulse border border-border/40">
                            <div className="flex items-center gap-3">
                              <div className="w-12 h-12 rounded-xl bg-muted/60" />
                              <div className="space-y-2 flex-1">
                                <div className="h-4 w-3/4 rounded bg-muted/60" />
                                <div className="h-3 w-1/2 rounded bg-muted/60" />
                              </div>
                            </div>
                            <div className="h-12 w-full rounded-xl bg-muted/40" />
                            <div className="flex gap-2 pt-2">
                              <div className="h-6 w-16 rounded-lg bg-muted/60" />
                              <div className="h-6 w-16 rounded-lg bg-muted/60" />
                            </div>
                          </div>
                        ))
                      ) : isSearching && !matching ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-20 text-center space-y-4">
                          <Loader2 className="w-10 h-10 text-primary animate-spin" />
                          <p className="text-muted-foreground text-xs font-medium">Loading jobs...</p>
                        </div>
                      ) : matching ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-20 text-center space-y-4">
                          <div className="relative">
                            <div className="w-20 h-20 rounded-3xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 flex items-center justify-center">
                              <Loader2 className="w-10 h-10 text-primary animate-spin" />
                            </div>
                            <div className="absolute -inset-4 rounded-full border-2 border-primary/20 animate-ping" style={{ animationDuration: '1.5s' }} />
                          </div>
                          <div className="space-y-1">
                            <h3 className="font-bold text-lg text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
                              Analyzing your skills...
                            </h3>
                          </div>
                        </div>
                      ) : (!canShowJobs && activeTab === 'careers') || skillWarning ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-16 text-center bg-card/40 border border-dashed border-red-500/30 rounded-3xl p-8 space-y-4">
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
                        </div>
                      ) : apiError ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-20 text-center bg-card/10 border border-dashed border-red-500/20 rounded-3xl p-8 space-y-4">
                          <div className="w-16 h-16 rounded-2xl bg-red-500/10 flex items-center justify-center mb-2">
                            <AlertTriangle className="w-8 h-8 text-red-500" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="font-semibold text-base">Jobs are temporarily unavailable</h3>
                            <p className="text-muted-foreground text-xs max-w-xs mx-auto">{apiError}</p>
                          </div>
                          <Button onClick={() => { setApiError(null); handleFilterChange(currentPage); }} variant="outline" className="rounded-xl text-xs h-9 gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5" /> Retry
                          </Button>
                        </div>
                      ) : displayedJobs.length === 0 ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-20 text-center bg-card/10 border border-dashed border-border/80 rounded-3xl p-8 space-y-4">
                          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-2">
                            <Activity className="w-8 h-8 text-muted-foreground" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="font-semibold text-base">No jobs found</h3>
                            <p className="text-muted-foreground text-xs max-w-xs mx-auto">
                              {activeQuery && activeLocation
                                ? `No jobs currently match “${activeQuery}” in ${activeLocation}. Try adjusting the role, location, or filters.`
                                : activeQuery
                                  ? `No jobs found for “${activeQuery}”. Try a related job title or broaden your search.`
                                  : activeLocation
                                    ? `No jobs are currently available for ${activeLocation}. Try another nearby location or expand your search area.`
                                    : 'No aggregate jobs match your criteria. Try adjusting filters or clearing them.'}
                            </p>
                          </div>
                          <Button onClick={clearAll} variant="outline" className="rounded-xl">Clear All Filters</Button>
                        </div>
                      ) : (
                        <>
                          {/* Stale-while-revalidate: subtle refresh indicator above cached jobs */}
                          {staleRefresh && (
                            <div className="col-span-full flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Refreshing...</span>
                            </div>
                          )}
                          {displayedJobsSlice.map((job: any, i: number) => (
                            <React.Fragment key={job._id}>
                              <JobCard
                                job={job}
                                index={i}
                                userId={user?._id}
                                initialIsSaved={savedJobIds.has(job._id)}
                                initialIsApplied={appliedJobIds.has(job._id)}
                                onSavedToggle={handleSavedToggle}
                                onLimitReached={handleLimitReached}
                              />
                              {i === 4 && displayedJobsSlice.length > 5 && (
                                <div className="w-full">
                                  <RotatingAdCard ads={activeAds} placement="jobs" />
                                </div>
                              )}
                              {i === 10 && displayedJobsSlice.length > 15 && (
                                <div className="w-full">
                                  <RotatingAdCard ads={activeAds} placement="jobs" />
                                </div>
                              )}
                            </React.Fragment>
                          ))}
                        </>
                      )}
                    </div>
                  </JobsErrorBoundary>

                  {/* Pagination — client-side when matching, server-side otherwise */}
                  {activeTab === 'careers' && !loading && !skillWarning && canShowJobs && displayedJobs.length > 0 && (
                    skillMatchActive ? (
                      matchedTotalPages > 1 && (
                        <div className="flex items-center justify-center gap-2 pt-4">
                          <Button variant="outline" size="sm" className="rounded-xl text-xs" disabled={matchPage <= 1} onClick={() => { setMatchPage(p => Math.max(1, p - 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                            Prev
                          </Button>
                          <span className="text-xs text-muted-foreground font-semibold">Page {matchPage} of {matchedTotalPages}</span>
                          <Button variant="outline" size="sm" className="rounded-xl text-xs" disabled={matchPage >= matchedTotalPages} onClick={() => { setMatchPage(p => Math.min(matchedTotalPages, p + 1)); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                            Next
                          </Button>
                        </div>
                      )
                    ) : (
                      <CompanyCareersPagination
                        currentPage={currentPage}
                        totalPages={isLoggedOut ? Math.max(1, Math.ceil(displayedJobs.length / 20)) : (isRestricted ? Math.min(totalPages, 2) : totalPages)}
                        totalJobs={effectiveCareersCount}
                        limit={20}
                        isLoading={isSearching}
                        onPageChange={handlePageChange}
                      />
                    )
                  )}
                </div>

              </div>
            </motion.div>
          </AnimatePresence>
        )} {/* end careers tab */}

        {/* ─── Job Portals Tab Content ──────────────────────────────────────── */}
        {activeTab === 'portals' && (
          <AnimatePresence mode="wait">
            <motion.div
              key="portals-tab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <JobPortalsSection
                keyword={queryInput}
                locationInput={locationInput}
                profileSkills={profile?.skills?.map((s) => typeof s === 'string' ? s : s.name) || []}
                hasResume={hasResume}
                isLoggedOut={isLoggedOut}
                mobileFilters={mobileFilters}
                setMobileFilters={setMobileFilters}
                filtersCollapsed={filtersCollapsed}
                setFiltersCollapsed={setFiltersCollapsed}
                viewMode={viewMode}
                setViewMode={setViewMode}
                combinedJobsCount={combinedJobsCount}
                initialUser={user}
                initialSavedJobIds={savedJobIds}
                skillMatchActive={skillMatchActive}
                userSkills={profile?.skills?.map((s: any) => (typeof s === 'string' ? s : s.name).toLowerCase()) || []}
                matchedPortalJobs={matchedPortalJobs}
                onClearSkillMatch={() => setSkillMatchActive(false)}
                onLimitReached={handleLimitReached}
              />
            </motion.div>
          </AnimatePresence>
        )}



      </motion.main>

      {/* Feature Temporarily Unavailable Toast */}
      <AnimatePresence>
        {showFeatureUnavailable && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-4 left-4 right-4 sm:bottom-6 sm:left-auto sm:right-6 z-50 max-w-sm mx-auto sm:mx-0 sm:w-full p-4 rounded-2xl glass border border-amber-500/20 shadow-2xl flex items-start gap-3 bg-card/90"
          >
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-500 flex-shrink-0">
              <AlertTriangle className="w-4.5 h-4.5" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">Feature Temporarily Unavailable</h4>
              <p className="text-sm font-semibold text-foreground mt-0.5 break-words">Match My Skills is temporarily unavailable while we're making improvements. Please check back soon.</p>
              <Button
                onClick={() => setShowFeatureUnavailable(false)}
                size="sm"
                className="mt-2 h-7 px-3 text-xs font-semibold rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 border-0"
              >
                Got it
              </Button>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setShowFeatureUnavailable(false)}
              className="w-6 h-6 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors touch-auto flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {showSuccessToast && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-4 left-4 right-4 sm:bottom-6 sm:left-auto sm:right-6 z-50 max-w-sm mx-auto sm:mx-0 sm:w-full p-4 rounded-2xl glass border border-emerald-500/20 shadow-2xl flex items-start gap-3 bg-card/90"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 flex items-center justify-center text-emerald-500 flex-shrink-0">
              <Check className="w-4.5 h-4.5 animate-bounce" />
            </div>
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Skill Match Complete</h4>
              <p className="text-sm font-semibold text-foreground mt-0.5 break-words">{toastMessage}</p>
            </div>
            <button
              type="button"
              aria-label="Close"
              onClick={() => setShowSuccessToast(false)}
              className="w-6 h-6 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors touch-auto flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modals */}
      <UpgradeModal
        open={showUpgradeModal}
        onClose={() => setShowUpgradeModal(false)}
        title={upgradeInfo?.title || "Unlock more with Pro"}
        subtitle={upgradeInfo?.subtitle || "This is a Pro feature. Upgrade to access it."}
        featureName={upgradeInfo?.featureName}
      />

      {/* Pro user limit reached → professional reset card */}
      <AnimatePresence>
        {showProLimitCard && proLimitInfo && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowProLimitCard(false)}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 16 }}
              className="w-full max-w-lg"
              onClick={(e) => e.stopPropagation()}
            >
              <ProLimitReachedCard
                title={proLimitInfo.title}
                description={proLimitInfo.description}
                resetLabel={proLimitInfo.resetLabel}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Resume Prompt Modal */}
      <ResumePromptModal open={showResumeModal} onOpenChange={setShowResumeModal} />

      {/* Quick Questions Feedback */}
      <QuickQuestionsCard page="jobs" />



    </>
  );
}
