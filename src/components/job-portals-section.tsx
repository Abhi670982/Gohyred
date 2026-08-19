'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RefreshCw, AlertTriangle, ChevronLeft, ChevronRight,
  SlidersHorizontal, X, Upload,
  LayoutGrid, List, Activity, Clock
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { trackGAEvent } from '@/lib/analytics';
import PortalJobCard from '@/components/portal-job-card';
import { PortalUnifiedJob as PortalJobDTOV1 } from '@/lib/portal-fetcher/adapters/base-adapter';
import { parsePostedDate } from '@/lib/parse-posted-date';
import Link from 'next/link';
import { JobsErrorBoundary } from '@/components/error-boundary';
import { UpgradeModal } from '@/components/pricing/UpgradeModal';
import { fetchCurrentUser, fetchSavedJobs } from '@/lib/api-helper';

function matchesSkillToken(sk: string, jobText: string): boolean {
  const cleanSk = sk.toLowerCase().trim();
  if (!cleanSk) return true;
  if (jobText.includes(cleanSk)) return true;
  const baseTerm = cleanSk.replace(/\.(js|ts)$/i, '').replace(/\s*\([^)]*\)/g, '').replace(/s$/i, '').trim();
  if (baseTerm.length >= 2 && jobText.includes(baseTerm)) return true;
  return false;
}

// ─── Types & Config ───────────────────────────────────────────────────────────

interface PortalTab {
  id: string;
  label: string;
  dotColor: string;
  activeBg: string;
  activeBorder: string;
  activeText: string;
  gradient: string;
}

