'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
  Search, SlidersHorizontal, X, MapPin,
  Target,
  AlertTriangle, Check,
  Building2, Globe,
  ArrowRight, ArrowLeft, Upload, FileText, Loader2, RefreshCw, SearchX
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AutocompleteInput } from '@/components/ui/autocomplete';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
} from '@/components/ui/dropdown-menu';
import JobCard from '@/components/job-card';
import { CompanyCareersPagination } from '@/components/company-careers-pagination';
import NumberedPagination from '@/components/jobs/numbered-pagination';
import JobsResultsColumn from '@/components/jobs/jobs-results-column';
import JobPortalsSection from '@/components/job-portals-section';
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
import FindJobsPromotionCard, { FindJobsPromotion } from '@/components/advertising/find-jobs-promotion-card';
import FindJobsPromotionPlaceholder from '@/components/advertising/find-jobs-promotion-placeholder';
import AdRequestForm from '@/components/advertising/ad-request-form';
import { FIND_JOBS_SUBHEADING } from '@/lib/ui-constants';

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
type CachedJobsData = { jobs: DbJob[]; total: number; totalPages: number; hasNext?: boolean; nextCursor?: string | null; cursorStack?: (string | null)[]; timestamp: number; serverVersion?: string; sourceVersion?: string };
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
  // Strip the keyset cursor: the client memory cache keys by logical page, so
  // re-walking to the same page within the TTL restores the same entry.
  p.delete('cursor');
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
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [findJobsAds, setFindJobsAds] = useState<(FindJobsPromotion | null)[]>([]);
  const [adRequestFormOpen, setAdRequestFormOpen] = useState(false);
  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  // Keyset pagination (audit): API returns hasNext/nextCursor instead of a
  // total; the 21st row only signals whether a next page exists.
  const [hasCareersNext, setHasCareersNext] = useState(false);
  // Per-page keyset cursors: stack[i] = cursor to send when fetching page i+1
  // (null = first page). The API has no OFFSET support, so page 2+ MUST carry
  // the cursor captured from the previous page's response.
  const careersCursorStackRef = useRef<(string | null)[]>([null]);

  // Input states
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [activeLocation, setActiveLocation] = useState('');
  const [skillSearch, setSkillSearch] = useState('');

  // Layout states
  const [mobileFilters, setMobileFilters] = useState(false);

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
  // Job Portals is the primary/default experience; Company Careers is second.
  const [activeTab, setActiveTab] = useState<'careers' | 'portals'>('portals');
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

  // PERFORMANCE (db/api efficiency audit): the mount-time portal count fetch
  // was removed. The "jobs across all sources" header is now the static
  // JOB_COVERAGE_LABEL — it must never trigger an API/DB round-trip.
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

  // AbortController to cancel stale in-flight requests when a newer one starts
  const abortControllerRef = useRef<AbortController | null>(null);

  // 2. Fetch jobs — serve from the in-memory cache when possible.
  //    The cache survives client-side navigation (component remount) but is
  //    cleared on browser refresh / tab close, so returning to this page does
  //    NOT hit the API again, while a hard refresh always refetches.
  const fetchFilteredJobs = async (searchParamsString: string, isManual = false, backgroundRefresh = false) => {
    __ccLog('FETCH called | query:', searchParamsString, '| manual:', isManual, '| bg:', backgroundRefresh);
    // Keyset continuation (audit): a page>1 request WITHOUT a cursor cannot be
    // served — the API has no OFFSET. Deep links / restored sessions restart
    // the walk at page 1 so displayed rows always match the page label.
    {
      const pre = new URLSearchParams(searchParamsString);
      const prePage = parseInt(pre.get('page') || '1', 10);
      if (prePage > 1 && !pre.get('cursor')) {
        pre.set('page', '1');
        pre.delete('cursor');
        searchParamsString = pre.toString();
      }
    }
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
    // Keyset continuation: the cursor (if any) rides inside searchParamsString
    // and is passed through to the API unchanged. See handleFilterChange for
    // where it is attached.
    const normalizedQuery = normalizeJobsQueryString(searchParamsString);
    const cacheKey = JOBS_CACHE_PREFIX + normalizedQuery;

    // 1) Cache hit within TTL → restore the previous results instantly, no API call.
    const cached = jobsMemoryCache.get(cacheKey);
    const cacheIsValid = cached && (Date.now() - cached.timestamp) < JOBS_CACHE_TTL;
    __ccLog('FETCH key:', cacheKey, '| hit:', !!cached, '| valid:', cacheIsValid, '| age:', cached ? Date.now() - cached.timestamp : 'N/A', '| ttl:', JOBS_CACHE_TTL);
    if (cacheIsValid) {
      __ccLog('FETCH → fresh cache hit, restoring', cached!.jobs?.length, 'jobs, returning early');
      // Restore the keyset cursor walk so further pagination continues from
      // the right rows (the cache key itself is cursor-stripped).
      if (cached!.cursorStack) careersCursorStackRef.current = [...cached!.cursorStack];
      setJobs(cached!.jobs || []);
      setTotalJobsCount(cached!.total || 0);
      setTotalPages(cached!.totalPages || 1);
      setHasCareersNext(cached.hasNext ?? false);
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
          },              results_count: cached!.jobs?.length || 0,
            });
          }
          return;
        }
    // Expired cache → stale-while-revalidate: keep stale jobs visible,
    // set staleRefresh for a subtle refresh indicator instead of a full skeleton.
    if (cached) {
      if (cached.cursorStack) careersCursorStackRef.current = [...cached.cursorStack];
      setJobs(cached.jobs || []);
      setTotalJobsCount(cached.total || 0);
      setTotalPages(cached.totalPages || 1);
      setHasCareersNext(cached.hasNext ?? false);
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
        setHasCareersNext(settled.hasNext ?? false);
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
          setTotalJobsCount(data.total || fetchedJobs.length || 0);
          setTotalPages(data.totalPages || 1);
          setHasCareersNext(Boolean(data.hasNext));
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
              results_count: data.data?.length || 0,
            });
          }

          if (data.data && data.data.length > 0) {
            const respVersion = res.headers.get('X-Jobs-Version') || undefined;
            const respSourceVersion = res.headers.get('X-Jobs-Source-Version') || undefined;
            if (respVersion) lastKnownServerVersion = respVersion;
            if (respSourceVersion) lastKnownSourceVersion = respSourceVersion;
            // Remember where this page sits in the keyset walk so "Next"/
            // "Previous" can continue from the right row (no OFFSET exists).
            careersCursorStackRef.current[requestedPage - 1] = parsedParams.get('cursor');
            careersCursorStackRef.current[requestedPage] = data.nextCursor ?? null;
            jobsMemoryCache.set(cacheKey, {
              jobs: data.data,
              total: data.total || 0,
              totalPages: data.totalPages || 1,
              hasNext: Boolean(data.hasNext),
              nextCursor: data.nextCursor ?? null,
              cursorStack: [...careersCursorStackRef.current],
              timestamp: Date.now(),
              serverVersion: respVersion,
              sourceVersion: respSourceVersion,
            });
            // Persist the Careers cache key + keyset metadata so a remount can
            // restore instantly — even across a FULL PAGE RELOAD (module-scope
            // map is empty then) — without re-fetching an unchanged page.
            // hasNext/nextCursor/cursorStack must survive so the pagination bar
            // and the keyset walk stay correct when restoring from session.
            if (normalizedQuery.includes('sourceCategory=COMPANY_CAREER')) {
              try {
                sessionStorage.setItem(CAREERS_CACHE_KEY_SESSION, cacheKey);
                sessionStorage.setItem('gohyred_initial_careers_jobs', JSON.stringify(data.data.slice(0, 10)));
                sessionStorage.setItem('gohyred_careers_total', String(data.total || 0));
                sessionStorage.setItem('gohyred_careers_hasNext', String(Boolean(data.hasNext)));
                sessionStorage.setItem('gohyred_careers_nextCursor', data.nextCursor ?? '');
                sessionStorage.setItem('gohyred_careers_cursorStack', JSON.stringify(careersCursorStackRef.current));
                sessionStorage.setItem('gohyred_careers_timestamp', String(Date.now()));
              } catch {}
              __ccLog('STORE key:', cacheKey, '| jobs:', data.data?.length, '| total:', data.total, '| hasNext:', Boolean(data.hasNext), '| ts:', Date.now());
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
          fetchFilteredJobs('source=careers&sourceCategory=COMPANY_CAREER&sortBy=postedAt&order=desc&page=1&limit=10', false);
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
        if (initialDatePosted) setDatePosted(initialDatePosted);
        if (params.get('page')) setCurrentPage(initialPage);
        if (params.get('source')) setSelectedSources(initialSources);
        if (params.get('jobType')) setSelectedJobTypes(initialJobTypes);
        if (params.get('experienceLevel')) setSelectedExpLevels(initialExpLevels);
        if (initialSkills.length > 0) setSelectedSkills(initialSkills);

        // 2. Build canonical Careers query string with STRICT COMPANY_CAREER category
        // This ensures the initial fetch and in-memory cache key exactly match the
  // query handleFilterChange() builds
        const canonicalCareersParams = new URLSearchParams();
        if (initialQ) canonicalCareersParams.set('q', initialQ);
        if (initialLoc) canonicalCareersParams.set('location', initialLoc);
        if (initialRemote) canonicalCareersParams.set('remote', 'true');
        canonicalCareersParams.set('sortBy', 'latest');
        canonicalCareersParams.set('order', 'desc');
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
        canonicalCareersParams.set('limit', isLoggedOut ? '40' : '10');
        const canonicalCareersQuery = canonicalCareersParams.toString();
        const canonicalCareersCacheKey = JOBS_CACHE_PREFIX + normalizeJobsQueryString(canonicalCareersQuery);

        // ── EARLY CAREERS CACHE CHECK (no skeleton, no fetch) ────────────
        // Before starting any fetch pipeline, probe the module-scope cache
        // using the canonical key or persisted key. This eliminates the skeleton flash
        // and eliminates redundant API egress.
        let careersCacheRestoredFresh = false;
        let careersCacheRestoredStale = false;
        const storedCareersKey = (() => { try { return sessionStorage.getItem(CAREERS_CACHE_KEY_SESSION); } catch { return null; } })();
        let cached = jobsMemoryCache.get(canonicalCareersCacheKey);
        __ccLog('REMOUNT canonicalKey:', canonicalCareersCacheKey, '| mapHit:', !!cached, '| mapSize:', jobsMemoryCache.size);
        // Full-reload remount: the module-scope map is empty (fresh JS context),
        // so an unchanged page-1 would be fetched again needlessly even though
        // we just persisted the identical query + keyset metadata to session.
        // Restore from the session snapshot when it matches the canonical query.
        if (!cached && storedCareersKey === canonicalCareersCacheKey) {
          try {
            const snapJobsRaw = sessionStorage.getItem('gohyred_initial_careers_jobs');
            if (snapJobsRaw) {
              const snapJobs = JSON.parse(snapJobsRaw);
              if (Array.isArray(snapJobs) && snapJobs.length > 0) {
                const hasNextRaw = sessionStorage.getItem('gohyred_careers_hasNext');
                const curStackRaw = sessionStorage.getItem('gohyred_careers_cursorStack');
                cached = {
                  jobs: snapJobs,
                  total: Number(sessionStorage.getItem('gohyred_careers_total') || 0),
                  totalPages: 1,
                  hasNext: hasNextRaw === null ? undefined : hasNextRaw === 'true',
                  nextCursor: sessionStorage.getItem('gohyred_careers_nextCursor') || null,
                  cursorStack: curStackRaw ? JSON.parse(curStackRaw) : [null],
                  timestamp: Number(sessionStorage.getItem('gohyred_careers_timestamp') || 0) || Date.now(),
                };
                __ccLog('REMOUNT → session-restored matching cache entry (module map empty)');
              }
            }
          } catch {}
        }
        if (cached) {
          const age = Date.now() - cached.timestamp;
          __ccLog('REMOUNT cache age:', age, 'ms | ttl:', JOBS_CACHE_TTL, '| fresh:', age < JOBS_CACHE_TTL, '| jobs:', cached.jobs?.length);
          setJobs(cached.jobs || []);
          setTotalJobsCount(cached.total || 0);
          setTotalPages(cached.totalPages || 1);
          setHasCareersNext(cached.hasNext ?? false);
          // Restore the keyset cursor walk so "Next page" after a remount
          // continues after this page's last row (no OFFSET exists).
          careersCursorStackRef.current = cached.cursorStack ? [...cached.cursorStack] : [null];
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

  // Fetch active Find Jobs brand promotions (Position 1 -> FIND_JOBS_1, Position 2 -> FIND_JOBS_2)
  useEffect(() => {
    fetch('/api/advertising/active?placement=jobs')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.data)) {
          const promo1: FindJobsPromotion | null = d.data[0] || null;
          let promo2: FindJobsPromotion | null = d.data[1] || null;

          // Strictly deduplicate by company/brand name to ensure different brands
          if (promo1 && promo2) {
            const brand1 = (promo1.companyName || '').trim().toLowerCase();
            const brand2 = (promo2.companyName || '').trim().toLowerCase();
            if (brand1 && brand1 === brand2) {
              promo2 = null; // Position 2 reverts to Free Slot placeholder
            }
          }

          setFindJobsAds([promo1, promo2]);
        }
      })
      .catch(() => {});
  }, []);
  // 3. Build search params, update browser URL, and trigger fetch
  function handleFilterChange(page = currentPage, qOverride?: string, locOverride?: string, isManual = false) {
    if (isRestricted && page > 2) return;
    const params = new URLSearchParams();

    // A fresh filter/search always starts a new keyset walk — reset cursors.
    if (qOverride !== undefined || locOverride !== undefined) {
      careersCursorStackRef.current = [null];
    }

    const qToUse = qOverride !== undefined ? qOverride : activeQuery;
    const locToUse = locOverride !== undefined ? locOverride : activeLocation;

    if (qToUse) params.set('q', qToUse);
    if (locToUse) params.set('location', locToUse);
    if (remoteOnly) params.set('remote', 'true');

    // Sort controls were removed from the UI; the API ranks search results by
    // relevance automatically when a query is present, recency otherwise.
    params.set('sortBy', 'latest');
    params.set('order', 'desc');

    // STRICT source separation — this page queries ONLY careers jobs (the
    // backend also enforces sourceCategory=COMPANY_CAREER).
    {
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
    params.set('limit', isLoggedOut ? '40' : '10');

    // Keyset continuation (audit): page 2+ carries the cursor captured from
    // the previous page's response. Page 1 always starts a fresh walk — any
    // stale cursor stack is dropped.
    if (page > 1) {
      const continuationCursor = careersCursorStackRef.current[page - 1];
      if (continuationCursor) params.set('cursor', continuationCursor);
    } else {
      careersCursorStackRef.current = [null];
    }

    setSkillWarning(false);

    const newQueryString = params.toString();

    // Cache the filter query in sessionStorage
    sessionStorage.setItem('gohyred_filter_query', newQueryString);

    // Update URL string. The cursor is intentionally NOT put in the URL: it is
    // kept in a ref so refresh/back behaves like a fresh first page.
    const newUrl = newQueryString ? `?${newQueryString}` : window.location.pathname;
    window.history.pushState(null, '', newUrl);

    // Fetch jobs.
    if (isLoggedOut) {
      // Logged-out user: sidebar filters operate strictly client-side within the 40-job preview.
      return;
    }
    fetchFilteredJobs(newQueryString, isManual);
  };

  const handleManualSearch = () => {
    if (isLoggedOut) return;
    setActiveQuery(queryInput);
    setActiveLocation(locationInput);
    setCurrentPage(1);
    setFilterLoading(true);
    handleFilterChange(1, queryInput, locationInput, true); // Pass true to indicate manual search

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
  }, [selectedSources, selectedJobTypes, selectedExpLevels, selectedSkills, datePosted, remoteOnly]);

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
    return matchedAllJobs.filter((j: any) =>
      j.source === 'careers' || j.sourceCategory === 'COMPANY_CAREER'
    );
  }, [isLoggedOut, basePreviewJobs, jobsList, selectedJobTypes, selectedExpLevels, remoteOnly, datePosted, selectedSkills, skillMatchActive, matchedAllJobs]);

  // Client-side pagination for matched results (20 per page)
  const MATCH_PAGE_SIZE = 10;
  const matchedTotalPages = skillMatchActive ? Math.max(1, Math.ceil(displayedJobs.length / MATCH_PAGE_SIZE)) : totalPages;
  const displayedJobsSlice = (skillMatchActive || isLoggedOut)
    ? displayedJobs.slice(((skillMatchActive ? matchPage : currentPage) - 1) * MATCH_PAGE_SIZE, (skillMatchActive ? matchPage : currentPage) * MATCH_PAGE_SIZE)
    : displayedJobs;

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

  // Contextual no-results copy: reflects what the user actually searched for.
  const noResultsTitle = activeQuery && activeLocation
    ? `No active ${activeQuery} jobs in ${activeLocation} right now`
    : activeQuery
      ? `Jobs for this role aren't available right now`
      : activeLocation
        ? `No active jobs in ${activeLocation} right now`
        : 'No jobs match your current filters';

  const noResultsSubtext = activeQuery && activeLocation
    ? `We couldn't find active openings for “${activeQuery}” in ${activeLocation}. Try a broader role, another location, or clear your filters to explore more opportunities.`
    : activeQuery
      ? `We couldn't find active openings matching “${activeQuery}”. Try a broader job title or explore related roles.`
      : activeLocation
        ? 'Try another location or broaden your search to nearby opportunities.'
        : 'Try adjusting or clearing some filters to discover more opportunities.';

  // True when the user has anything active worth clearing (sources count only
  // when a non-default source is selected; ['careers'] is the default set).
  const hasActiveFilters =
    !!activeQuery ||
    !!activeLocation ||
    remoteOnly ||
    !!datePosted ||
    selectedJobTypes.length > 0 ||
    selectedExpLevels.length > 0 ||
    selectedSkills.length > 0 ||
    selectedSources.some((src) => src !== 'careers');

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

  // Authoritative resume + skill derivations shared by the careers and portals tabs
  const profileSkills = profile?.skills?.map((s: any) => (typeof s === 'string' ? s : s.name)) || [];
  const hasResume = Boolean(profile?.resumeUrl || profile?.resumeText || profileSkills.length > 0);

  // Stable query string for the currently selected Company Careers filters —
  // used to restore the in-memory cache when switching back from Job Portals.
  const buildCurrentCareersQuery = useCallback(() => {
    const params = new URLSearchParams();
    if (activeQuery) params.set('q', activeQuery);
    if (activeLocation) params.set('location', activeLocation);
    if (remoteOnly) params.set('remote', 'true');
    params.set('sortBy', 'latest');
    params.set('order', 'desc');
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
    params.set('limit', isLoggedOut ? '40' : '10');
    return params.toString();
  }, [activeQuery, activeLocation, remoteOnly, selectedSources, selectedJobTypes, selectedExpLevels, selectedSkills, datePosted, currentPage, isLoggedOut]);

  // Self-heal: if the careers list rendered (jobs present) but hasCareersNext is
  // false while the current query's cache entry knows there IS a next page (or
  // the entry lacks a keyset truth), the pagination bar is stuck at
  // "Page N — end of results" with a disabled Next. Re-fetch that exact page to
  // reconcile the hasNext flag with server truth. No-ops in healthy flows: the
  // check only triggers on a genuine cached-vs-rendered disagreement and leaves
  // the loop as soon as the refetch stores a consistent entry.
  useEffect(() => {
    if (activeTab !== 'careers') return;
    if (!initialDataLoaded.current) return;
    if (loading || isSearching || isManualSearching || filterLoading) return;
    if (hasCareersNext) return;
    const q = buildCurrentCareersQuery();
    const key = JOBS_CACHE_PREFIX + normalizeJobsQueryString(q);
    const entry = jobsMemoryCache.get(key);
    if (!entry) return;
    const cacheKnowsMore = entry.hasNext !== false;
    if (!cacheKnowsMore) return;
    if (jobsInFlight.has(key)) return;
    __ccLog('HEAL → careers hasNext desync, refetching page', currentPage);
    fetchFilteredJobs(q, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, hasCareersNext, currentPage, loading, isSearching, isManualSearching, filterLoading, buildCurrentCareersQuery]);

  // Memoize matched portal jobs so the portals tab never re-filters each render
  const matchedPortalJobs = useMemo(() => {
    if (!skillMatchActive || matchedAllJobs.length === 0) return undefined;
    return matchedAllJobs.filter((j: any) =>
      j.source !== 'careers' && j.sourceCategory !== 'COMPANY_CAREER'
    );
  }, [skillMatchActive, matchedAllJobs]);

  const renderCareersFilterFields = () => (
    <>
      {/* Job Type Checklist */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Job Type</h4>
        <div className="space-y-2">
          {JOB_TYPES.map(type => (
            <div key={type.value} className="flex items-center gap-2.5">
              <Checkbox
                id={`type-${type.value}`}
                checked={selectedJobTypes.includes(type.value)}
                onCheckedChange={() => toggleJobType(type.value)}
                className="rounded border-border"
              />
              <Label htmlFor={`type-${type.value}`} className="text-xs font-medium cursor-pointer text-foreground/90">
                {type.label}
              </Label>
            </div>
          ))}
        </div>
      </div>

      <Separator />

      {/* Experience Level Checklist */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Experience Level</h4>
        <div className="space-y-2">
          {EXPERIENCE_LEVELS.map(lvl => (
            <div key={lvl.value} className="flex items-center gap-2.5">
              <Checkbox
                id={`lvl-${lvl.value}`}
                checked={selectedExpLevels.includes(lvl.value)}
                onCheckedChange={() => toggleExpLevel(lvl.value)}
                className="rounded border-border"
              />
              <Label htmlFor={`lvl-${lvl.value}`} className="text-xs font-medium cursor-pointer text-foreground/90">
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
          <Label htmlFor="remote-toggle" className="text-xs font-medium cursor-pointer text-foreground/90">Remote Only</Label>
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
          className="rounded border-border"
        />
      </div>

      <Separator />

      {/* Date Posted */}
      <div className="space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Date Posted</h4>
        <div className="space-y-2">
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
              <Label htmlFor={`date-${item.value}`} className="text-xs font-medium cursor-pointer text-foreground/90">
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
            <Label htmlFor="date-all" className="text-xs font-medium cursor-pointer text-foreground/90">
              Any Time
            </Label>
          </div>
        </div>
      </div>

      <Separator />

      {/* Skills Search */}
      <div className="relative space-y-2.5">
        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Filter by Skills</h4>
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
          className="rounded-lg bg-muted/40 text-xs border-border/80"
        />
      </div>
    </>
  );

  return (
    <>
      <motion.main
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1280px] w-full mx-auto space-y-4"
      >
        {/* Back Button */}
        <div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push('/dashboard')}
            className="h-7 px-2 rounded-lg text-xs gap-1.5 text-muted-foreground hover:text-foreground hover:bg-accent -ml-2 transition-all touch-auto"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dashboard
          </Button>
        </div>

        {/* Hero + Match My Skills — compact, typography-first.
            Desktop: full AI card beside the hero. Mobile: slim CTA row
            (Option A) to keep the feed, not the promo, the focus. */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-base sm:text-xl font-bold tracking-tight text-foreground" style={{ fontFamily: 'var(--font-jakarta), Plus Jakarta Sans, sans-serif' }}>
              Find Your Next Opportunity
            </h1>
            <p className="text-xs sm:text-[13px] leading-snug text-muted-foreground" suppressHydrationWarning>
              {FIND_JOBS_SUBHEADING}
            </p>
          </div>

          {/* Mobile: compact premium CTA row */}
          <button
            type="button"
            onClick={handleAISearch}
            disabled={loading || !user || matching}
            className="lg:hidden group flex w-full items-center justify-between rounded-xl border border-primary/20 bg-gradient-to-r from-primary/[0.07] via-card/90 to-primary/[0.04] px-3 h-10 shadow-sm transition-colors hover:border-primary/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-60"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Target className="w-4 h-4 text-primary shrink-0" />
              <span className="text-[13px] font-semibold text-foreground truncate">Match My Skills</span>
            </span>
            {matching ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 text-primary transition-transform group-hover:translate-x-0.5 shrink-0" />
            )}
          </button>
          {skillWarning && (
            <p className="text-red-500 text-[11px] font-semibold lg:hidden">
              Please <Link href="/resume" className="underline font-bold hover:text-red-600 transition-colors">add your skills</Link> in the resume section first!
            </p>
          )}

          {/* Desktop: full premium AI card */}
          <div className="relative hidden lg:block overflow-hidden rounded-xl border border-primary/20 bg-gradient-to-r from-primary/[0.06] via-card/90 to-primary/[0.04] p-2.5 shadow-sm shrink-0 lg:w-[320px]">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg gradient-brand flex items-center justify-center shrink-0 shadow-sm">
                <Target className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-foreground leading-tight">Smarter job search with AI</p>
                <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">Rank roles against your resume skills</p>
              </div>
              <Button
                onClick={handleAISearch}
                disabled={loading || !user || matching}
                className="h-7 px-3 text-xs font-semibold rounded-lg gradient-brand text-white border-0 hover:opacity-90 shadow-sm shrink-0 btn-press"
              >
                {matching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : null}
                {matching ? 'Matching…' : 'Match My Skills'}
              </Button>
            </div>
          </div>
        </div>
        {/* Desktop-only skill warning */}
        {skillWarning && (
          <p className="hidden lg:block text-red-500 text-[11px] font-semibold -mt-2 text-right">
            Please <Link href="/resume" className="underline font-bold hover:text-red-600 transition-colors">add your skills</Link> in the resume section first!
          </p>
        )}

        {/* Search bar — compact premium surface; Search is an inline trailing
            control on mobile (never a full-width row), field+button on desktop. */}
        <div className="bg-card/90 border border-border/80 rounded-xl p-1.5 shadow-sm transition-colors focus-within:border-primary/40 relative z-30">
          <div className="flex flex-col sm:flex-row gap-1">
            <div className="flex items-center gap-2 flex-1 px-3 rounded-lg transition-colors focus-within:bg-accent/40">
              <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <Input
                value={queryInput}
                onChange={(e) => handleSearchInput(e.target.value)}
                onKeyDown={(e) => !isLoggedOut && e.key === 'Enter' && handleManualSearch()}
                disabled={isLoggedOut}
                placeholder={isLoggedOut ? "Sign in to search roles or companies..." : "Role, title, or company..."}
                className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Search job title or company"
              />
              {/* Mobile: compact Search button rides inside the keyword row */}
              <Button
                onClick={() => !isLoggedOut && handleManualSearch()}
                size="sm"
                disabled={isLoggedOut || isManualSearching}
                className="sm:hidden rounded-lg gradient-brand text-white font-semibold text-xs h-7 px-2.5 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isManualSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
              </Button>
            </div>
            <div className="hidden sm:block w-px bg-border/60 my-2" />
            <div className="flex items-center gap-2 flex-1 px-3 rounded-lg transition-colors focus-within:bg-accent/40">
              <MapPin className="w-4 h-4 text-muted-foreground flex-shrink-0" />
              <Input
                value={locationInput}
                onChange={(e) => !isLoggedOut && setLocationInput(e.target.value)}
                onKeyDown={(e) => !isLoggedOut && e.key === 'Enter' && handleManualSearch()}
                disabled={isLoggedOut}
                placeholder={isLoggedOut ? "Sign in to search locations..." : "City, country or remote..."}
                className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm disabled:cursor-not-allowed disabled:opacity-60"
                aria-label="Search by location"
              />
              {/* Desktop: full Search button in the location row */}
              <Button onClick={() => !isLoggedOut && handleManualSearch()} size="sm" disabled={isLoggedOut || isManualSearching} className="hidden sm:inline-flex rounded-lg ml-1 gradient-brand text-white font-semibold text-xs h-8 px-4 disabled:opacity-50 disabled:cursor-not-allowed">
                {isManualSearching ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : null}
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
                  className="rounded-full h-8 w-8 ml-0.5 shrink-0 bg-muted/50 hover:bg-muted/80 hover:text-foreground transition-colors max-sm:hidden"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* ─── Tab Switcher — compact segmented control, Job Portals default ── */}
        <div className="relative flex items-center justify-center">
          <div className="relative flex items-center gap-0.5 p-0.5 rounded-xl bg-muted/50 border border-border/60" role="tablist" aria-label="Job source">

            {/* Portals Tab (primary/default) */}
            <button
              id="tab-job-portals"
              role="tab"
              aria-selected={activeTab === 'portals'}
              onClick={() => {
                setActiveTab('portals');
                setFilterLoading(false);
                setStaleRefresh(false);
              }}
              className={cn(
                'relative flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[13px] font-semibold transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                activeTab === 'portals'
                  ? 'text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {activeTab === 'portals' && (
                <motion.div
                  layoutId="tab-active-bg"
                  className="absolute inset-0 rounded-lg bg-gradient-to-r from-indigo-600 to-purple-600"
                  initial={false}
                  transition={{ type: 'spring', stiffness: 400, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                Job Portals
              </span>
            </button>

            {/* Careers Tab */}
            <button
              id="tab-company-careers"
              role="tab"
              aria-selected={activeTab === 'careers'}
              onClick={() => {
                // Restore careers data from cache before switching tabs.
                // This prevents the skeleton flash when returning to careers.
                const q = buildCurrentCareersQuery();
                const cacheKey = JOBS_CACHE_PREFIX + normalizeJobsQueryString(q);
                const cached = jobsMemoryCache.get(cacheKey);
                const cacheIsValid = cached && (Date.now() - cached.timestamp) < JOBS_CACHE_TTL;
                if (cacheIsValid) {
                  // Fresh cache → restore immediately, no skeleton, no fetch.
                  // Restore the keyset walk (cursorStack) and the hasNext flag
                  // so the pagination bar matches the JSON data being shown.
                  if (cached!.cursorStack) careersCursorStackRef.current = [...cached!.cursorStack];
                  setJobs(cached!.jobs || []);
                  setTotalJobsCount(cached!.total || 0);
                  setTotalPages(cached!.totalPages || 1);
                  setHasCareersNext(cached.hasNext ?? false);
                  setCurrentPage(parseInt(new URLSearchParams(q).get('page') || '1', 10));
                  setLoading(false);
                  setFilterLoading(false);
                  setStaleRefresh(false);
                } else if (cached) {
                  // Stale cache → show stale data + refresh indicator
                  if (cached.cursorStack) careersCursorStackRef.current = [...cached.cursorStack];
                  setJobs(cached.jobs || []);
                  setTotalJobsCount(cached.total || 0);
                  setTotalPages(cached.totalPages || 1);
                  setHasCareersNext(cached.hasNext ?? false);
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
                'relative flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[13px] font-semibold transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                activeTab === 'careers'
                  ? 'text-white shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {activeTab === 'careers' && (
                <motion.div
                  layoutId="tab-active-bg"
                  className="absolute inset-0 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-500"
                  initial={false}
                  transition={{ type: 'spring', stiffness: 400, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                Company Careers
              </span>
            </button>
          </div>
        </div>

        {/* Company Careers Tab Content */}
        {activeTab === 'careers' && (
        <AnimatePresence mode="wait">
            <motion.div
              key="careers-tab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <div className={cn("grid grid-cols-1 gap-5 items-start", !filtersCollapsed && "lg:grid-cols-[240px_1fr]")}>
                {/* 1. Left Filtering Sidebar (Desktop Only) — height follows content */}
                <aside className={cn(
                  "hidden lg:block card-premium rounded-xl p-4 space-y-5",
                  filtersCollapsed && "lg:hidden"
                )}>
                  {renderCareersFilterFields()}
                  <Button onClick={clearAll} variant="outline" className="w-full rounded-lg text-xs h-8">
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
                        Show Jobs
                      </Button>
                    </div>
                  </div>,
                  document.body
                )}

                {/* 2. Right Job Cards feed — shared results geometry (identical in both tabs) */}
                <JobsResultsColumn>

                  {/* Toolbar — Filters (mobile) / Show-Hide (desktop) + Clear. */}
                  <div className="flex items-center justify-between gap-2">

                    {/* Mobile Filter toggle button */}
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMobileFilters(true)}
                      className="lg:hidden rounded-lg gap-1.5 h-8 text-xs relative"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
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
                      className="hidden lg:flex rounded-lg gap-1.5 h-8 text-xs"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {filtersCollapsed ? 'Show Filters' : 'Hide Filters'}
                    </Button>


                    <div className="flex items-center gap-2">
                      {hasActiveFilters ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={clearAll}
                          className="rounded-lg border-border h-8 font-medium gap-1 text-xs select-none hover:bg-accent touch-auto"
                        >
                          <X className="w-3.5 h-3.5" />
                          Clear
                        </Button>
                      ) : null}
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
                    <div className='flex flex-col gap-2.5'>
                      {(profileLoading || loading || (filterLoading && !staleRefresh)) ? (
                        Array.from({ length: 8 }).map((_, i) => (
                          <div key={i} className="card-premium rounded-xl p-4 animate-pulse border border-border/40">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-lg bg-muted/60 flex-shrink-0" />
                              <div className="space-y-1.5 flex-1 min-w-0">
                                <div className="h-3.5 w-3/5 rounded bg-muted/60" />
                                <div className="h-3 w-2/5 rounded bg-muted/40" />
                              </div>
                              <div className="h-7 w-16 rounded-lg bg-muted/40" />
                            </div>
                          </div>
                        ))
                      ) : isSearching && !matching ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-16 text-center space-y-4">
                          <Loader2 className="w-10 h-10 text-primary animate-spin" />
                          <p className="text-muted-foreground text-xs font-medium">Loading jobs...</p>
                        </div>
                      ) : matching ? (
                        <div className="col-span-full flex flex-col items-center justify-center py-16 text-center space-y-4">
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
                      ) : skillWarning ? (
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
                        <div className="col-span-full flex flex-col items-center justify-center py-16 text-center bg-card/10 border border-dashed border-red-500/20 rounded-3xl p-8 space-y-4">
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
                        <div className="col-span-full flex flex-col items-center justify-center py-16 text-center bg-card/10 border border-dashed border-border/80 rounded-3xl p-8 space-y-4">
                          <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-2">
                            <SearchX className="w-8 h-8 text-muted-foreground" />
                          </div>
                          <div className="space-y-1">
                            <h3 className="font-semibold text-base">{noResultsTitle}</h3>
                            <p className="text-muted-foreground text-xs max-w-sm mx-auto">{noResultsSubtext}</p>
                          </div>
                          {hasActiveFilters ? (
                            <Button onClick={clearAll} variant="outline" className="rounded-xl h-9 px-4 text-xs font-medium gap-1.5">
                              <X className="w-3.5 h-3.5" /> Clear All Filters
                            </Button>
                          ) : null}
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
                              {/* Position 1: FIND_JOBS_1 (Promo A or Free Slot) — inserted after Job 4 / current position */}
                              {((displayedJobsSlice.length > 4 && i === 3) ||
                                (displayedJobsSlice.length <= 4 && i === displayedJobsSlice.length - 1)) && (
                                findJobsAds[0] ? (
                                  <FindJobsPromotionCard promotion={findJobsAds[0]} index={i + 1} />
                                ) : (
                                  <FindJobsPromotionPlaceholder
                                    onOpenRequestForm={() => setAdRequestFormOpen(true)}
                                    index={i + 1}
                                  />
                                )
                              )}

                              {/* Position 2: FIND_JOBS_2 (Promo B or Free Slot) — inserted after 15th job (i === 14) */}
                              {((displayedJobsSlice.length > 15 && i === 14) ||
                                (displayedJobsSlice.length <= 15 && i === displayedJobsSlice.length - 1)) && (
                                findJobsAds[1] ? (
                                  <FindJobsPromotionCard promotion={findJobsAds[1]} index={i + 2} />
                                ) : (
                                  <FindJobsPromotionPlaceholder
                                    onOpenRequestForm={() => setAdRequestFormOpen(true)}
                                    index={i + 2}
                                  />
                                )
                              )}
                            </React.Fragment>
                          ))}
                        </>
                      )}
                    </div>
                  </JobsErrorBoundary>

                  {/* Pagination — client-side when matching, server-side otherwise */}
                  {!loading && !skillWarning && displayedJobs.length > 0 && (
                    skillMatchActive ? (
                      matchedTotalPages > 1 && (
                        <NumberedPagination
                          currentPage={matchPage}
                          maxKnownPage={matchedTotalPages}
                          hasNext={matchPage < matchedTotalPages}
                          onPageChange={(page) => setMatchPage(page)}
                        />
                      )
                    ) : (
                      <CompanyCareersPagination
                        currentPage={currentPage}
                        totalPages={isLoggedOut ? Math.max(1, Math.ceil(displayedJobs.length / 10)) : (isRestricted ? Math.min(totalPages, 2) : undefined)}
                        totalJobs={isLoggedOut ? displayedJobs.length : (isRestricted ? Math.min(effectiveCareersCount, 40) : undefined)}
                        hasNext={isLoggedOut || isRestricted ? undefined : hasCareersNext}
                        limit={10}
                        isLoading={isSearching}
                        onPageChange={handlePageChange}
                      />
                    )
                  )}
                </JobsResultsColumn>

              </div>
            </motion.div>
          </AnimatePresence>
        )} {/* end careers tab */}

        {/* Job Portals Tab Content */}
        {activeTab === 'portals' && (
          <AnimatePresence mode="wait">
            <motion.div
              key="portals-tab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            >
              <JobsResultsColumn>
              <JobPortalsSection
                keyword={queryInput}
                locationInput={locationInput}
                profileSkills={profile?.skills?.map((s: any) => (typeof s === 'string' ? s : s.name)) || []}
                hasResume={hasResume}
                isLoggedOut={isLoggedOut}
                mobileFilters={mobileFilters}
                setMobileFilters={setMobileFilters}
                filtersCollapsed={filtersCollapsed}
                setFiltersCollapsed={setFiltersCollapsed}
                initialUser={user}
                initialSavedJobIds={savedJobIds}
                skillMatchActive={skillMatchActive}
                userSkills={profile?.skills?.map((s: any) => (typeof s === 'string' ? s : s.name).toLowerCase()) || []}
                matchedPortalJobs={matchedPortalJobs}
                onClearSkillMatch={() => setSkillMatchActive(false)}
                onLimitReached={handleLimitReached}
                findJobsAds={findJobsAds}
                onOpenAdRequestForm={() => setAdRequestFormOpen(true)}
              />
              </JobsResultsColumn>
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

      {/* Ad Request Form Modal */}
      <AdRequestForm open={adRequestFormOpen} onClose={() => setAdRequestFormOpen(false)} />
    </>
  );
}
