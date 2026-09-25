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
  AlertCircle
} from 'lucide-react';
import { 
  GovtJobItem, 
  enrichGovtJob 
} from '@/lib/govt-jobs-utils';
import { GovtJobCard } from '@/components/govt-jobs/govt-job-card';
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

type CategoryId = 'all' | 'upsc' | 'ssc' | 'rrb';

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

function GovtJobsClientInner({
  initialLatestJobs = [],
  initialAdmissions = [],
  initialLang = 'en',
}: {
  initialLatestJobs?: GovtJobItem[];
  initialAdmissions?: GovtJobItem[];
  initialLang?: GovtJobsLang;
}) {
  const searchParams = useSearchParams();
  const urlLang = searchParams.get('lang') as GovtJobsLang;

  // 1. Initial State from URL query parameters (or empty defaults)
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || searchParams.get('search') || '');
  const [appliedSearch, setAppliedSearch] = useState(() => searchParams.get('q') || searchParams.get('search') || '');
  
  const [activeCategory, setActiveCategory] = useState<CategoryId>(() => {
    const cat = searchParams.get('category') as CategoryId;
    return cat && ['all', 'upsc', 'ssc', 'rrb'].includes(cat) ? cat : 'all';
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

  // In-place Expansion state: show 27 jobs (9 rows of 3) initially, expand downwards on View All
  const INITIAL_JOB_LIMIT = 27;
  const INITIAL_ADMISSIONS_LIMIT = 9;
  const [isExpanded, setIsExpanded] = useState(false);
  const [isAdmissionsExpanded, setIsAdmissionsExpanded] = useState(false);

  // Pagination & limit state (fetch all available items to allow smooth in-place expand)
  const [page, setPage] = useState(1);
  const [limit] = useState(200);
  const [totalPages, setTotalPages] = useState(1);
  const [totalLatestCount, setTotalLatestCount] = useState(() => initialLatestJobs.length);

  // Result jobs
  const [latestJobs, setLatestJobs] = useState<GovtJobItem[]>(() => initialLatestJobs.map(enrichGovtJob));
  const [admissions, setAdmissions] = useState<GovtJobItem[]>(() => initialAdmissions.map(enrichGovtJob));

  const displayedJobs = useMemo(() => {
    if (isExpanded) return latestJobs;
    return latestJobs.slice(0, INITIAL_JOB_LIMIT);
  }, [latestJobs, isExpanded]);

  const displayedAdmissions = useMemo(() => {
    if (isAdmissionsExpanded) return admissions;
    return admissions.slice(0, INITIAL_ADMISSIONS_LIMIT);
  }, [admissions, isAdmissionsExpanded]);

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
      } catch {}
    }
    return 'en';
  });

  // Keep cookie & storage synced
  const handleLanguageChange = (newLang: GovtJobsLang) => {
    setLang(newLang);
    try {
      localStorage.setItem('govt_jobs_lang', newLang);
      document.cookie = `govt_jobs_lang=${newLang}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}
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
   * Produces at most ONE API request, or 0 if cached in client memory.
   */
  const fetchFilteredJobs = useCallback(async (
    filtersToApply: GovtJobFilterState,
    cat: CategoryId,
    searchTerm: string,
    targetPage: number
  ) => {
    // 1. Check instant client-side cache first (0 network calls, 0 latency)
    const cacheKey = getClientCacheKey(filtersToApply, cat, searchTerm, targetPage);
    const cached = clientCacheRef.current.get(cacheKey);

    if (cached) {
      // Abort any ongoing request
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

    // Abort any ongoing request to prevent duplicate/race conditions
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setApiError(null);

    // Update URL bar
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
      qp.set('page', targetPage.toString());
      qp.set('limit', limit.toString());

      const res = await fetch(`/api/govt-jobs?${qp.toString()}`, {
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Server returned error: ${res.status}`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        const enrichedLatest = (json.data.latestJobs || []).map(enrichGovtJob);
        const enrichedAdmissions = (json.data.admissions || []).map(enrichGovtJob);
        const total = json.data.total ?? enrichedLatest.length;
        const totalPages = json.data.totalPages ?? 1;
        const page = json.data.page ?? targetPage;

        // Save in client-side cache
        clientCacheRef.current.set(cacheKey, {
          latestJobs: enrichedLatest,
          admissions: enrichedAdmissions,
          total,
          totalPages,
          page,
        });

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
  }, [limit, updateUrl, getClientCacheKey]);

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
        latestJobs: initialLatestJobs.map(enrichGovtJob),
        admissions: initialAdmissions.map(enrichGovtJob),
        total: initialLatestJobs.length,
        totalPages: 1,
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
    if (newPage < 1 || newPage > totalPages || newPage === page) return;
    fetchFilteredJobs(appliedFilters, activeCategory, appliedSearch, newPage);
    window.scrollTo({ top: 250, behavior: 'smooth' });
  };

  const activeFilterCount = getActiveFilterCount(appliedFilters);

  return (
    <div className="w-full">
      {/* Clean Standalone Search Bar */}
      <div className="max-w-2xl mx-auto mb-4 px-2">
        <div ref={searchContainerRef} className="relative">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <div className="absolute inset-y-0 left-3.5 sm:left-4 flex items-center pointer-events-none">
              <Search className="h-4.5 w-4.5 sm:h-5 sm:w-5 text-muted-foreground transition-colors" />
            </div>

            <input 
              type="text" 
              value={searchInput}
              onChange={(e) => {
                const val = e.target.value;
                setSearchInput(val);
                if (val.trim().length >= 2) {
                  setShowSuggestions(true);
                } else {
                  setShowSuggestions(false);
                }
                if (!val.trim() && appliedSearch) {
                  handleClearSearch();
                }
              }}
              onFocus={() => {
                if (searchInput.trim().length >= 2) setShowSuggestions(true);
              }}
              onKeyDown={handleKeyDown}
              placeholder={t.searchPlaceholder} 
              className="flex h-12 sm:h-13 w-full rounded-2xl border border-input/80 bg-card/70 backdrop-blur-md px-4 py-2 pl-10.5 sm:pl-12 pr-24 sm:pr-28 text-sm sm:text-[15px] ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shadow-sm transition-all"
            />

            {/* Dedicated Search Action Button */}
            <Button
              type="submit"
              disabled={loading}
              className="absolute right-1.5 top-1.5 bottom-1.5 px-3.5 sm:px-5 rounded-xl font-semibold text-xs sm:text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            >
              {loading && appliedSearch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{t.searchButton}</span>
            </Button>
          </form>

          {/* Client-side Suggestions Dropdown */}
          {showSuggestions && suggestions.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-2 z-50 bg-card/95 backdrop-blur-xl border border-border/80 rounded-2xl shadow-xl overflow-hidden py-1.5 animate-in fade-in zoom-in-95 duration-150">
              <div className="px-3.5 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5 border-b border-border/40">
                <Sparkles className="w-3 h-3 text-primary" />
                <span>{t.suggestedSearches}</span>
              </div>
              <ul className="divide-y divide-border/30 max-h-64 overflow-y-auto">
                {suggestions.map((item, idx) => (
                  <li
                    key={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(item);
                    }}
                    className={`px-3.5 py-2.5 flex items-center justify-between text-xs sm:text-sm cursor-pointer transition-colors ${
                      highlightedIndex === idx
                        ? 'bg-accent text-accent-foreground font-medium'
                        : 'hover:bg-accent/60 text-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="truncate">{highlightMatch(item, searchInput)}</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0 ml-2" />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Action Row: Language Toggle (Left of Filters) + Filters Button + Category Tabs */}
      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 max-w-4xl mx-auto mb-6 px-2">
        {/* Language Switcher Button (Directly to the Left of Filters) */}
        <div className="mr-1 sm:mr-2">
          <GovtJobLanguageToggle
            lang={lang}
            onLanguageChange={handleLanguageChange}
          />
        </div>

        {/* Filters Button (with distinct gap to separate from category tabs) */}
        <div className="mr-1.5 sm:mr-3">
          <Button
            type="button"
            onClick={() => setIsFilterOpen((prev) => !prev)}
            className={`h-8.5 sm:h-9 px-3 sm:px-3.5 rounded-xl font-medium text-xs sm:text-[13px] border shadow-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer select-none active:scale-95 ${
              isFilterOpen || activeFilterCount > 0
                ? "bg-primary text-primary-foreground border-primary shadow-xs ring-2 ring-primary/25"
                : "bg-card hover:bg-accent/80 text-foreground border-border/80"
            }`}
            aria-expanded={isFilterOpen}
            aria-label="Toggle government job filters"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{t.filtersButton}</span>
            {activeFilterCount > 0 ? (
              <span className={`inline-flex items-center justify-center px-1.5 py-0.2 text-[10px] font-bold rounded-full leading-none ${
                isFilterOpen || activeFilterCount > 0
                  ? "bg-primary-foreground text-primary"
                  : "bg-primary text-primary-foreground"
              }`}>
                {activeFilterCount}
              </span>
            ) : isFilterOpen ? (
              <ChevronUp className="w-3 h-3 shrink-0 opacity-80" />
            ) : (
              <ChevronDown className="w-3 h-3 shrink-0 opacity-80" />
            )}
          </Button>

          {/* Centered Modal Filter Panel with Body Scroll Lock */}
          <GovtJobsFilterPanel
            isOpen={isFilterOpen}
            onClose={() => setIsFilterOpen(false)}
            appliedFilters={appliedFilters}
            onApplyFilters={handleApplyFilters}
            onResetFilters={handleResetFilters}
            lang={lang}
          />
        </div>

        {/* Category Tabs: All Jobs, UPSC, SSC, RRB */}
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          const Icon = cat.icon;
          const categoryLabel = t.categories[cat.id]?.label || cat.label;
          const categoryDesc = t.categories[cat.id]?.description || cat.description;

          return (
            <button
              key={cat.id}
              onClick={() => handleCategoryClick(cat.id)}
              className={`group relative inline-flex items-center gap-1.5 h-8.5 sm:h-9 px-3 sm:px-3.5 rounded-xl text-xs sm:text-[13px] font-medium transition-all duration-200 cursor-pointer border shadow-xs select-none active:scale-95 ${
                isActive
                  ? cat.activeClasses
                  : 'bg-card hover:bg-accent/80 text-muted-foreground hover:text-foreground border-border/70 hover:border-border'
              }`}
              title={categoryDesc}
            >
              <Icon className={`w-3.5 h-3.5 transition-transform group-hover:scale-105 ${
                isActive ? cat.iconActiveClasses : 'text-muted-foreground/80 group-hover:text-foreground'
              }`} />
              <span>{categoryLabel}</span>
            </button>
          );
        })}
      </div>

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
                ? `${activeCategory.toUpperCase()} ${activeCategory === 'rrb' ? '(रेलवे भर्ती)' : activeCategory === 'ssc' ? '(कर्मचारी चयन)' : '(सिविल सेवा)'} की रिक्तियां`
                : `Showing ${activeCategory.toUpperCase()} ${activeCategory === 'rrb' ? '(Railways)' : activeCategory === 'ssc' ? '(Staff Selection)' : '(Civil Services)'} vacancies`}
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

      {/* Stacked Layout for Latest Jobs and Admissions */}
      <div className="flex flex-col gap-12 w-full max-w-7xl mx-auto">
        
        {/* Latest Jobs Section */}
        <section id="latest-jobs-section" className="flex flex-col scroll-mt-24">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="bg-violet-500/20 p-2.5 rounded-xl">
                <Building2 className="w-6 h-6 text-violet-600 dark:text-violet-400" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-bold text-foreground">
                    {lang === 'hi' ? 'नवीनतम नौकरियाँ' : 'Latest Jobs'}
                  </h2>
                </div>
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
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {loading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="bg-card border border-border/60 rounded-2xl p-5 min-h-[220px] flex flex-col justify-between animate-pulse shadow-2xs">
                  <div>
                    <div className="flex items-center gap-2 mb-3">
                      <div className="w-8 h-8 rounded-xl bg-muted" />
                      <div className="h-5 bg-muted rounded-md w-24" />
                    </div>
                    <div className="h-5 bg-muted rounded-md w-4/5 mb-2" />
                    <div className="h-4 bg-muted rounded-md w-3/5" />
                  </div>
                  <div className="grid grid-cols-2 gap-2 my-3">
                    <div className="h-12 bg-muted/60 rounded-xl" />
                    <div className="h-12 bg-muted/60 rounded-xl" />
                  </div>
                  <div className="flex gap-2 pt-3 border-t border-border/40">
                    <div className="h-9 bg-muted/70 rounded-xl flex-1" />
                    <div className="h-9 bg-muted/70 rounded-xl flex-1" />
                  </div>
                </div>
              ))
            ) : displayedJobs.length === 0 ? (
              <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50 flex flex-col items-center justify-center gap-3">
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
              displayedJobs.map((item) => (
                <GovtJobCard
                  key={item.id}
                  job={item}
                  jobType="job"
                  lang={lang}
                />
              ))
            )}
          </div>
          
          {/* View All / View Less Controls for Latest Jobs */}
          {!loading && latestJobs.length > INITIAL_JOB_LIMIT && (
            <div className="mt-8 flex items-center justify-center">
              {!isExpanded ? (
                <Button
                  type="button"
                  onClick={() => setIsExpanded(true)}
                  variant="outline"
                  size="lg"
                  className="rounded-2xl px-8 py-5 text-sm font-semibold border-violet-500/30 hover:border-violet-500 hover:bg-violet-500/10 text-foreground dark:text-violet-300 shadow-xs hover:shadow-md transition-all duration-200 flex items-center gap-2.5 cursor-pointer active:scale-95 group"
                >
                  <Building2 className="w-4 h-4 text-violet-500 group-hover:scale-110 transition-transform" />
                  <span>
                    {lang === 'hi'
                      ? 'सभी नौकरियाँ देखें'
                      : 'View All Jobs'}
                  </span>
                  <ChevronDown className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-y-0.5 transition-all" />
                </Button>
              ) : (
                <Button
                  type="button"
                  onClick={() => {
                    setIsExpanded(false);
                    const el = document.getElementById('latest-jobs-section');
                    if (el) el.scrollIntoView({ behavior: 'smooth' });
                  }}
                  variant="ghost"
                  size="sm"
                  className="rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'hi'
                      ? 'कम दिखाएं'
                      : 'View Less'}
                  </span>
                </Button>
              )}
            </div>
          )}
        </section>

        {/* Admissions Section */}
        {(activeCategory === 'all' || admissions.length > 0) && (
          <section id="admissions-section" className="flex flex-col scroll-mt-24">
            <div className="flex items-center gap-3 mb-6">
              <div className="bg-emerald-500/20 p-2.5 rounded-xl">
                <GraduationCap className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-bold text-foreground">
                    {lang === 'hi' ? 'प्रवेश एवं काउंसलिंग' : 'Admissions'}
                  </h2>
                </div>
                <p className="text-xs text-muted-foreground">
                  {lang === 'hi'
                    ? 'राष्ट्रीय प्रवेश परीक्षाएं, काउंसलिंग एवं दाखिला'
                    : 'National entrance examinations, counselling & admissions'}
                </p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="bg-card border border-border/60 rounded-2xl p-5 min-h-[220px] flex flex-col justify-between animate-pulse shadow-2xs">
                    <div>
                      <div className="flex items-center gap-2 mb-3">
                        <div className="w-8 h-8 rounded-xl bg-muted" />
                        <div className="h-5 bg-muted rounded-md w-24" />
                      </div>
                      <div className="h-5 bg-muted rounded-md w-4/5 mb-2" />
                      <div className="h-4 bg-muted rounded-md w-3/5" />
                    </div>
                    <div className="grid grid-cols-2 gap-2 my-3">
                      <div className="h-12 bg-muted/60 rounded-xl" />
                      <div className="h-12 bg-muted/60 rounded-xl" />
                    </div>
                    <div className="flex gap-2 pt-3 border-t border-border/40">
                      <div className="h-9 bg-muted/70 rounded-xl flex-1" />
                      <div className="h-9 bg-muted/70 rounded-xl flex-1" />
                    </div>
                  </div>
                ))
              ) : displayedAdmissions.length === 0 ? (
                <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50">
                  {lang === 'hi' ? 'कोई प्रवेश सूचना उपलब्ध नहीं है।' : 'No admissions found matching the selected filters.'}
                </div>
              ) : (
                displayedAdmissions.map((item) => (
                  <GovtJobCard
                    key={item.id}
                    job={item}
                    jobType="admission"
                    lang={lang}
                  />
                ))
              )}
            </div>
            
            {/* View All / View Less Controls for Admissions */}
            {!loading && admissions.length > INITIAL_ADMISSIONS_LIMIT && (
              <div className="mt-8 flex items-center justify-center">
                {!isAdmissionsExpanded ? (
                  <Button
                    type="button"
                    onClick={() => setIsAdmissionsExpanded(true)}
                    variant="outline"
                    size="lg"
                    className="rounded-2xl px-8 py-5 text-sm font-semibold border-emerald-500/30 hover:border-emerald-500 hover:bg-emerald-500/10 text-foreground dark:text-emerald-300 shadow-xs hover:shadow-md transition-all duration-200 flex items-center gap-2.5 cursor-pointer active:scale-95 group"
                  >
                    <GraduationCap className="w-4 h-4 text-emerald-500 group-hover:scale-110 transition-transform" />
                    <span>
                      {lang === 'hi'
                        ? 'सभी प्रवेश देखें'
                        : 'View All Admissions'}
                    </span>
                    <ChevronDown className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-y-0.5 transition-all" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    onClick={() => {
                      setIsAdmissionsExpanded(false);
                      const el = document.getElementById('admissions-section');
                      if (el) el.scrollIntoView({ behavior: 'smooth' });
                    }}
                    variant="ghost"
                    size="sm"
                    className="rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'hi'
                        ? 'कम दिखाएं'
                        : 'View Less'}
                    </span>
                  </Button>
                )}
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}

export function GovtJobsClient(props: {
  initialLatestJobs?: GovtJobItem[];
  initialAdmissions?: GovtJobItem[];
  initialLang?: GovtJobsLang;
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