const PORTAL_TABS: PortalTab[] = [
  {
    id: 'all',
    label: 'All Portals',
    dotColor: 'bg-gradient-to-r from-indigo-500 to-purple-500',
    activeBg: 'bg-indigo-500/10',
    activeBorder: 'border-indigo-500/40',
    activeText: 'text-indigo-600 dark:text-indigo-400',
    gradient: 'from-indigo-500 to-purple-500',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    dotColor: 'bg-blue-500',
    activeBg: 'bg-blue-500/10',
    activeBorder: 'border-blue-500/40',
    activeText: 'text-blue-600 dark:text-blue-400',
    gradient: 'from-blue-500 to-blue-600',
  },
  {
    id: 'indeed',
    label: 'Indeed',
    dotColor: 'bg-violet-500',
    activeBg: 'bg-violet-500/10',
    activeBorder: 'border-violet-500/40',
    activeText: 'text-violet-600 dark:text-violet-400',
    gradient: 'from-violet-500 to-violet-600',
  },
  {
    id: 'internshala',
    label: 'Internshala',
    dotColor: 'bg-orange-500',
    activeBg: 'bg-orange-500/10',
    activeBorder: 'border-orange-500/40',
    activeText: 'text-orange-600 dark:text-orange-400',
    gradient: 'from-orange-500 to-amber-500',
  },
  {
    id: 'wellfound',
    label: 'Wellfound',
    dotColor: 'bg-teal-500',
    activeBg: 'bg-teal-500/10',
    activeBorder: 'border-teal-500/40',
    activeText: 'text-teal-600 dark:text-teal-400',
    gradient: 'from-teal-500 to-emerald-500',
  },
  {
    id: 'naukri',
    label: 'Naukri',
    dotColor: 'bg-emerald-500',
    activeBg: 'bg-emerald-500/10',
    activeBorder: 'border-emerald-500/40',
    activeText: 'text-emerald-600 dark:text-emerald-400',
    gradient: 'from-emerald-500 to-green-600',
  },
  {
    id: 'foundit',
    label: 'Foundit',
    dotColor: 'bg-rose-500',
    activeBg: 'bg-rose-500/10',
    activeBorder: 'border-rose-500/40',
    activeText: 'text-rose-600 dark:text-rose-400',
    gradient: 'from-rose-500 to-pink-600',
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
    <div className="rounded-2xl border border-border/60 bg-card/50 p-4 space-y-3 animate-pulse">
      <div className="flex items-start gap-2">
        <Skeleton className="w-9 h-9 rounded-xl flex-shrink-0" />
        <div className="flex-1 space-y-1.5">
          <Skeleton className="h-3 w-2/5 rounded" />
          <Skeleton className="h-4 w-3/4 rounded" />
        </div>
        <Skeleton className="h-5 w-16 rounded-full flex-shrink-0" />
      </div>
      <div className="flex gap-2">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-3 w-16 rounded" />
      </div>
      <div className="flex gap-1">
        <Skeleton className="h-4 w-12 rounded-md" />
        <Skeleton className="h-4 w-16 rounded-md" />
        <Skeleton className="h-4 w-10 rounded-md" />
      </div>
      <div className="flex justify-between items-center pt-1 border-t border-border/40">
        <Skeleton className="h-3 w-24 rounded" />
        <Skeleton className="h-7 w-16 rounded-lg" />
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
  viewMode: 'grid' | 'list';
  setViewMode: React.Dispatch<React.SetStateAction<'grid' | 'list'>>;
  combinedJobsCount?: number;
  /** Ranked "Match My Skills" results for the portals tab (null = normal browsing). */
  matchedJobs?: PortalJobDTOV1[] | null;
  isMatching?: boolean;
  onClearMatched?: () => void;
  /** Pagination over the complete ranked match set. */
  matchedPage?: number;
  matchedTotalPages?: number;
  onMatchedPageChange?: (page: number) => void;
  /** Plan-aware limit handler (FREE → upgrade, PRO → reset card). */
  onLimitReached?: (code?: string, message?: string) => void;
  hasUploadedResume?: boolean;
  isFilterDisabled?: boolean;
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
  viewMode,
  setViewMode,
  matchedJobs = null,
  isMatching = false,
  onClearMatched,
  matchedPage = 1,
  matchedTotalPages = 1,
  onMatchedPageChange,
  onLimitReached,
  hasUploadedResume = hasResume,
  isFilterDisabled = false,
}: JobPortalsSectionProps) {
  const [activePortal, setActivePortal] = useState('all');
  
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
  });
  const [portalLoading, setPortalLoading] = useState<Record<string, boolean>>({
    all: false,
    linkedin: false,
    indeed: false,
    internshala: false,
    wellfound: false,
    naukri: false,
    foundit: false,
  });
  const [portalErrors, setPortalErrors] = useState<Record<string, string | null>>({
    all: null,
    linkedin: null,
    indeed: null,
    internshala: null,
    wellfound: null,
    naukri: null,
    foundit: null,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);

  useEffect(() => {
    fetch('/api/user-plan/status')
      .then((r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((data) => {
        // Subscription data loaded successfully
      })
      .catch(() => {});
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
  const [sortBy, setSortBy] = useState<'postedAt' | 'salaryMin'>('postedAt');

  const lastFetchedKeys = useRef<Record<string, string>>({});
  const abortControllersRef = useRef<Record<string, AbortController | null>>({});

  const [totalJobsCount, setTotalJobsCount] = useState<number>(0);
  const [portalTotalCounts, setPortalTotalCounts] = useState<Record<string, number>>({});
  const [portalTotalPages, setPortalTotalPages] = useState<Record<string, number>>({});
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());

  useEffect(() => {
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
  }, []);

  const isUserWithoutResume = useMemo(() => !isLoggedOut && !hasUploadedResume, [isLoggedOut, hasUploadedResume]);
  const isPreviewUser = useMemo(() => isLoggedOut || isUserWithoutResume, [isLoggedOut, isUserWithoutResume]);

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

  const canShowPortalJobs = useMemo(() => Boolean(
    isPreviewUser || hasResume || (profileSkills && profileSkills.length > 0) || hasExplicitInput
  ), [isPreviewUser, hasResume, profileSkills, hasExplicitInput]);

  // ─── Preview/Restricted Dataset & Derived Category Subsets ────────────────
  const [previewAccessibleJobs, setPreviewAccessibleJobs] = useState<PortalJobDTOV1[]>([]);

  // Derived subsets for preview users from the 40-job accessible dataset
  const previewSubsets = useMemo(() => {
    if (!isPreviewUser) return null;
    const allJobs = previewAccessibleJobs;
    const getSubset = (src: string) => allJobs.filter(j => (j.source || '').toLowerCase() === src.toLowerCase());

    const linkedin = getSubset('linkedin');
    const indeed = getSubset('indeed');
    const naukri = getSubset('naukri');
    const internshala = getSubset('internshala');
    const foundit = getSubset('foundit');
    const wellfound = getSubset('wellfound');

    return {
      all: allJobs,
      linkedin,
      indeed,
      naukri,
      internshala,
      foundit,
      wellfound,
      counts: {
        all: allJobs.length,
        linkedin: linkedin.length,
        indeed: indeed.length,
        naukri: naukri.length,
        internshala: internshala.length,
        foundit: foundit.length,
        wellfound: wellfound.length,
      } as Record<string, number>
    };
  }, [isPreviewUser, previewAccessibleJobs]);

  const clearAllFilters = () => {
    trackGAEvent('job_filter', { filter_type: 'clear_all_portals', filter_value: 'true' });
    setSelectedJobType('');
    setSelectedExpLevel('');
    setRemoteOnly(false);
    setDatePosted('');
    setSelectedSkills([]);
    setSkillInput('');
  };

  const resolveTs = (job: PortalJobDTOV1): number => {
    if (!job.postedAtISO) return 0;
    const parsed = parsePostedDate(String(job.postedAtISO));
    if (parsed) return parsed.timestamp.getTime();
    const d = new Date(job.postedAtISO);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  };

  const rawJobs = useMemo(() => {
    let jobs: PortalJobDTOV1[] = [];
    if (isPreviewUser && previewSubsets) {
      const subset = previewSubsets[activePortal as keyof typeof previewSubsets] as PortalJobDTOV1[];
      jobs = Array.isArray(subset) ? subset : [];
    } else {
      jobs = portalJobs[activePortal] || [];
    }
    return [...jobs].sort((a, b) => resolveTs(b) - resolveTs(a));
  }, [isPreviewUser, previewSubsets, portalJobs, activePortal]);

  // Accurate pagination count per category
  const totalPagesCount = useMemo(() => {
    if (isPreviewUser && previewSubsets) {
      const subset = previewSubsets[activePortal as keyof typeof previewSubsets] as PortalJobDTOV1[];
      const totalItems = Array.isArray(subset) ? subset.length : 0;
      return Math.min(Math.ceil(totalItems / 20), 2) || 1;
    }
    const actualPages = portalTotalPages[activePortal] ?? 1;
    return actualPages;
  }, [isPreviewUser, previewSubsets, activePortal, portalTotalPages]);

  // Paged jobs for active portal & page
  const pagedJobs = useMemo(() => {
    if (isPreviewUser) {
      const start = (currentPage - 1) * 20;
      return rawJobs.slice(start, start + 20);
    }
    return rawJobs;
  }, [isPreviewUser, currentPage, rawJobs]);

  const hasPortalSidebarFilters = Boolean(selectedJobType || selectedExpLevel || remoteOnly || datePosted || selectedSkills.length > 0 || skillInput.trim());

  // Derived filtered jobs for local filtering when preview user or sidebar filters active
  const filteredPortalJobs = useMemo(() => {
    const listToFilter = isPreviewUser ? previewSubsets?.all || [] : pagedJobs;
    return listToFilter.filter((j) => {
      if (selectedJobType) {
        const typeStr = ((j as any).employmentType || (j as any).type || '').toLowerCase();
        if (!typeStr.includes(selectedJobType.toLowerCase())) return false;
      }
      if (selectedExpLevel) {
        const expStr = ((j as any).experience || (j as any).experienceLevel || '').toLowerCase();
        if (!expStr.includes(selectedExpLevel.toLowerCase())) return false;
      }
      if (remoteOnly) {
        const isRem = (j as any).isRemote || (j.location && j.location.toLowerCase().includes('remote'));
        if (!isRem) return false;
      }
      if (datePosted && j.postedAtISO) {
        const parsed = parsePostedDate(String(j.postedAtISO));
        if (parsed) {
          const diffMs = Date.now() - parsed.timestamp.getTime();
          if (datePosted === '24h' && diffMs > 24 * 3600 * 1000) return false;
          if (datePosted === '3d' && diffMs > 3 * 24 * 3600 * 1000) return false;
          if (datePosted === '7d' && diffMs > 7 * 24 * 3600 * 1000) return false;
        }
      }
      if (selectedSkills.length > 0) {
        const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
        const matchesAny = selectedSkills.some((sk) => matchesSkillToken(sk, jobText));
        if (!matchesAny) return false;
      } else if (skillInput.trim()) {
        const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
        if (!matchesSkillToken(skillInput.trim(), jobText)) return false;
      }
      return true;
    });
  }, [isPreviewUser, previewSubsets, pagedJobs, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput]);

  // When "Match My Skills" results are present, show those (filtered by activePortal & sidebar filters).
  // Otherwise, if preview user OR sidebar filters active, show locally filtered page jobs; else show standard paged jobs.
  const displayJobs = useMemo(() => {
    if (!canShowPortalJobs) return [];
    if (matchedJobs && matchedJobs.length > 0) {
      let filtered = activePortal === 'all'
        ? matchedJobs
        : matchedJobs.filter((j) => (j.source || '').toLowerCase().includes(activePortal.toLowerCase()));

      if (hasPortalSidebarFilters) {
        filtered = filtered.filter((j) => {
          if (selectedJobType) {
            const typeStr = ((j as any).employmentType || (j as any).type || '').toLowerCase();
            if (!typeStr.includes(selectedJobType.toLowerCase())) return false;
          }
          if (selectedExpLevel) {
            const expStr = ((j as any).experience || (j as any).experienceLevel || '').toLowerCase();
            if (!expStr.includes(selectedExpLevel.toLowerCase())) return false;
          }
          if (remoteOnly) {
            const isRem = (j as any).isRemote || (j.location && j.location.toLowerCase().includes('remote'));
            if (!isRem) return false;
          }
          if (datePosted && j.postedAtISO) {
            const parsed = parsePostedDate(String(j.postedAtISO));
            if (parsed) {
              const diffMs = Date.now() - parsed.timestamp.getTime();
              if (datePosted === '24h' && diffMs > 24 * 3600 * 1000) return false;
              if (datePosted === '3d' && diffMs > 3 * 24 * 3600 * 1000) return false;
              if (datePosted === '7d' && diffMs > 7 * 24 * 3600 * 1000) return false;
            }
          }
          if (selectedSkills.length > 0) {
            const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
            const matchesAny = selectedSkills.some((sk) => matchesSkillToken(sk, jobText));
            if (!matchesAny) return false;
          } else if (skillInput.trim()) {
            const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
            if (!matchesSkillToken(skillInput.trim(), jobText)) return false;
          }
          return true;
        });
      }
      return filtered;
    }
    return (isPreviewUser || hasPortalSidebarFilters) ? filteredPortalJobs : pagedJobs;
  }, [canShowPortalJobs, matchedJobs, activePortal, isPreviewUser, hasPortalSidebarFilters, filteredPortalJobs, pagedJobs, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput]);

  const effectiveTotalCount = useMemo(() => {
    if (!canShowPortalJobs) return 0;
    if (matchedJobs && matchedJobs.length > 0) return displayJobs.length;
    if (isPreviewUser || hasPortalSidebarFilters) return displayJobs.length;
    const count = portalTotalCounts[activePortal] ?? totalJobsCount ?? 0;
    return isLoggedOut ? Math.min(count, 40) : count;
  }, [canShowPortalJobs, matchedJobs, displayJobs.length, isPreviewUser, hasPortalSidebarFilters, portalTotalCounts, activePortal, totalJobsCount, isLoggedOut]);

  const fetchSinglePortal = useCallback(async (
    portal: string,
    kw: string,
    loc: string,
    optSkills: boolean,
    pageNum = 1,
    forceRefresh = false
  ) => {
    if (isPreviewUser && pageNum > 2) return;
    const effectivePageNum = isPreviewUser ? Math.min(pageNum, 2) : pageNum;
    const skillsQuery = selectedSkills.length > 0
      ? selectedSkills.join(",")
      : skillInput.trim();
    const jobTypeStr = selectedJobType;
    const expStr = selectedExpLevel;
    const datePostedStr = datePosted;
    const queryKey = `${kw}::${loc}::${skillsQuery}::${effectivePageNum}::${jobTypeStr}::${expStr}::${remoteOnly}::${datePostedStr}`;
    const PORTAL_CACHE_PREFIX = 'gohyred_portal_cache_';
    const cacheKey = `${PORTAL_CACHE_PREFIX}${portal}_${kw}_${loc}_${skillsQuery}_p${effectivePageNum}_${jobTypeStr}_${expStr}_${remoteOnly}_${datePostedStr}`;

    if (isPreviewUser) {
      // For preview users, populate the shared 40-job preview dataset from Page 1 + Page 2
      const paramsP1 = new URLSearchParams({ portal: 'all', location: loc.trim() || 'India', page: '1', limit: '20' });
      const paramsP2 = new URLSearchParams({ portal: 'all', location: loc.trim() || 'India', page: '2', limit: '20' });
      if (kw.trim()) { paramsP1.append('keyword', kw.trim()); paramsP2.append('keyword', kw.trim()); }
      if (skillsQuery) { paramsP1.append('skills', skillsQuery); paramsP2.append('skills', skillsQuery); }

      try {
        setPortalLoading(prev => ({ ...prev, all: true }));
        const [res1, res2] = await Promise.all([
          fetch(`/api/portal-jobs?${paramsP1}`),
          fetch(`/api/portal-jobs?${paramsP2}`)
        ]);
        const data1 = await res1.json();
        const data2 = await res2.json();
        const jobs1: PortalJobDTOV1[] = data1.success ? (data1.jobs || data1.data || []) : [];
        const jobs2: PortalJobDTOV1[] = data2.success ? (data2.jobs || data2.data || []) : [];
        const combined = [...jobs1, ...jobs2];
        setPreviewAccessibleJobs(combined);
        setPortalJobs(prev => ({ ...prev, all: combined }));
      } catch (err: any) {
        if (err.name === 'AbortError') return;
      } finally {
        setPortalLoading(prev => ({ ...prev, all: false }));
      }
      return;
    }
    
    if (!forceRefresh) {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          const { jobs, totalJobs, totalPages, timestamp } = JSON.parse(cached);
          const isFresh = (Date.now() - timestamp) < 5 * 60 * 1000;
          
          if (isFresh && Array.isArray(jobs) && jobs.length > 0) {
            const cachedCount = typeof totalJobs === 'number' ? totalJobs : jobs.length;
            setPortalJobs(prev => ({ ...prev, [portal]: jobs }));
            setPortalTotalCounts(prev => ({ ...prev, [portal]: cachedCount }));
            setPortalTotalPages(prev => ({ ...prev, [portal]: totalPages || 1 }));
            if (portal === activePortal) {
              setTotalJobsCount(cachedCount);
            }
            setPortalLoading(prev => ({ ...prev, [portal]: false }));
            setPortalErrors(prev => ({ ...prev, [portal]: null }));
            lastFetchedKeys.current[portal] = queryKey;
            return;
          }
        } catch {
          // ignore parsing errors
        }
      }

      if (lastFetchedKeys.current[portal] === queryKey) {
        return;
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
      page: effectivePageNum.toString(),
      limit: '20',
    });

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

      if (data.success) {
        if (lastFetchedKeys.current[portal] !== queryKey) return;
        const jobsList: PortalJobDTOV1[] = data.jobs || data.data || [];
        const count = typeof data.totalJobs === 'number' ? data.totalJobs : jobsList.length;
        setPortalJobs(prev => ({ ...prev, [portal]: jobsList }));
        setPortalTotalCounts(prev => ({ ...prev, [portal]: count, ...(data.portalCounts || {}) }));
        setPortalTotalPages(prev => ({ ...prev, [portal]: data.totalPages || 1 }));
        if (portal === activePortal) {
          setTotalJobsCount(count);
        }
        
        if (jobsList.length > 0) {
          sessionStorage.setItem(cacheKey, JSON.stringify({
            jobs: jobsList,
            totalJobs: count,
            totalPages: data.totalPages || 1,
            timestamp: Date.now()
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
  }, [activePortal, selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput, isPreviewUser, isUserWithoutResume]);

  const triggerFetch = useCallback((
    targetPortal: string,
    kw: string,
    loc: string,
    optSkills: boolean,
    pageNum = 1,
    forceRefresh = false
  ) => {
    if (!canShowPortalJobs) return;
    if (isPreviewUser && pageNum > 2) return;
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
  }, [canShowPortalJobs, isPreviewUser, fetchSinglePortal]);

  const effectiveLocation = locationInput;

  useEffect(() => {
    triggerFetch(activePortal, keyword, effectiveLocation, false, currentPage);
  }, [activePortal, keyword, effectiveLocation, currentPage, triggerFetch]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedJobType, selectedExpLevel, remoteOnly, datePosted, selectedSkills, skillInput]);

  useEffect(() => {
    const currentControllers = abortControllersRef.current;
    return () => {
      Object.values(currentControllers).forEach(ctrl => ctrl?.abort());
    };
  }, []);

  const handleTabChange = (portalId: string) => {
    if (portalId === activePortal) return;
    setActivePortal(portalId);
    setCurrentPage(1);
  };

  const doRefresh = () => {
    const PORTAL_CACHE_PREFIX = 'gohyred_portal_cache_';
    const portalsToFetch = activePortal === 'all' ? ['all'] : [activePortal];

    portalsToFetch.forEach(p => {
      delete lastFetchedKeys.current[p];
      
      const skillsQuery = selectedSkills.length > 0 ? selectedSkills.join(",") : skillInput.trim();
      const effectivePageNum = isPreviewUser ? Math.min(currentPage, 2) : currentPage;
      const cacheKey = `${PORTAL_CACHE_PREFIX}${p}_${keyword}_${effectiveLocation}_${skillsQuery}_p${effectivePageNum}_${selectedJobType}_${selectedExpLevel}_${remoteOnly}_${datePosted}`;
      sessionStorage.removeItem(cacheKey);

      if (abortControllersRef.current[p]) {
        abortControllersRef.current[p]?.abort();
        abortControllersRef.current[p] = null;
      }
    });

    triggerFetch(activePortal, keyword, effectiveLocation, false, 1, true);
  };

  const isAnyLoading = useMemo(() => {
    if (isMatching) return true;
    return portalLoading[activePortal] || false;
  }, [isMatching, portalLoading, activePortal]);

  const portalErrorMessage = useMemo(() => {
    return portalErrors[activePortal] || null;
  }, [portalErrors, activePortal]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
      
      {/* ─── 1. Left Filtering Sidebar ──────────────────────────────────────── */}
      <aside className={cn(
        "lg:col-span-1 space-y-6 card-premium p-5",
        mobileFilters ? "fixed inset-0 z-40 bg-background/95 backdrop-blur-md p-6 overflow-y-auto block space-y-6" : (filtersCollapsed ? "hidden" : "hidden lg:block")
      )}>
        <div className="flex items-center justify-between lg:hidden mb-2">
          <h3 className="font-bold">Filters</h3>
          <Button size="icon" variant="ghost" onClick={() => setMobileFilters(false)}>
            <X className="w-5 h-5" />
          </Button>
        </div>

        {/* 1. Filter by Skills */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Filter by Skills</h4>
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

        <Separator />

        {/* 2. Job Type */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Job Type</h4>
          <div className="space-y-2.5">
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
                <Label htmlFor={`portal-type-${type.value}`} className="text-xs font-semibold cursor-pointer select-none">
                  {type.label}
                </Label>
              </div>
            ))}
          </div>
        </div>

        <Separator />

        {/* 3. Experience Level */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Experience Level</h4>
          <div className="space-y-2.5">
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
                <Label htmlFor={`portal-lvl-${lvl.value}`} className="text-xs font-semibold cursor-pointer select-none">
                  {lvl.label}
                </Label>
              </div>
            ))}
          </div>
        </div>

        <Separator />

        {/* 4. Remote Only */}
        <div className="flex items-center justify-between">
          <div>
            <Label htmlFor="portal-remote-toggle" className="text-xs font-bold cursor-pointer select-none">Remote Only</Label>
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

        {/* 5. Date Posted */}
        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Date Posted</h4>
          <div className="space-y-2.5">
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
                <Label htmlFor={`portal-date-${item.value}`} className="text-xs font-semibold cursor-pointer select-none">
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
              <Label htmlFor="portal-date-all" className="text-xs font-semibold cursor-pointer select-none">
                Any Time
              </Label>
            </div>
          </div>
        </div>

        <Separator />

        {/* 6. Reset All Filters */}
        <Button onClick={clearAllFilters} variant="outline" className="w-full rounded-xl text-xs h-9 font-medium">
          Reset All Filters
        </Button>
      </aside>

      {/* ─── 2. Right Content feed ─────────────────────────────────────────── */}
      <div className={cn("space-y-4", filtersCollapsed ? "lg:col-span-4" : "lg:col-span-3")}>
        
        {/* Toolbar row matching Careers */}
        <div className="flex items-center justify-between bg-card/60 backdrop-blur-md p-3 rounded-2xl border border-border/85 shadow-sm">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => setMobileFilters(true)}
            className="lg:hidden rounded-xl gap-1.5 h-9 text-xs"
          >
            <SlidersHorizontal className="w-4 h-4" />
            Filters
          </Button>

          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => setFiltersCollapsed(!filtersCollapsed)}
            className="hidden lg:flex rounded-xl gap-1.5 h-9 text-xs"
          >
            <SlidersHorizontal className="w-4 h-4" />
            {filtersCollapsed ? 'Show Filters' : 'Hide Filters'}
          </Button>

          <p className="text-xs text-muted-foreground font-semibold">
            {canShowPortalJobs ? (
              <><strong className="text-foreground text-sm">{effectiveTotalCount.toLocaleString()}</strong> jobs{isLoggedOut ? ' (Public Preview)' : ''}</>
            ) : (
              <span>Upload your resume to see matched jobs</span>
            )}
          </p>

          <div className="flex items-center gap-3.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="rounded-xl border-border h-9 font-medium gap-1 text-xs select-none hover:bg-accent touch-auto">
                  Sort: {sortBy === 'postedAt' ? 'Latest' : 'Salary (Min)'}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 p-1.5 rounded-xl">
                <DropdownMenuCheckboxItem
                  checked={sortBy === 'postedAt'}
                  onCheckedChange={() => setSortBy('postedAt')}
                  className="rounded-lg text-xs cursor-pointer"
                >
                  Latest Posted
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={sortBy === 'salaryMin'}
                  onCheckedChange={() => setSortBy('salaryMin')}
                  className="rounded-lg text-xs cursor-pointer"
                >
                  Salary Range (Min)
                </DropdownMenuCheckboxItem>
              </DropdownMenuContent>
            </DropdownMenu>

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

        {/* Portal selection tabs — hidden while ranked match results are shown */}
        {(!matchedJobs || matchedJobs.length === 0) && (
        <>
        <div className="flex items-center justify-between gap-2">
          <div className="flex overflow-x-auto gap-2 pb-2 flex-1 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            {PORTAL_TABS.map((tab) => {
              const isActive = tab.id === activePortal;
              const tabCount = isPreviewUser ? (previewSubsets?.counts[tab.id] ?? 0) : portalTotalCounts[tab.id];

              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  aria-pressed={isActive}
                  className={cn(
                    'flex flex-shrink-0 whitespace-nowrap items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all duration-200',
                    'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
                    isActive
                      ? `${tab.activeBg} ${tab.activeBorder} ${tab.activeText} shadow-sm`
                      : 'border-border/60 bg-card/50 text-muted-foreground hover:border-border hover:bg-card hover:text-foreground'
                  )}
                >
                  <span className={cn(
                    'flex-shrink-0',
                    tab.id === 'all'
                      ? `w-2 h-2 rounded-full bg-gradient-to-r ${tab.gradient} ${isActive ? '' : 'opacity-50'}`
                      : `w-2 h-2 rounded-full ${tab.dotColor} ${isActive ? 'animate-pulse' : 'opacity-40'}`
                  )} />
                  {tab.label}
                  {!isAnyLoading && tabCount !== undefined && tabCount > 0 && (
                    <span className={cn(
                      'px-1.5 py-0 rounded-full text-[10px] font-bold ml-1',
                      isActive ? `${tab.activeBg} ${tab.activeText}` : 'bg-muted text-muted-foreground'
                    )}>
                      {tabCount.toLocaleString()}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <Button
            variant="ghost" size="sm"
            onClick={doRefresh}
            disabled={isAnyLoading}
            className="h-8 px-2.5 mb-2 rounded-xl text-xs gap-1.5 text-muted-foreground hover:text-foreground flex-shrink-0"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', isAnyLoading && 'animate-spin')} />
          </Button>
        </div>
        </>
        )}

        {/* Main listing container */}
        <div className="rounded-2xl border border-border/70 bg-card/30 p-4 min-h-[320px]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-end gap-3 mb-4">
            {!isAnyLoading && displayJobs.length > 0 && totalPagesCount > 1 && (!matchedJobs || matchedJobs.length === 0) && (
              <span className="text-[10px] text-muted-foreground font-semibold">
                Page {currentPage} of {totalPagesCount}
              </span>
            )}
          </div>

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

          {matchedJobs && matchedJobs.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 p-3 rounded-xl bg-indigo-500/5 border border-indigo-500/20 text-xs">
              <span className="text-indigo-600 dark:text-indigo-400 font-semibold min-w-0 flex-1">
                Live portal jobs ranked by your skills{matchedTotalPages > 1
                  ? ` — Page ${matchedPage} of ${matchedTotalPages}`
                  : ''}
              </span>
              {onClearMatched && (
                <Button variant="outline" size="sm" onClick={onClearMatched} className="rounded-lg h-8 text-xs gap-1 flex-shrink-0 w-full sm:w-auto">
                  <X className="w-3.5 h-3.5" /> Back to browsing
                </Button>
              )}
            </div>
          )}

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
                    key={`${activePortal}-${currentPage}-${viewMode}-${selectedJobType}-${selectedExpLevel}-${remoteOnly}-${datePosted}-${selectedSkills.join(',')}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2 }}
                    className={cn('grid gap-4', viewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1')}
                  >
                    {displayJobs.map((job, i) => (
                      <PortalJobCard
                        key={`${job.id || `${job.title}-${i}`}`}
                        job={job}
                        index={i}
                        userId={currentUser?._id}
                        initialIsSaved={job.id ? savedJobIds.has(job.id) : false}
                        hasUploadedResume={hasUploadedResume}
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
                    ))}
                  </motion.div>
                </AnimatePresence>
                
                {isAnyLoading && (
                  <div className={cn('grid gap-4 mt-4', viewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1')}>
                    {Array.from({ length: 2 }).map((_, i) => (
                      <PortalJobSkeleton key={`loading-more-${i}`} />
                    ))}
                  </div>
                )}
              </div>
            ) : isAnyLoading ? (
              <div className={cn('grid gap-4', viewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1')}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <PortalJobSkeleton key={i} />
                ))}
              </div>
            ) : (matchedJobs && !isMatching) ? (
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
                {onClearMatched && (
                  <Button onClick={onClearMatched} variant="outline" className="rounded-xl text-xs gap-1 w-full sm:w-auto">
                    <X className="w-3.5 h-3.5" /> Back to browsing
                  </Button>
                )}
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
            ) : (activePortal === 'foundit' || activePortal === 'naukri') ? (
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

          {matchedJobs && matchedJobs.length > 0 && matchedTotalPages > 1 && onMatchedPageChange && (
            <div className="flex items-center justify-between pt-5 border-t border-border/70 mt-5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onMatchedPageChange(Math.max(matchedPage - 1, 1))}
                disabled={matchedPage <= 1}
                className="rounded-xl gap-1"
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </Button>
              <span className="text-xs text-muted-foreground font-semibold">
                Page {matchedPage} of {matchedTotalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onMatchedPageChange(Math.min(matchedPage + 1, matchedTotalPages))}
                disabled={matchedPage >= matchedTotalPages}
                className="rounded-xl gap-1"
              >
                Next <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}

          {!isAnyLoading && displayJobs.length > 0 && totalPagesCount > 1 && (!matchedJobs || matchedJobs.length === 0) && (
            <div className="flex items-center justify-between pt-6 border-t border-border/70 mt-6">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage === 1}
                className="rounded-xl gap-1"
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </Button>
              <span className="text-xs text-muted-foreground font-semibold">
                Page {currentPage} of {totalPagesCount}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPagesCount))}
                disabled={currentPage === totalPagesCount}
                className="rounded-xl gap-1"
              >
                Next <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      <UpgradeModal open={showUpgradeModal} onClose={() => setShowUpgradeModal(false)} />
    </div>
  );
}
