"use client";

import React, { useState, useEffect, useMemo, useRef, Suspense, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import {
  Building2,
  Search,
  GraduationCap,
  ChevronRight,
  ChevronLeft,
  Calendar,
  Clock,
  Layers,
  Landmark,
  Briefcase,
  Train,
  X,
  Loader2,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  AlertCircle,
  Filter,
  ArrowUpDown,
  Check
} from 'lucide-react';
import {
  GovtJobItem,
  enrichGovtJob,
  computeGovtJobCategoryCounts,
  matchesGovtJobCategory,
  parseGovtDate,
  isGovtJobExpired,
  extractGovtJobStatus,
} from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
import { NumberedPagination } from '@/components/jobs/numbered-pagination';
import { GovtJobsPagination } from '@/components/govt-jobs/govt-jobs-pagination';
import {
  GovtJobsSideFilter,
  SideFilterState,
  EMPTY_SIDE_FILTERS,
  GovtJobsSideFilterMobileModal,
} from '@/components/govt-jobs/govt-jobs-side-filter';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  GovtJobsFilterPanel,
  GovtJobFilterChips,
  GovtJobFilterState,
  EMPTY_GOVT_JOB_FILTERS,
  getActiveFilterCount
} from '@/components/govt-jobs/govt-jobs-filter-panel';
import { GovtJobLanguageToggle } from '@/components/govt-jobs/govt-job-language-toggle';
import {
  GovtJobsLang,
  GOVT_I18N
} from '@/lib/govt-jobs-i18n';
import { GovtJobsHero } from '@/components/govt-jobs/govt-jobs-hero';

export type CategoryId =
  | 'all'
  | 'upsc'
  | 'ssc'
  | 'rrb'
  | 'bank'
  | 'state'
  | 'defence'
  | 'teaching'
  | 'admissions';

interface CategoryConfig {
  id: CategoryId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClasses: string;
  iconActiveClasses: string;
}

const CATEGORIES: CategoryConfig[] = [
  {
    id: 'all',
    label: 'All Jobs',
    description: 'All Vacancies',
    icon: Layers,
    activeClasses: 'bg-primary text-primary-foreground border-primary shadow-md shadow-primary/20 ring-2 ring-primary/30',
    iconActiveClasses: 'text-primary-foreground',
  },
  {
    id: 'upsc',
    label: 'UPSC',
    description: 'Civil Services & Central Exams',
    icon: Landmark,
    activeClasses: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 shadow-md shadow-amber-500/10 ring-2 ring-amber-500/25',
    iconActiveClasses: 'text-amber-600 dark:text-amber-400',
  },
  {
    id: 'ssc',
    label: 'SSC',
    description: 'Staff Selection Commission',
    icon: Briefcase,
    activeClasses: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/40 shadow-md shadow-blue-500/10 ring-2 ring-blue-500/25',
    iconActiveClasses: 'text-blue-600 dark:text-blue-400',
  },
  {
    id: 'rrb',
    label: 'RRB',
    description: 'Railway Recruitment Board',
    icon: Train,
    activeClasses: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 shadow-md shadow-emerald-500/10 ring-2 ring-emerald-500/25',
    iconActiveClasses: 'text-emerald-600 dark:text-emerald-400',
  },
];

const POPULAR_KEYWORDS = [
  'UPSC Civil Services',
  'UPSC NDA',
  'UPSC CDS',
  'UPSC Engineering Services',
  'SSC CGL',
  'SSC CHSL',
  'SSC GD Constable',
  'Railway RRB NTPC',
  'Railway RRB Group D',
  'Railway RRB JE',
  'IBPS PO',
  'IBPS Clerk',
  'IBPS RRB',
  'SBI Clerk',
  'SBI PO',
  'BPSC TRE Teacher',
  'UPPSC Staff Nurse',
  'UPSSSC PET',
  'DSSSB Recruitment',
  'NTA UGC NET',
  'Air Force Agniveervayu',
  'Indian Navy SSR MR',
  'Police Constable',
  'Admissions AIBE',
  'IIT GATE',
];

function highlightMatch(text: string, query: string) {
  if (!query.trim()) return <span>{text}</span>;
  const index = text.toLowerCase().indexOf(query.toLowerCase().trim());
  if (index === -1) return <span>{text}</span>;
  const before = text.substring(0, index);
  const match = text.substring(index, index + query.trim().length);
  const after = text.substring(index + query.trim().length);
  return (
    <span>
      {before}
      <span className="font-bold text-primary underline underline-offset-2">{match}</span>
      {after}
    </span>
  );
}

function getMatchingDepartments(job: GovtJobItem): string[] {
  const matches: string[] = [];
  if (matchesGovtJobCategory(job, 'upsc')) matches.push('upsc');
  if (matchesGovtJobCategory(job, 'ssc')) matches.push('ssc');
  if (matchesGovtJobCategory(job, 'rrb')) matches.push('rrb');
  if (matchesGovtJobCategory(job, 'bank')) matches.push('banking');
  if (matchesGovtJobCategory(job, 'state')) matches.push('state');
  if (matchesGovtJobCategory(job, 'defence')) matches.push('defence');
  if (matchesGovtJobCategory(job, 'teaching')) matches.push('teaching');
  return matches;
}

function GovtJobsClientInner({
  initialLatestJobs = [],
  initialAdmissions = [],
  initialLang = 'en',
  initialCategoryCounts,
}: {
  initialLatestJobs?: GovtJobItem[];
  initialAdmissions?: GovtJobItem[];
  initialLang?: GovtJobsLang;
  initialCategoryCounts?: Record<string, number>;
}) {
  const searchParams = useSearchParams();
  const urlLang = searchParams.get('lang') as GovtJobsLang;

  // 1. Initial State from URL query parameters (or empty defaults)
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || searchParams.get('search') || '');
  const [appliedSearch, setAppliedSearch] = useState(() => searchParams.get('q') || searchParams.get('search') || '');

  const [activeCategory, setActiveCategory] = useState<CategoryId>(() => {
    const cat = searchParams.get('category') as CategoryId;
    return cat && ['all', 'upsc', 'ssc', 'rrb', 'bank', 'state', 'defence', 'teaching', 'admissions'].includes(cat) ? cat : 'all';
  });

  const [categoryCounts, setCategoryCounts] = useState<Record<string, number>>(() => {
    if (initialCategoryCounts && Object.keys(initialCategoryCounts).length > 0) {
      return initialCategoryCounts;
    }
    return computeGovtJobCategoryCounts(initialLatestJobs, initialAdmissions);
  });

  const [appliedFilters, setAppliedFilters] = useState<GovtJobFilterState>(() => {
    const stateParam = searchParams.get('state') || '';
    const minAgeParam = searchParams.get('minAge');
    const maxAgeParam = searchParams.get('maxAge');
    const orgParam = searchParams.get('org') || searchParams.get('organization') || '';
    const jobTypeParam = searchParams.get('jobType') || '';
    const statusParam = searchParams.get('status') || 'Applications Open';

    return {
      state: stateParam,
      minAge: minAgeParam ? parseInt(minAgeParam, 10) : null,
      maxAge: maxAgeParam ? parseInt(maxAgeParam, 10) : null,
      organization: orgParam,
      jobType: jobTypeParam,
      status: statusParam,
    };
  });

  // UI state
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  // User requested 10 jobs per page by default, with side filter and pagination
  const [pageSize, setPageSize] = useState(10);
  // Responsive filter state: Phone UI is hidden by default; Tablet/Laptop is open by default
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);
  const [isDesktopFilterOpen, setIsDesktopFilterOpen] = useState(true);
  const [sideFilters, setSideFilters] = useState<SideFilterState>(EMPTY_SIDE_FILTERS);
  const [sortBy, setSortBy] = useState<'latest' | 'closing_soon' | 'vacancies' | 'az'>('latest');

  const handleToggleSideFilters = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileFilterOpen((prev) => !prev);
    } else {
      setIsDesktopFilterOpen((prev) => !prev);
    }
  };

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 768) {
        setIsDesktopFilterOpen(true);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const INITIAL_JOB_LIMIT = 10;
  const INITIAL_ADMISSIONS_LIMIT = 9;
  const [isExpanded, setIsExpanded] = useState(false);
  const [isAdmissionsExpanded, setIsAdmissionsExpanded] = useState(false);

  // Master dataset refs to keep complete initial pool available for 0ms tab switching
  const masterLatestJobsRef = useRef<GovtJobItem[]>(initialLatestJobs);
  const masterAdmissionsRef = useRef<GovtJobItem[]>(initialAdmissions);

  useEffect(() => {
    if (initialLatestJobs.length > 0) {
      masterLatestJobsRef.current = initialLatestJobs;
    }
  }, [initialLatestJobs]);

  useEffect(() => {
    if (initialAdmissions.length > 0) {
      masterAdmissionsRef.current = initialAdmissions;
    }
  }, [initialAdmissions]);

  // Pagination & limit state
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(1000);
  const [totalPages, setTotalPages] = useState(() => Math.max(1, Math.ceil(initialLatestJobs.length / pageSize)));
  const [totalLatestCount, setTotalLatestCount] = useState(() => initialLatestJobs.length);

  // Result jobs
  const [latestJobs, setLatestJobs] = useState<GovtJobItem[]>(() => {
    if (activeCategory === 'admissions') {
      return initialAdmissions.length > 0 ? initialAdmissions : initialLatestJobs.filter(j => matchesGovtJobCategory(j, 'admissions'));
    }
    if (activeCategory !== 'all') {
      return initialLatestJobs.filter(j => matchesGovtJobCategory(j, activeCategory));
    }
    return initialLatestJobs;
  });
  const [admissions, setAdmissions] = useState<GovtJobItem[]>(() => initialAdmissions);

  // Dynamic side filter counts based on current latestJobs
  const sideFilterCounts = useMemo(() => {
    const deptCounts: Record<string, number> = {
      upsc: 0,
      ssc: 0,
      rrb: 0,
      banking: 0,
      state: 0,
      defence: 0,
      teaching: 0,
      others: 0,
    };
    const stateCounts: Record<string, number> = {};
    const statusCounts = {
      open: 0,
      closingSoon: 0,
      extended: 0,
      notSpecified: 0,
    };

    for (const job of latestJobs) {
      const depts = getMatchingDepartments(job);
      if (depts.length > 0) {
        for (const d of depts) {
          deptCounts[d] = (deptCounts[d] || 0) + 1;
        }
      } else {
        deptCounts.others = (deptCounts.others || 0) + 1;
      }

      const st = job.state || 'All India';
      stateCounts[st] = (stateCounts[st] || 0) + 1;

      const status = extractGovtJobStatus(job);
      if (status === 'Applications Open') statusCounts.open++;
      if (status === 'Closing Soon') statusCounts.closingSoon++;
      if (job.isExtended) statusCounts.extended++;
      if (!job.lastDate || job.lastDate.toLowerCase().includes('not specified')) statusCounts.notSpecified++;
    }

    return { deptCounts, stateCounts, statusCounts };
  }, [latestJobs]);

  // Filtered and sorted latest jobs based on side filters and sort option
  const filteredLatestJobs = useMemo(() => {
    let result = [...latestJobs];

    // Filter by side filter departments
    if (sideFilters.departments.length > 0) {
      result = result.filter((j) => {
        const depts = getMatchingDepartments(j);
        if (sideFilters.departments.includes('others') && depts.length === 0) return true;
        return depts.some((d) => sideFilters.departments.includes(d));
      });
    }

    // Filter by side filter states
    if (sideFilters.states && sideFilters.states.length > 0) {
      result = result.filter((j) => {
        const jobState = j.state || 'All India';
        return sideFilters.states.includes(jobState);
      });
    }

    // Filter by side filter statuses
    if (sideFilters.statuses.length > 0) {
      result = result.filter((j) => {
        const status = extractGovtJobStatus(j);
        if (sideFilters.statuses.includes('open') && (status === 'Applications Open' || (!isGovtJobExpired(j) && j.lastDate))) return true;
        if (sideFilters.statuses.includes('closing_soon') && status === 'Closing Soon') return true;
        if (sideFilters.statuses.includes('extended') && j.isExtended) return true;
        if (sideFilters.statuses.includes('not_specified') && (!j.lastDate || j.lastDate.toLowerCase().includes('not specified'))) return true;
        return false;
      });
    }

    // Filter by side filter date range
    if (sideFilters.dateRange) {
      result = result.filter((j) => {
        if (!j.lastDate) return false;
        const parsed = parseGovtDate(j.lastDate);
        if (!parsed) return false;
        const diffDays = (parsed.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
        if (diffDays < 0) return false;
        if (sideFilters.dateRange === '7days') return diffDays <= 7;
        if (sideFilters.dateRange === '15days') return diffDays <= 15;
        if (sideFilters.dateRange === '30days') return diffDays <= 30;
        return true;
      });
    }

    // Sort
    if (sortBy === 'closing_soon') {
      result.sort((a, b) => {
        const dateA = a.lastDate ? parseGovtDate(a.lastDate)?.getTime() || Infinity : Infinity;
        const dateB = b.lastDate ? parseGovtDate(b.lastDate)?.getTime() || Infinity : Infinity;
        return dateA - dateB;
      });
    } else if (sortBy === 'vacancies') {
      result.sort((a, b) => {
        const vacA = parseInt(String(a.vacancies || '0').replace(/[^0-9]/g, ''), 10) || 0;
        const vacB = parseInt(String(b.vacancies || '0').replace(/[^0-9]/g, ''), 10) || 0;
        return vacB - vacA;
      });
    } else if (sortBy === 'az') {
      result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }

    return result;
  }, [latestJobs, sideFilters, sortBy]);

  const totalFilteredPages = Math.max(1, Math.ceil(filteredLatestJobs.length / pageSize));

  const displayedJobs = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return filteredLatestJobs.slice(startIndex, startIndex + pageSize);
  }, [filteredLatestJobs, page, pageSize]);

  const displayedAdmissions = useMemo(() => {
    if (isAdmissionsExpanded) return admissions;
    return admissions.slice(0, INITIAL_ADMISSIONS_LIMIT);
  }, [admissions, isAdmissionsExpanded]);

  const activeSideFilterCount =
    sideFilters.departments.length +
    (sideFilters.states?.length || 0) +
    sideFilters.statuses.length +
    (sideFilters.dateRange ? 1 : 0);

  const handleResetSideFilters = () => {
    setSideFilters(EMPTY_SIDE_FILTERS);
    setPage(1);
  };

  // Language & Translation State (Plan B) - Synchronous Cookie / LocalStorage / URL Check to PREVENT Flash
  const [lang, setLang] = useState<GovtJobsLang>(() => {
    if (urlLang === 'hi' || urlLang === 'en') return urlLang;
    if (initialLang === 'hi' || initialLang === 'en') return initialLang;
    if (typeof document !== 'undefined') {
      const match = document.cookie.match(/govt_jobs_lang=(hi|en)/);
      if (match) return match[1] as GovtJobsLang;
      try {
        const local = localStorage.getItem('govt_jobs_lang') as GovtJobsLang;
        if (local === 'hi' || local === 'en') return local;
      } catch { }
    }
    return 'en';
  });

  // Keep cookie & storage synced
  const handleLanguageChange = (newLang: GovtJobsLang) => {
    setLang(newLang);
    try {
      localStorage.setItem('govt_jobs_lang', newLang);
      document.cookie = `govt_jobs_lang=${newLang}; path=/; max-age=31536000; SameSite=Lax`;
    } catch { }
  };

  const t = GOVT_I18N[lang];

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Close suggestions when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Update URL query bar smoothly without page reload
  const updateUrl = useCallback((filters: GovtJobFilterState, cat: CategoryId, search: string, p: number) => {
    const params = new URLSearchParams();
    if (cat !== 'all') params.set('category', cat);
    if (search.trim()) params.set('q', search.trim());
    if (filters.state) params.set('state', filters.state);
    if (typeof filters.minAge === 'number') params.set('minAge', filters.minAge.toString());
    if (typeof filters.maxAge === 'number') params.set('maxAge', filters.maxAge.toString());
    if (filters.organization) params.set('org', filters.organization);
    if (filters.jobType) params.set('jobType', filters.jobType);
    if (filters.status && filters.status !== 'Applications Open') {
      params.set('status', filters.status);
    }
    if (p > 1) params.set('page', p.toString());

    const qs = params.toString();
    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', newUrl);
  }, []);

  // SessionStorage Cache Helpers for Layer 1 Protection (0ms Latency, 0 Network Calls)
  const SESSION_CACHE_PREFIX = 'gj_c_v2:';

  const getSessionCache = useCallback((key: string): { data: any; etag?: string | null } | null => {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return null;
      const raw = sessionStorage.getItem(SESSION_CACHE_PREFIX + key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }, []);

  const setSessionCache = useCallback((key: string, data: any, etag?: string | null) => {
    try {
      if (typeof window === 'undefined' || !window.sessionStorage) return;
      sessionStorage.setItem(SESSION_CACHE_PREFIX + key, JSON.stringify({ data, etag }));
    } catch {
      // Safe fallback if sessionStorage is blocked/quota exceeded in private window
    }
  }, []);

  // Instant Client-Side Memory Cache (0 network calls on repeated filter/category clicks)
  const clientCacheRef = useRef<Map<string, {
    latestJobs: GovtJobItem[];
    admissions: GovtJobItem[];
    total: number;
    totalPages: number;
    page: number;
  }>>(new Map());

  // Cache key generator for client-side session cache
  const getClientCacheKey = useCallback((filters: GovtJobFilterState, cat: CategoryId, search: string, p: number) => {
    return `${cat}:${search.trim().toLowerCase()}:${filters.state || ''}:${filters.minAge ?? ''}:${filters.maxAge ?? ''}:${filters.organization || ''}:${filters.jobType || ''}:${filters.status || ''}:${p}`;
  }, []);

  /**
   * Single Source of Truth API Fetcher:
   * Only called on "Apply Filters", category tab click, search submit, chip removal, pagination, or retry.
   * Produces at most ONE API request, or 0 if cached in client memory/storage.
   */
  const fetchFilteredJobs = useCallback(async (
    filtersToApply: GovtJobFilterState,
    cat: CategoryId,
    searchTerm: string,
    targetPage: number
  ) => {
    const cacheKey = getClientCacheKey(filtersToApply, cat, searchTerm, targetPage);

    // 1. Check instant in-memory cache first (0 network calls, 0 latency)
    const cached = clientCacheRef.current.get(cacheKey);
    if (cached) {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      setLatestJobs(cached.latestJobs);
      setAdmissions(cached.admissions);
      setTotalLatestCount(cached.total);
      setTotalPages(cached.totalPages);
      setPage(cached.page);
      setIsExpanded(false);
      setIsAdmissionsExpanded(false);
      setLoading(false);
      setApiError(null);
      updateUrl(filtersToApply, cat, searchTerm, targetPage);
      return;
    }

    // 2. Check SessionStorage cache (instant hydration across page navigation)
    const sessionEntry = getSessionCache(cacheKey);
    let storedEtag: string | null = null;
    if (sessionEntry && sessionEntry.data) {
      storedEtag = sessionEntry.etag || null;
      setLatestJobs(sessionEntry.data.latestJobs || []);
      setAdmissions(sessionEntry.data.admissions || []);
      setTotalLatestCount(sessionEntry.data.total ?? 0);
      setTotalPages(sessionEntry.data.totalPages ?? 1);
      setPage(sessionEntry.data.page ?? targetPage);
      clientCacheRef.current.set(cacheKey, sessionEntry.data);
      updateUrl(filtersToApply, cat, searchTerm, targetPage);
    } else {
      setLoading(true);
    }

    // Abort any ongoing request to prevent duplicate/race conditions
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setApiError(null);
    updateUrl(filtersToApply, cat, searchTerm, targetPage);

    try {
      const qp = new URLSearchParams();
      if (cat !== 'all') qp.set('category', cat);
      if (searchTerm.trim()) qp.set('search', searchTerm.trim());
      if (filtersToApply.state) qp.set('state', filtersToApply.state);
      if (typeof filtersToApply.minAge === 'number') qp.set('minAge', filtersToApply.minAge.toString());
      if (typeof filtersToApply.maxAge === 'number') qp.set('maxAge', filtersToApply.maxAge.toString());
      if (filtersToApply.organization) qp.set('organization', filtersToApply.organization);
      if (filtersToApply.jobType) qp.set('jobType', filtersToApply.jobType);
      if (filtersToApply.status) qp.set('status', filtersToApply.status);
      qp.set('page', '1');
      qp.set('limit', '1000');

      const headers: Record<string, string> = {};
      if (storedEtag) {
        headers['If-None-Match'] = storedEtag;
      }

      const res = await fetch(`/api/govt-jobs?${qp.toString()}`, {
        signal: controller.signal,
        headers,
      });

      // Layer 2: HTTP 304 Not Modified — Data is already 100% fresh, 0 bytes downloaded!
      if (res.status === 304) {
        setLoading(false);
        return;
      }

      if (!res.ok) {
        throw new Error(`Server returned error: ${res.status}`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        const sourceJobs = (cat === 'admissions' && (!json.data.latestJobs || json.data.latestJobs.length === 0))
          ? (json.data.admissions || [])
          : (json.data.latestJobs || []);
        const enrichedLatest = sourceJobs.map(enrichGovtJob);
        const enrichedAdmissions = (json.data.admissions || []).map(enrichGovtJob);
        const total = json.data.total ?? enrichedLatest.length;
        const totalPages = Math.max(1, Math.ceil(enrichedLatest.length / pageSize));
        const page = targetPage;
        const newEtag = res.headers.get('etag');

        const cachePayload = {
          latestJobs: enrichedLatest,
          admissions: enrichedAdmissions,
          total,
          totalPages,
          page,
        };

        // Save in client-side memory cache
        clientCacheRef.current.set(cacheKey, cachePayload);

        // Save in SessionStorage with ETag
        setSessionCache(cacheKey, cachePayload, newEtag);

        if (json.data.categoryCounts) {
          setCategoryCounts(json.data.categoryCounts);
        }

        setLatestJobs(enrichedLatest);
        setAdmissions(enrichedAdmissions);
        setTotalLatestCount(total);
        setTotalPages(totalPages);
        setPage(page);
        setIsExpanded(false);
        setIsAdmissionsExpanded(false);
      } else {
        throw new Error(json.error || 'Failed to fetch jobs');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Fetch filtered jobs error:', err);
        setApiError('Unable to load jobs. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [updateUrl, getClientCacheKey, getSessionCache, setSessionCache, pageSize]);

  // Initial fetch only if URL had pre-existing filters or SSR did not provide initial jobs
  useEffect(() => {
    const hasUrlParams =
      Boolean(searchParams.get('state')) ||
      Boolean(searchParams.get('minAge')) ||
      Boolean(searchParams.get('maxAge')) ||
      Boolean(searchParams.get('org')) ||
      Boolean(searchParams.get('jobType')) ||
      Boolean(searchParams.get('q')) ||
      (searchParams.get('category') && searchParams.get('category') !== 'all');

    if (!hasUrlParams && initialLatestJobs.length > 0) {
      const defaultKey = getClientCacheKey(EMPTY_GOVT_JOB_FILTERS, 'all', '', 1);
      clientCacheRef.current.set(defaultKey, {
        latestJobs: initialLatestJobs,
        admissions: initialAdmissions,
        total: initialLatestJobs.length,
        totalPages: Math.max(1, Math.ceil(initialLatestJobs.length / INITIAL_JOB_LIMIT)),
        page: 1,
      });
    }

    if (hasUrlParams || (latestJobs.length === 0 && !loading)) {
      fetchFilteredJobs(appliedFilters, activeCategory, appliedSearch, 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Client-side search suggestions (0 API calls)
  const suggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (q.length < 2) return [];

    const matches: string[] = [];

    // 1. Popular keywords
    for (const kw of POPULAR_KEYWORDS) {
      if (kw.toLowerCase().includes(q) && !matches.includes(kw)) {
        matches.push(kw);
      }
    }

    // 2. Titles in current list
    for (const j of latestJobs) {
      if (matches.length >= 8) break;
      const t = j.title;
      if (t.toLowerCase().includes(q)) {
        const cleaned = t.length > 55 ? t.slice(0, 52) + '...' : t;
        if (!matches.includes(cleaned)) {
          matches.push(cleaned);
        }
      }
    }

    return matches.slice(0, 6);
  }, [searchInput, latestJobs]);

  // Search input handlers
  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    setAppliedSearch(searchInput.trim());
    fetchFilteredJobs(appliedFilters, activeCategory, searchInput.trim(), 1);
  };

  const handleSelectSuggestion = (item: string) => {
    setSearchInput(item);
    setShowSuggestions(false);
    setAppliedSearch(item);
    fetchFilteredJobs(appliedFilters, activeCategory, item, 1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSuggestions || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter') {
      if (highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        e.preventDefault();
        handleSelectSuggestion(suggestions[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
      setHighlightedIndex(-1);
    }
  };

  // Category Tab Click Handler
  const handleCategoryClick = (catId: CategoryId) => {
    const nextCat = activeCategory === catId ? 'all' : catId;
    setActiveCategory(nextCat);
    setSideFilters(EMPTY_SIDE_FILTERS);
    setPage(1);

    // Instant local state update from master refs (0ms delay)
    if (nextCat === 'admissions') {
      const admList = masterAdmissionsRef.current.length > 0 ? masterAdmissionsRef.current : admissions;
      setLatestJobs(admList);
      setTotalLatestCount(admList.length);
      setTotalPages(Math.max(1, Math.ceil(admList.length / pageSize)));
    } else if (masterLatestJobsRef.current.length > 0) {
      const filtered = nextCat === 'all'
        ? masterLatestJobsRef.current
        : masterLatestJobsRef.current.filter((j) => matchesGovtJobCategory(j, nextCat));
      setLatestJobs(filtered);
      setTotalLatestCount(filtered.length);
      setTotalPages(Math.max(1, Math.ceil(filtered.length / pageSize)));
    }

    fetchFilteredJobs(appliedFilters, nextCat, appliedSearch, 1);
  };

  // Apply Filters from Popover (EXACTLY ONE API REQUEST)
  const handleApplyFilters = (newDraftFilters: GovtJobFilterState) => {
    setAppliedFilters(newDraftFilters);
    fetchFilteredJobs(newDraftFilters, activeCategory, appliedSearch, 1);
  };

  // Reset all filters
  const handleResetFilters = () => {
    setAppliedFilters(EMPTY_GOVT_JOB_FILTERS);
    fetchFilteredJobs(EMPTY_GOVT_JOB_FILTERS, activeCategory, appliedSearch, 1);
  };

  const handleClearAll = () => {
    setAppliedFilters(EMPTY_GOVT_JOB_FILTERS);
    setSearchInput('');
    setAppliedSearch('');
    setActiveCategory('all');
    fetchFilteredJobs(EMPTY_GOVT_JOB_FILTERS, 'all', '', 1);
  };

  // Chip removal handlers (each triggers exactly ONE API request)
  const handleRemoveState = (st: string) => {
    const states = appliedFilters.state ? appliedFilters.state.split(',').filter(Boolean) : [];
    const next = states.filter((s) => s !== st).join(',');
    const updated = { ...appliedFilters, state: next };
    setAppliedFilters(updated);
    fetchFilteredJobs(updated, activeCategory, appliedSearch, 1);
  };

  const handleRemoveAge = () => {
    const updated = { ...appliedFilters, minAge: null, maxAge: null };
    setAppliedFilters(updated);
    fetchFilteredJobs(updated, activeCategory, appliedSearch, 1);
  };

  const handleRemoveOrg = (org: string) => {
    const orgs = appliedFilters.organization ? appliedFilters.organization.split(',').filter(Boolean) : [];
    const next = orgs.filter((o) => o !== org).join(',');
    const updated = { ...appliedFilters, organization: next };
    setAppliedFilters(updated);
    fetchFilteredJobs(updated, activeCategory, appliedSearch, 1);
  };

  const handleRemoveJobType = (jt: string) => {
    const types = appliedFilters.jobType ? appliedFilters.jobType.split(',').filter(Boolean) : [];
    const next = types.filter((t) => t !== jt).join(',');
    const updated = { ...appliedFilters, jobType: next };
    setAppliedFilters(updated);
    fetchFilteredJobs(updated, activeCategory, appliedSearch, 1);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
    fetchFilteredJobs(appliedFilters, activeCategory, '', 1);
  };

  // Pagination Handler
  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalFilteredPages || newPage === page) return;
    setPage(newPage);
    if (typeof window !== 'undefined') {
      const el = document.getElementById('latest-jobs-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 350, behavior: 'smooth' });
      }
    }
  };

  const activeFilterCount = getActiveFilterCount(appliedFilters);

  return (
    <div className="w-full">
      {/* Premium Hero Section */}
      <GovtJobsHero
        searchQuery={searchInput}
        onSearchChange={(val) => {
          setSearchInput(val);
          if (!val.trim() && appliedSearch) {
            handleClearSearch();
          }
        }}
        onSearchSubmit={handleSearchSubmit}
        activeCategory={activeCategory}
        onCategoryChange={(cat) => handleCategoryClick(cat as CategoryId)}
        lang={lang}
        onLanguageChange={handleLanguageChange}
        onOpenFilters={() => setIsFilterOpen(true)}
        activeFilterCount={activeFilterCount}
        categoryCounts={categoryCounts}
      />

      {/* Centered Modal Filter Panel with Body Scroll Lock */}
      <GovtJobsFilterPanel
        isOpen={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        appliedFilters={appliedFilters}
        onApplyFilters={handleApplyFilters}
        onResetFilters={handleResetFilters}
        lang={lang}
      />

      {/* Active Filter Chips Bar */}
      <GovtJobFilterChips
        filters={appliedFilters}
        appliedSearch={appliedSearch}
        onRemoveState={handleRemoveState}
        onRemoveAge={handleRemoveAge}
        onRemoveOrg={handleRemoveOrg}
        onRemoveJobType={handleRemoveJobType}
        onClearSearch={handleClearSearch}
        onClearAll={handleClearAll}
        totalFilteredCount={totalLatestCount}
        lang={lang}
      />

      {/* Active Category Info Banner */}
      {activeCategory !== 'all' && (
        <div className="max-w-7xl mx-auto mb-6 flex items-center justify-between gap-4 px-4 py-2.5 rounded-2xl bg-accent/40 border border-border/60 text-xs sm:text-sm backdrop-blur-sm transition-all animate-in fade-in duration-200">
          <div className="flex items-center gap-2 text-foreground font-medium">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>
              {lang === 'hi'
                ? `${{
                    upsc: 'UPSC (सिविल सेवा)',
                    ssc: 'SSC (कर्मचारी चयन)',
                    rrb: 'RRB (रेलवे भर्ती)',
                    bank: 'Bank Jobs (बैंक भर्ती)',
                    state: 'State PSC (राज्य लोक सेवा)',
                    defence: 'Defence (रक्षा सेना)',
                    teaching: 'Teaching (शिक्षक भर्ती)',
                    admissions: 'Admissions (प्रवेश परीक्षा)'
                  }[activeCategory] || activeCategory.toUpperCase()} की रिक्तियां`
                : `Showing ${{
                    upsc: 'UPSC (Civil Services)',
                    ssc: 'SSC (Staff Selection)',
                    rrb: 'RRB (Railways)',
                    bank: 'Bank Jobs (Banking)',
                    state: 'State PSC',
                    defence: 'Defence (Army/Navy/Air Force)',
                    teaching: 'Teaching (TET/Faculty)',
                    admissions: 'Admissions'
                  }[activeCategory] || activeCategory.toUpperCase()} vacancies`}
            </span>
          </div>
          <button
            onClick={() => handleCategoryClick(activeCategory)}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-3 py-1 rounded-lg bg-background/60 hover:bg-background border border-border/50 shadow-xs transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            {t.clearAll}
          </button>
        </div>
      )}

      {/* Graceful API Error Banner */}
      {apiError && (
        <div className="max-w-7xl mx-auto mb-6 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-400 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{apiError}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchFilteredJobs(appliedFilters, activeCategory, appliedSearch, page)}
            className="rounded-xl text-xs h-8 border-rose-500/30 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1" />
            Retry
          </Button>
        </div>
      )}

      {/* Stacked Layout for Latest Jobs */}
      <div className="flex flex-col gap-12 w-full max-w-[1400px] mx-auto px-4 sm:px-6 mt-2 sm:mt-4 pb-16">

        {/* Latest Jobs Section */}
        <section id="latest-jobs-section" className="flex flex-col scroll-mt-24">
          {/* Side-by-Side Area: Left Filter Sidebar + Right Jobs List */}
          <div className="flex flex-col md:flex-row gap-6 items-start">
            {isDesktopFilterOpen && (
              <aside className="hidden md:block w-60 lg:w-64 shrink-0 animate-in fade-in slide-in-from-left-2 duration-200">
                <GovtJobsSideFilter
                  defaultDeptExpanded={true}
                  filters={sideFilters}
                  onFilterChange={(newFilters) => {
                    setSideFilters(newFilters);
                    setPage(1);

                    // Sync side filter states to URL/API state parameter
                    const newStateString = (newFilters.states || []).join(',');
                    if (newStateString !== appliedFilters.state) {
                      const updatedFilters = { ...appliedFilters, state: newStateString };
                      setAppliedFilters(updatedFilters);
                      fetchFilteredJobs(updatedFilters, activeCategory, appliedSearch, 1);
                    }
                  }}
                  onReset={handleResetSideFilters}
                  departmentCounts={sideFilterCounts.deptCounts}
                  stateCounts={sideFilterCounts.stateCounts}
                  statusCounts={sideFilterCounts.statusCounts}
                />
              </aside>
            )}

            <div className="flex-1 min-w-0 w-full">
              {/* Header Row: Title & Subtitle on left, Found Count & Sort dropdown on right */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-4">
                <div className="flex items-center gap-3">
                  <div className="bg-violet-500/10 p-2.5 rounded-xl border border-violet-500/20 text-violet-600 dark:text-violet-400 shrink-0">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold text-foreground">
                      {lang === 'hi' ? 'नवीनतम नौकरियाँ' : 'Latest Jobs'}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {lang === 'hi'
                        ? (activeCategory === 'all'
                          ? 'सभी सरकारी विभागों से सत्यापित भर्ती अधिसूचनाएँ'
                          : `${activeCategory.toUpperCase()} के लिए नवीनतम अधिसूचनाएँ`)
                        : (activeCategory === 'all'
                          ? 'Verified recruitment notifications across all government departments'
                          : `Showing latest notifications for ${activeCategory.toUpperCase()}`)}
                    </p>
                  </div>
                </div>

                {/* Right / Actions: Filter Toggle Button + Sort Dropdown */}
                <div className="flex items-center justify-between sm:justify-end gap-3 w-full sm:w-auto">
                  {/* Filter Buttons */}
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleToggleSideFilters}
                      className={`rounded-xl text-xs font-semibold h-8 px-3 gap-1.5 transition-all cursor-pointer ${
                        (isMobileFilterOpen
                          ? 'max-md:bg-blue-50 max-md:dark:bg-blue-950/50 max-md:text-blue-600 max-md:dark:text-blue-400 max-md:border-blue-200 max-md:dark:border-blue-800 '
                          : 'max-md:border-border/70 max-md:hover:bg-accent max-md:text-foreground ') +
                        (isDesktopFilterOpen
                          ? 'md:bg-blue-50 md:dark:bg-blue-950/50 md:text-blue-600 md:dark:text-blue-400 md:border-blue-200 md:dark:border-blue-800'
                          : 'md:border-border/70 md:hover:bg-accent md:text-foreground')
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5" />
                      <span className="md:hidden">{isMobileFilterOpen ? 'Hide Filters' : 'Show Filters'}</span>
                      <span className="hidden md:inline">{isDesktopFilterOpen ? 'Hide Filters' : 'Show Filters'}</span>
                      {activeSideFilterCount > 0 && (
                        <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-blue-600 text-white font-bold">
                          {activeSideFilterCount}
                        </span>
                      )}
                    </Button>

                    {activeSideFilterCount > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleResetSideFilters}
                        className="rounded-xl text-xs text-muted-foreground hover:text-foreground h-8 px-2.5 cursor-pointer"
                      >
                        Reset Filters
                      </Button>
                    )}
                  </div>

                  {/* Sort Dropdown */}
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="rounded-xl border-border/70 text-xs font-semibold h-8 w-[115px] justify-between cursor-pointer shadow-2xs hover:bg-accent"
                      >
                        <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                        <span className="truncate mx-1">
                          {sortBy === 'latest'
                            ? 'Latest'
                            : sortBy === 'closing_soon'
                            ? 'Closing'
                            : sortBy === 'vacancies'
                            ? 'Vacancies'
                            : 'A-Z'}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44 rounded-xl border border-border/80 shadow-lg">
                      <DropdownMenuItem onClick={() => setSortBy('latest')} className="text-xs cursor-pointer">
                        Latest First
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSortBy('closing_soon')} className="text-xs cursor-pointer">
                        Closing Soon
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSortBy('vacancies')} className="text-xs cursor-pointer">
                        Highest Vacancies
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSortBy('az')} className="text-xs cursor-pointer">
                        Alphabetical (A-Z)
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Mobile Filter View (shown as a modal on mobile) */}
              <GovtJobsSideFilterMobileModal
                isOpen={isMobileFilterOpen}
                onClose={() => setIsMobileFilterOpen(false)}
                filters={sideFilters}
                onFilterChange={(newFilters) => {
                  setSideFilters(newFilters);
                  setPage(1);

                  // Sync side filter states to URL/API state parameter
                  const newStateString = (newFilters.states || []).join(',');
                  if (newStateString !== appliedFilters.state) {
                    const updatedFilters = { ...appliedFilters, state: newStateString };
                    setAppliedFilters(updatedFilters);
                    fetchFilteredJobs(updatedFilters, activeCategory, appliedSearch, 1);
                  }
                }}
                onReset={handleResetSideFilters}
                departmentCounts={sideFilterCounts.deptCounts}
                stateCounts={sideFilterCounts.stateCounts}
                statusCounts={sideFilterCounts.statusCounts}
              />
              <div className="flex flex-col gap-4">
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <div
                      key={i}
                      className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 animate-pulse shadow-2xs"
                    >
                      <div className="flex items-center gap-4 flex-1">
                        <div className="w-13 h-13 rounded-xl bg-muted shrink-0" />
                        <div className="space-y-2 flex-1">
                          <div className="h-4 bg-muted rounded-md w-28" />
                          <div className="h-5 bg-muted rounded-md w-3/4" />
                          <div className="h-3 bg-muted rounded-md w-48" />
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="h-12 w-32 bg-muted/60 rounded-xl" />
                        <div className="h-12 w-32 bg-muted/60 rounded-xl" />
                        <div className="h-9 w-24 bg-muted rounded-xl" />
                        <div className="h-9 w-28 bg-muted rounded-xl" />
                      </div>
                    </div>
                  ))
                ) : displayedJobs.length === 0 ? (
                  <div className="p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50 flex flex-col items-center justify-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-1">
                      <Search className="w-6 h-6 text-primary" />
                    </div>
                    <h3 className="text-lg font-bold text-foreground">
                      {lang === 'hi' ? 'कोई नौकरी नहीं मिली' : 'No jobs found'}
                    </h3>
                    <p className="text-xs max-w-sm text-muted-foreground">
                      {lang === 'hi' ? 'फ़िल्टर्स बदलकर पुनः प्रयास करें।' : 'Try changing or clearing your filters.'}
                    </p>
                    <div className="flex items-center gap-2 mt-2">
                      <Button
                        variant="default"
                        size="sm"
                        onClick={handleClearAll}
                        className="rounded-xl px-4 cursor-pointer bg-primary hover:bg-primary/90 text-primary-foreground"
                      >
                        {t.clearAll}
                      </Button>
                      {activeCategory !== 'all' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleCategoryClick('all')}
                          className="rounded-xl cursor-pointer"
                        >
                          {lang === 'hi' ? 'सभी नौकरियाँ देखें' : 'View All Jobs'}
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  displayedJobs.map((item, index) => (
                    <GovtJobCard
                      key={item.id}
                      job={item}
                      jobType="job"
                      layout="row"
                      lang={lang}
                      isNew={page === 1 && index < 2}
                    />
                  ))
                )}
              </div>

              {/* Numbered Pagination for Latest Jobs (10 per page by default) */}
              {totalFilteredPages > 1 && (
                <GovtJobsPagination
                  currentPage={page}
                  totalPages={totalFilteredPages}
                  onPageChange={handlePageChange}
                  pageSize={pageSize}
                  onPageSizeChange={(newSize) => {
                    setPageSize(newSize);
                    setPage(1);
                  }}
                  isLoading={loading}
                />
              )}
            </div>
          </div>
        </section>


      </div>
    </div>
  );
}

export function GovtJobsClient(props: {
  initialLatestJobs?: GovtJobItem[];
  initialAdmissions?: GovtJobItem[];
  initialLang?: GovtJobsLang;
  initialCategoryCounts?: Record<string, number>;
}) {
  return (
    <Suspense fallback={
      <div className="p-8 text-center text-muted-foreground flex items-center justify-center gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-primary" />
        <span>Loading Government Jobs...</span>
      </div>
    }>
      <GovtJobsClientInner {...props} />
    </Suspense>
  );
}
