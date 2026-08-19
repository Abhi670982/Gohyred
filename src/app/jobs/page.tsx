'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import Link from 'next/link';
import {
  Search, SlidersHorizontal, X, MapPin,
  LayoutGrid, List, Target, Sparkles,
  Building2, AlertTriangle, Check,
  Activity, ArrowRight, ArrowLeft, Globe, Upload, FileText, Loader2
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
import { MatchMySkillsRequirementModal, MatchMySkillsRequirementReason } from '@/components/match-my-skills-requirement-modal';
import { cn } from '@/lib/utils';
import { trackGAEvent } from '@/lib/analytics';
import {
  fetchCurrentUser,
  fetchProfile,
  fetchSavedJobs,
  fetchApplications,
  safeJsonResponse,
  DbUser,
  DbJob,
  DbSavedJob,
  DbProfile,
  DbApplication
} from '@/lib/api-helper';
import { PortalUnifiedJob } from '@/lib/portal-fetcher/adapters/base-adapter';

// Convert a /api/jobs DbJob into the PortalUnifiedJob shape used by the
// portals section, so "Match My Skills" results can render in the portals tab.
// Convert a job object (from /api/jobs or /api/portal-jobs) into the PortalUnifiedJob shape
function toPortalJob(j: any): PortalUnifiedJob {
  const jobId = j.id || j._id || j.sourceId || String(Math.random());
  return {
    sourceId: j.sourceId || jobId,
    id: jobId,
    source: (j.source as PortalUnifiedJob['source']) || 'linkedin',
    sourceUrl: j.sourceUrl || j.applyUrl || '',
    applyUrl: j.applyUrl || j.sourceUrl || null,
    title: j.title || '',
    company: j.company || '',
    logo: j.logo || j.companyLogo || null,
    location: j.location || '',
    isRemote: Boolean(j.isRemote || j.locationType === 'remote' || (j.location && j.location.toLowerCase().includes('remote'))),
    employmentType: (j.employmentType || j.type) ?? null,
    experience: (j.experience || j.experienceLevel) ?? null,
    salary: j.salary || '',
    salaryMin: j.salaryMin ?? null,
    salaryMax: j.salaryMax ?? null,
    description: j.description || '',
    postedDate: j.postedDate || (j.postedAtDate ? new Date(j.postedAtDate).toISOString() : null),
    postedAtISO: j.postedAtISO || j.postedDate || (j.postedAtDate ? new Date(j.postedAtDate).toISOString() : null),
    skills: j.skills || [],
    matchedSkills: j.matchedSkills || [],
  };
}

function matchesSkillToken(sk: string, jobText: string): boolean {
  const cleanSk = sk.toLowerCase().trim();
  if (!cleanSk) return true;
  if (jobText.includes(cleanSk)) return true;
  const baseTerm = cleanSk.replace(/\.(js|ts)$/i, '').replace(/\s*\([^)]*\)/g, '').replace(/s$/i, '').trim();
  if (baseTerm.length >= 2 && jobText.includes(baseTerm)) return true;
  return false;
}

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

function PremiumJobsLoader() {
  const [msgIndex, setMsgIndex] = useState(0);
  const [mounted, setMounted] = useState(false);
  const loadingMessages = [
    "Checking Company Careers...",
    "Matching your skills...",
    "Ranking opportunities...",
    "Building personalized recommendations...",
    "Scanning Wellfound startup boards...",
    "Aggregating job listings...",
    "Filtering roles based on experience..."
  ];

  // Map messages to current active source indices
  // Sources: 0: Wellfound, 1: Company Careers, 2: Aggregator
  const getActiveSourceIndex = (msg: string): number => {
    const s = msg.toLowerCase();
    if (s.includes('wellfound')) return 0;
    if (s.includes('company') || s.includes('careers')) return 1;
    if (s.includes('aggregat')) return 2;
    return -1;
  };

  useEffect(() => {
    setMounted(true);
    const timer = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % loadingMessages.length);
    }, 1500);
    return () => clearInterval(timer);
  }, [loadingMessages.length]);

  const currentMsg = loadingMessages[msgIndex];
  const activeSourceIdx = getActiveSourceIndex(currentMsg);

  const sources = [
    { name: 'Wellfound', color: 'text-teal-500 bg-teal-500/10 border-teal-500/20' },
    { name: 'Company Careers', color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20' },
    { name: 'Aggregator', color: 'text-pink-500 bg-pink-500/10 border-pink-500/20' },
  ];

  return (
    <div className="col-span-full card-premium p-8 sm:p-12 flex flex-col items-center justify-center min-h-[450px] relative overflow-hidden bg-gradient-to-br from-card/30 via-primary/5 to-card/30 border border-border/80 rounded-3xl">
      {/* Background Subtle Grid / Ambient Glow */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(99,102,241,0.12),rgba(255,255,255,0))]" />
      
      {/* Moving scanner line */}
      <motion.div
        className="absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary/40 to-transparent z-10"
        initial={{ top: "0%" }}
        animate={{ top: "100%" }}
        transition={{
          duration: 3,
          repeat: Infinity,
          ease: "easeInOut"
        }}
      />

      {/* Floating Particles / Nodes */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none opacity-40">
        {mounted && Array.from({ length: 12 }).map((_, i) => (
          <motion.div
            key={i}
            className="absolute rounded-full bg-primary/20"
            style={{
              width: Math.random() * 8 + 4,
              height: Math.random() * 8 + 4,
              left: `${Math.random() * 100}%`,
              top: `${Math.random() * 100}%`,
            }}
            animate={{
              y: [0, -40, 0],
              x: [0, Math.random() * 20 - 10, 0],
              opacity: [0.2, 0.8, 0.2],
            }}
            transition={{
              duration: 4 + Math.random() * 4,
              repeat: Infinity,
              ease: "easeInOut",
              delay: Math.random() * 2,
            }}
          />
        ))}
      </div>

      {/* Core AI Visualization */}
      <div className="relative z-10 flex flex-col items-center max-w-md w-full text-center space-y-8">
        
        {/* Animated circular loader */}
        <div className="relative w-32 h-32 flex items-center justify-center">
          <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
            {/* Outer track */}
            <circle
              cx="50"
              cy="50"
              r="42"
              className="stroke-muted/30"
              strokeWidth="3.5"
              fill="none"
            />
            {/* Pulsing trace progress */}
            <motion.circle
              cx="50"
              cy="50"
              r="42"
              className="stroke-primary"
              strokeWidth="4"
              fill="none"
              strokeDasharray="263.8"
              animate={{
                strokeDashoffset: [263.8, 0, 263.8],
                stroke: ["oklch(0.53 0.24 258)", "oklch(0.58 0.24 272)", "oklch(0.53 0.24 258)"]
              }}
              transition={{
                duration: 3,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
            {/* Inner Ring */}
            <circle
              cx="50"
              cy="50"
              r="34"
              className="stroke-purple-500/10 dark:stroke-purple-500/20"
              strokeWidth="1.5"
              fill="none"
            />
          </svg>
          
          {/* Central Pulsing Dot */}
          <div className="absolute inset-0 flex items-center justify-center">
            <motion.div
              className="w-14 h-14 rounded-full bg-gradient-to-tr from-primary to-purple-600 flex items-center justify-center shadow-[0_0_25px_rgba(99,102,241,0.4)]"
              animate={{
                scale: [0.95, 1.05, 0.95],
                boxShadow: [
                  "0 0 15px rgba(99,102,241,0.3)",
                  "0 0 30px rgba(139,92,246,0.5)",
                  "0 0 15px rgba(99,102,241,0.3)"
                ]
              }}
              transition={{
                duration: 2,
                repeat: Infinity,
                ease: "easeInOut"
              }}
            >
              <Activity className="w-6 h-6 text-white animate-pulse" />
            </motion.div>
          </div>
        </div>

        {/* Text Area */}
        <div className="space-y-2">
          <h3 className="text-xl font-bold tracking-tight text-foreground" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>
            Unified Search in Progress
          </h3>
          <p className="text-xs text-muted-foreground font-semibold">
            Searching across multiple job sources...
          </p>
        </div>

        {/* Rotating Message & Current Portal Indicator */}
        <div className="w-full space-y-4">
          <div className="h-7 flex items-center justify-center overflow-hidden">
            <AnimatePresence mode="wait">
              <motion.p
                key={msgIndex}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.25, ease: "easeOut" }}
                className="text-sm text-primary font-bold tracking-wide"
              >
                {currentMsg}
              </motion.p>
            </AnimatePresence>
          </div>

          {/* Sequential Sources Progress Animation */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {sources.map((src, idx) => {
              const isActive = activeSourceIdx === idx || (activeSourceIdx === -1 && idx === msgIndex % 5);
              return (
                <div
                  key={src.name}
                  className={cn(
                    "text-[10px] uppercase font-bold px-2.5 py-1 rounded-full border transition-all duration-300 flex items-center gap-1.5",
                    isActive 
                      ? `${src.color} scale-105 opacity-100 shadow-sm`
                      : "opacity-40 border-transparent bg-transparent text-muted-foreground"
                  )}
                >
                  <span className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    isActive ? "bg-current animate-ping" : "bg-muted-foreground"
                  )} />
                  {src.name}
                </div>
              );
            })}
          </div>
        </div>

        {/* Modern progress track */}
        <div className="w-full max-w-xs space-y-1">
          <div className="w-full h-1 bg-muted/60 rounded-full overflow-hidden relative">
            <motion.div
              className="absolute top-0 bottom-0 left-0 bg-gradient-to-r from-primary via-purple-500 to-primary rounded-full"
              initial={{ width: "0%" }}
              animate={{ width: "100%" }}
              transition={{
                duration: 4,
                repeat: Infinity,
                ease: "easeInOut"
              }}
            />
          </div>
          <div className="flex justify-between text-[9px] text-muted-foreground/80 font-bold uppercase tracking-wider px-1">
            <span>Query Sent</span>
            <span>Gathering</span>
            <span>Filtering</span>
          </div>
        </div>

      </div>
    </div>
  );
}

function PortalStatusText() {
  const [index, setIndex] = useState(0);
  const statuses = [
    "Checking Company Careers...",
    "Syncing Wellfound startup database...",
    "Scanning Google, Stripe, Vercel careers...",
    "Crawling company career pages...",
    "Filtering openings against your skills...",
    "Structuring unified search results..."
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      setIndex(prev => (prev + 1) % statuses.length);
    }, 700);
    return () => clearInterval(interval);
  }, [statuses.length]);

  return (
    <motion.span
      key={index}
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -5 }}
      transition={{ duration: 0.2 }}
    >
      {statuses[index]}
    </motion.span>
  );
}

// ── In-memory jobs cache (module scope) ─────────────────────────────────────
// Keyed by the /api/jobs query string. Lives for the lifetime of the browser
// tab: it survives client-side navigation (component unmount → remount) so
// returning to this page reuses cached results WITHOUT refetching, but it is
// NOT persisted to sessionStorage/localStorage, so a browser refresh or a
// freshly opened tab always fetches fresh data.
const JOBS_CACHE_PREFIX = 'gohyred_jobs_cache_';
type CachedJobsData = { jobs: DbJob[]; total: number; totalPages: number };
const jobsMemoryCache = new Map<string, CachedJobsData>();

// In-flight /api/jobs requests per query string, so concurrent calls for the
// same query (e.g. the optimistic fetch + the post-profile default fetch)
// share one network request instead of firing duplicates.
const jobsInFlight = new Map<string, Promise<void>>();

export default function JobsPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true); // true on mount — resolved instantly from cache or after fetch
  const [isSearching, setIsSearching] = useState(false);
  const [isManualSearching, setIsManualSearching] = useState(false); // Only for user-initiated searches
  const [profileLoading, setProfileLoading] = useState(true);
  const [user, setUser] = useState<DbUser | null>(null);
  const [profile, setProfile] = useState<DbProfile | null>(null);
  const [jobs, setJobs] = useState<DbJob[]>([]);
  const [totalJobsCount, setTotalJobsCount] = useState(0);
  const [totalPortalJobsCount, setTotalPortalJobsCount] = useState(0);
  const [combinedJobsCount, setCombinedJobsCount] = useState(0);
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());

  // Pagination states
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Input states
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const [activeLocation, setActiveLocation] = useState('');
  const [isQuerySelected, setIsQuerySelected] = useState(true);
  const [isLocationSelected, setIsLocationSelected] = useState(true);
  const [roleError, setRoleError] = useState(false);
  const [locationError, setLocationError] = useState(false);
  const [skillSearch, setSkillSearch] = useState('');

  // Layout states
  const [mobileFilters, setMobileFilters] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [activeTab, setActiveTab] = useState<'careers' | 'portals'>('careers');
  const [sortBy, setSortBy] = useState<'latest' | 'oldest'>('latest');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');

  // Filter states
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selectedJobTypes, setSelectedJobTypes] = useState<string[]>([]);
  const [selectedExpLevels, setSelectedExpLevels] = useState<string[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [datePosted, setDatePosted] = useState<string>('');
  const [remoteOnly, setRemoteOnly] = useState(false);

  // AI Matching States
  const [matching, setMatching] = useState(false);
  // Ranked "Match My Skills" results for the Live Job Portals tab (null = browsing).
  const [portalMatchedJobs, setPortalMatchedJobs] = useState<PortalUnifiedJob[] | null>(null);
  // Pagination metadata for the complete ranked portal match set.
  const [portalMatchedMeta, setPortalMatchedMeta] = useState<{ total: number; totalPages: number; page: number } | null>(null);
  // Query string used for the current portal match, reused when paginating.
  const portalMatchQueryRef = useRef('');
  const activeMatchSkillsRef = useRef('');
  const isMatchSkillsActiveRef = useRef(false);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Auto-dismiss toast after 5 seconds
  useEffect(() => {
    if (showSuccessToast) {
      // Clear any existing timeout
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
      // Set new 5-second auto-dismiss
      toastTimeoutRef.current = setTimeout(() => {
        setShowSuccessToast(false);
      }, 5000);
    }
    return () => {
      if (toastTimeoutRef.current) {
        clearTimeout(toastTimeoutRef.current);
      }
    };
  }, [showSuccessToast]);

  const [filtersCollapsed, setFiltersCollapsed] = useState(false);
  const [skillWarning, setSkillWarning] = useState(false);
  /**
   * relevanceMode = true when the user has activated "Match My Skills".
   * Controls whether sortBy is treated as 'relevance' (tier→score→date)
   * or 'latest' (pure postedAtDate DESC).
   * Reset to false whenever the user explicitly selects a different sort.
   */
  const [relevanceMode, setRelevanceMode] = useState(false);

  // Usage tracking and Modals
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [usageStats, setUsageStats] = useState<any>(null);
  const [isPro, setIsPro] = useState(false);
  // Free limit → Upgrade to Pro modal · Pro limit → reset card
  const [upgradeInfo, setUpgradeInfo] = useState<{ title?: string; subtitle?: string; featureName?: string } | null>(null);
  const [showProLimitCard, setShowProLimitCard] = useState(false);
  const [proLimitInfo, setProLimitInfo] = useState<{ title?: string; description?: string; resetLabel?: string } | null>(null);
  const [matchRequirementReason, setMatchRequirementReason] = useState<MatchMySkillsRequirementReason | null>(null);
  const [showMatchRequirementModal, setShowMatchRequirementModal] = useState(false);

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

    fetch('/api/user-plan/status')
      .then((r) => {
        if (!r.ok) return null;
        return r.json();
      })
      .then((data) => {
        if (data && (data.status?.isPro || data.isPro)) {
          const statusPro = data.status?.isPro || data.isPro;
          setIsPro(statusPro);
          sessionStorage.setItem('gohyred_is_pro', String(statusPro));
        }
      })
      .catch(() => {});
  }, []);

  // Fetch total jobs count from unified API endpoint (single source of truth)
  const fetchTotalJobsCount = async () => {
    try {
      const res = await fetch('/api/jobs/total-count');
      const data = await res.json();
      
      if (data.success) {
        setCombinedJobsCount(data.totalCount || 0);
        setTotalPortalJobsCount(data.portalCount || 0);
      } else {
        console.error('Failed to fetch total jobs count:', data.error);
        setCombinedJobsCount(0);
      }
    } catch (error) {
      console.error('Failed to fetch total jobs count:', error);
      setCombinedJobsCount(0);
    }
  };
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const initialDataLoaded = useRef(false);
  /**
   * Suppresses the filter-change effect for exactly ONE firing cycle.
   * Set to true by handleAISearch right before it calls setSortBy/setRelevanceMode
   * to prevent a redundant re-fetch when the effect fires due to those state changes.
   */
  const skipNextFilterEffect = useRef(false);
  
  // Fetch total jobs count on component mount
  useEffect(() => {
    fetchTotalJobsCount();
  }, []);
 
  // 2. Fetch jobs — serve from the in-memory cache when possible.
  //    The cache survives client-side navigation (component remount) but is
  //    cleared on browser refresh / tab close, so returning to this page does
  //    NOT hit the API again, while a hard refresh always refetches.
  const fetchFilteredJobs = async (searchParamsString: string, isManual = false) => {
    setIsSearching(true);
    if (isManual) {
      setIsManualSearching(true);
    }
    const parsedParams = new URLSearchParams(searchParamsString);
    const requestedPage = parseInt(parsedParams.get('page') || '1', 10);
    setCurrentPage(requestedPage);
    const cacheKey = JOBS_CACHE_PREFIX + searchParamsString;

    // 1) Cache hit → restore the previous results instantly, no API call.
    const cached = jobsMemoryCache.get(cacheKey);
    if (cached) {
      setJobs(cached.jobs || []);
      setTotalJobsCount(cached.total || 0);
      setTotalPages(cached.totalPages || 1);
      setLoading(false);
      setIsSearching(false);
      setIsManualSearching(false);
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
          results_count: cached.total || 0,
        });
      }
      return;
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
      return;
    }

    // 3) No cache and no in-flight request → fetch from the API.
    const fetchPromise = (async () => {
      try {
        const res = await fetch(`/api/jobs?${searchParamsString}`);
        const data = await safeJsonResponse(res, "We couldn't load jobs right now. Please try again.");
        if (data.success) {
          setJobs(data.data || []);
          setTotalJobsCount(data.total || 0);
          setTotalPages(data.totalPages || 1);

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
            jobsMemoryCache.set(cacheKey, {
              jobs: data.data,
              total: data.total || 0,
              totalPages: data.totalPages || 1,
            });
          } else {
            jobsMemoryCache.delete(cacheKey);
          }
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
          fetchFilteredJobs('source=careers&sourceCategory=COMPANY_CAREER&sortBy=postedAt&order=desc', false);
        }
      } catch (err) {
        console.error("Failed to fetch jobs from API:", err);
      }
    })();

    jobsInFlight.set(cacheKey, fetchPromise);
    try {
      await fetchPromise;
    } finally {
      jobsInFlight.delete(cacheKey);
      setLoading(false);
      setIsSearching(false);
      setIsManualSearching(false);
    }
  };

  // 1. Initial Load: Fetch auth, saved jobs, applied jobs, health stats, and initial query string
  useEffect(() => {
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

        // ── OPTIMISTIC JOBS FETCH ──────────────────────────────────────────────
        // Start fetching jobs immediately with URL params (or empty query = all jobs).
        // This runs in parallel with auth+profile fetches, eliminating the waterfall.
        // If the profile later resolves different filters, a second fetch will replace these results.
        const hasExplicitFilters = Boolean(
          params.get('q') || params.get('location') || params.get('remote') ||
          params.get('source') || params.get('jobType') || params.get('experienceLevel') ||
          params.get('skills')
        );
        
        const optimisticFetchPromise = hasExplicitFilters 
          ? fetchFilteredJobs(params.toString(), false)
          : Promise.resolve();

        // ── PARALLEL AUTH + DATA FETCH ─────────────────────────────────────────
        let profVal: DbProfile | null = null;
        const [userRes, savedRes, appsRes, profRes, usageRes] = await Promise.allSettled([
          fetchCurrentUser(),
          fetchSavedJobs('me'),
          fetchApplications('me'),
          fetchProfile('me'),
          fetch('/api/user/usage').then(r => r.json()).catch(() => null)
        ]);

        if (userRes.status === 'fulfilled' && userRes.value) {
          setUser(userRes.value);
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
        }
        if (usageRes.status === 'fulfilled' && usageRes.value?.success) {
          setUsageStats(usageRes.value.data);
        }

        // Restore filter UI state from URL params
        if (params.get('q')) {
          setQueryInput(params.get('q') || '');
          setActiveQuery(params.get('q') || '');
        }
        if (params.get('location')) {
          setLocationInput(params.get('location') || '');
          setActiveLocation(params.get('location') || '');
        }
        if (params.get('remote') === 'true') setRemoteOnly(true);
        if (params.get('sortBy')) setSortBy(params.get('sortBy') as any);
        if (params.get('order')) setOrder(params.get('order') as any);
        if (params.get('datePosted')) setDatePosted(params.get('datePosted') || '');
        if (params.get('page')) setCurrentPage(parseInt(params.get('page') || '1', 10));
        if (params.get('source')) setSelectedSources(params.get('source')!.split(','));
        if (params.get('jobType')) setSelectedJobTypes(params.get('jobType')!.split(','));
        if (params.get('experienceLevel')) setSelectedExpLevels(params.get('experienceLevel')!.split(','));

        let loadedSkills: string[] = [];
        if (params.get('skills')) {
          loadedSkills = params.get('skills')!.split(',');
          setSelectedSkills(loadedSkills);
        }

        // Wait for the optimistic fetch to finish before proceeding
        await optimisticFetchPromise;

        const hasResumeData = Boolean(
          profVal?.resumeUrl || profVal?.resumeText || (profVal?.skills && profVal.skills.length > 0)
        );
        const isUserLoggedOut = !(userRes.status === 'fulfilled' && userRes.value);
        const isUserNoResume = !isUserLoggedOut && !Boolean(profVal?.resumeUrl || profVal?.resumeText);

        if (!hasExplicitFilters) {
          setSkillWarning(false);
          await fetchFilteredJobs('source=careers&sourceCategory=COMPANY_CAREER&sortBy=postedAt&order=desc&page=1', false);
        }
        initialDataLoaded.current = true;

      } catch (err) {
        console.error("Error loading initial jobs data:", err);
      } finally {
        setLoading(false);
        setProfileLoading(false);
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  // 3. Build search params, update browser URL, and trigger fetch
  // currentRelevanceMode is passed explicitly so callers can override the state
  function handleFilterChange(page = currentPage, currentRelevanceMode = relevanceMode, qOverride?: string, locOverride?: string, isManual = false) {
    const isUserNoResume = !profileLoading && Boolean(user) && !(profile?.resumeUrl || profile?.resumeText);
    const isPreviewRestricted = isLoggedOut || isUserNoResume;
    if (isPreviewRestricted && page > 2) return;
    const pageToUse = isPreviewRestricted ? Math.min(page, 2) : page;
    const params = new URLSearchParams();

    const qToUse = qOverride !== undefined ? qOverride : activeQuery;
    const locToUse = locOverride !== undefined ? locOverride : activeLocation;

    if (qToUse) params.set('q', qToUse);
    if (locToUse) params.set('location', locToUse);
    if (remoteOnly) params.set('remote', 'true');
    if (isManual) params.set('manualSearch', '1');

    // Forward the authenticated user's id so the server resolves their specific
    // profile skills instead of falling back to a random profile.
    if (user?._id) params.set('userId', user._id);

    // Compute the effective sort mode.
    if (isMatchSkillsActiveRef.current && activeMatchSkillsRef.current) {
      params.set('sortBy', 'relevance');
      params.set('order', 'desc');
      params.set('skills', activeMatchSkillsRef.current);
    } else {
      const effectiveSortBy = sortBy === 'oldest' ? 'oldest' : 'latest';
      const effectiveOrder = sortBy === 'oldest' ? 'asc' : 'desc';
      params.set('sortBy', effectiveSortBy);
      params.set('order', effectiveOrder);
    }
    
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
    if (selectedSkills.length > 0 && !isMatchSkillsActiveRef.current) params.set('skills', selectedSkills.join(','));

    if (datePosted) {
      const date = new Date();
      if (datePosted === '24h') date.setHours(date.getHours() - 24);
      else if (datePosted === '3d') date.setDate(date.getDate() - 3);
      else if (datePosted === '7d') date.setDate(date.getDate() - 7);
      params.set('postedAfter', date.toISOString());
      params.set('datePosted', datePosted); // Keep tag in URL
    }

    params.set('page', String(pageToUse));
    params.set('limit', '20');

    setSkillWarning(false);

    const newQueryString = params.toString();

    // Cache the filter query in sessionStorage
    sessionStorage.setItem('gohyred_filter_query', newQueryString);

    // Update URL string
    const newUrl = newQueryString ? `?${newQueryString}` : window.location.pathname;
    window.history.pushState(null, '', newUrl);

    // Fetch jobs — careers tab only. The portals tab owns its own fetching.
    if (activeTab === 'careers') {
      fetchFilteredJobs(newQueryString, isManual);
    }
  };

  const handleManualSearch = () => {
    const hasInvalidQuery = Boolean(queryInput.trim() && !isQuerySelected);
    const hasInvalidLocation = Boolean(locationInput.trim() && !isLocationSelected);

    setRoleError(hasInvalidQuery);
    setLocationError(hasInvalidLocation);

    if (hasInvalidQuery || hasInvalidLocation) {
      return;
    }

    // Skip the upcoming filter useEffect fired by updating filter state
    skipNextFilterEffect.current = true;
    isMatchSkillsActiveRef.current = false;
    activeMatchSkillsRef.current = '';
    setSelectedSkills([]);
    setSkillSearch('');
    setSelectedJobTypes([]);
    setSelectedExpLevels([]);
    setRemoteOnly(false);
    setDatePosted('');

    setActiveQuery(queryInput);
    setActiveLocation(locationInput);
    setCurrentPage(1);
    handleFilterChange(1, undefined, queryInput, locationInput, true); // Pass true to indicate manual search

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

  // 5. Trigger filter update immediately when checkbox / dropdown filters change
  useEffect(() => {
    if (!initialDataLoaded.current) return;
    // Skip this firing if handleAISearch just set the state (it already fetched directly).
    if (skipNextFilterEffect.current) {
      skipNextFilterEffect.current = false;
      return;
    }
    setCurrentPage(1);
    handleFilterChange(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSources, selectedJobTypes, selectedExpLevels, selectedSkills, datePosted, remoteOnly, sortBy, order]);

  const handlePageChange = (newPage: number) => {
    const isUserNoResume = !profileLoading && Boolean(user) && !(profile?.resumeUrl || profile?.resumeText);
    const isPreviewRestricted = isLoggedOut || isUserNoResume;
    if (isPreviewRestricted && newPage > 2) return;
    setCurrentPage(newPage);
    handleFilterChange(newPage);
  };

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

  // AI Matching with Skills in Profile — Decoupled from global crawling.
  // Queries current PostgreSQL inventory directly, computes user relevance, and applies tier ranking.
  const handleAISearch = async () => {
    if (!user) {
      setMatchRequirementReason('logged-out');
      setShowMatchRequirementModal(true);
      return;
    }

    const hasResume = Boolean(profile?.resumeUrl || profile?.resumeText);
    if (!hasResume) {
      setMatchRequirementReason('no-resume');
      setShowMatchRequirementModal(true);
      return;
    }

    const userSkills = profile?.skills?.map((s: any) => s.name.toLowerCase()) || [];
    if (userSkills.length === 0) {
      setMatchRequirementReason('no-extracted-skills');
      setShowMatchRequirementModal(true);
      return;
    }
    
    setSkillWarning(false);
    setMatching(true);

    try {
      // 1. Build Company Careers query (sourceCategory=COMPANY_CAREER)
      const careersParams = new URLSearchParams();
      if (activeQuery) careersParams.set('q', activeQuery);
      if (activeLocation) careersParams.set('location', activeLocation);
      if (remoteOnly) careersParams.set('remote', 'true');
      careersParams.set('userId', user._id);
      careersParams.set('sortBy', 'relevance');
      careersParams.set('order', 'desc');
      careersParams.set('source', 'careers');
      careersParams.set('sourceCategory', 'COMPANY_CAREER');
      careersParams.set('skills', userSkills.join(','));
      if (datePosted) careersParams.set('datePosted', datePosted);
      careersParams.set('page', '1');

      // 2. Build Job Portals query (via /api/portal-jobs architecture)
      const portalParams = new URLSearchParams();
      portalParams.set('portal', 'all');
      portalParams.set('skills', userSkills.join(','));
      if (activeQuery) portalParams.set('keyword', activeQuery);
      if (activeLocation) portalParams.set('location', activeLocation);
      if (remoteOnly) portalParams.set('remote', 'true');
      if (datePosted) portalParams.set('datePosted', datePosted);
      portalParams.set('page', '1');
      portalParams.set('limit', '40');

      const careersQueryStr = careersParams.toString();
      const matchFetchQuery = careersQueryStr ? `${careersQueryStr}&matchSkills=1` : 'matchSkills=1';
      const portalFetchQuery = portalParams.toString();

      // Perform BOTH fetches in parallel: 1 Match My Skills credit consumed on Careers request
      const [resCareers, resPortals] = await Promise.all([
        fetch(`/api/jobs?${matchFetchQuery}`),
        fetch(`/api/portal-jobs?${portalFetchQuery}`)
      ]);

      const dataCareers = await safeJsonResponse(resCareers, "We couldn't match Company Careers jobs right now. Please try again.");
      const dataPortals = await safeJsonResponse(resPortals, "We couldn't match Job Portals jobs right now.");

      if (!dataCareers.success) {
        if (dataCareers.code === 'UPGRADE_TO_PRO') {
          setUpgradeInfo({
            title: "You've used today's free Match My Skills searches",
            subtitle: dataCareers.message || dataCareers.error || "Upgrade to Pro for unlimited skill-based job matching.",
          });
          setShowUpgradeModal(true);
          return;
        }
        if (dataCareers.code && String(dataCareers.code).startsWith('PRO_')) {
          setToastMessage(dataCareers.message || "You've reached today's Match My Skills limit. Try again later.");
          setShowSuccessToast(true);
          return;
        }
      }

      const returnedCareerJobs: DbJob[] = dataCareers.success ? (dataCareers.data || []) : [];
      const returnedPortalJobs: any[] = dataPortals.success ? (dataPortals.jobs || dataPortals.data || []) : [];

      if (returnedCareerJobs.length === 0 && returnedPortalJobs.length === 0) {
        setToastMessage('No matching jobs found for your skills. Try broadening your skills.');
        setShowSuccessToast(true);
        return;
      }

      // Commit state updates for both sections
      skipNextFilterEffect.current = true;
      activeMatchSkillsRef.current = userSkills.join(',');
      isMatchSkillsActiveRef.current = true;
      setRelevanceMode(true);
      setCurrentPage(1);

      if (returnedCareerJobs.length > 0) {
        setJobs(returnedCareerJobs);
        setTotalJobsCount(dataCareers.total || returnedCareerJobs.length);
        setTotalPages(dataCareers.totalPages || 1);
      }

      if (returnedPortalJobs.length > 0) {
        portalMatchQueryRef.current = portalFetchQuery;
        setPortalMatchedJobs(returnedPortalJobs.map(toPortalJob));
        setPortalMatchedMeta({
          total: dataPortals.totalJobs || dataPortals.total || returnedPortalJobs.length,
          totalPages: dataPortals.totalPages || 1,
          page: 1,
        });
      }

      jobsMemoryCache.set('gohyred_jobs_cache_' + careersQueryStr, {
        jobs: returnedCareerJobs,
        total: dataCareers.total || returnedCareerJobs.length,
        totalPages: dataCareers.totalPages || 1,
      });

      if (activeTab === 'careers') {
        sessionStorage.setItem('gohyred_filter_query', careersQueryStr);
        window.history.pushState(null, '', `?${careersQueryStr}`);
      }

      setToastMessage('Jobs matched to your profile skills successfully across Careers & Portals.');
      setShowSuccessToast(true);

      // Refresh usage stats
      try {
        const usageRes = await fetch('/api/user/usage');
        if (usageRes.ok) {
          const usageData = await usageRes.json();
          if (usageData.success) setUsageStats(usageData.data);
        }
      } catch (e) {
        console.error('Failed to refresh usage stats:', e);
      }
    } catch (error: any) {
      console.warn('[Match My Skills] Network/parse error:', error.message);
      setToastMessage('Matching failed. Please check your connection.');
      setShowSuccessToast(true);
    } finally {
      setMatching(false);
    }
  };

  // Fetch a specific page of the complete ranked portal match set.
  const handlePortalMatchedPage = async (page: number) => {
    const baseQuery = portalMatchQueryRef.current;
    if (!baseQuery) return;
    setMatching(true);
    try {
      const params = new URLSearchParams(baseQuery);
      params.set('page', String(page));
      const res = await fetch(`/api/jobs?${params.toString()}`);
      const data = await res.json();
      if (data.success && data.data) {
        setPortalMatchedJobs(data.data.map(toPortalJob));
        setPortalMatchedMeta({
          total: data.total || 0,
          totalPages: data.totalPages || 1,
          page,
        });
      }
    } catch (err) {
      console.error('Failed to fetch matched portal jobs page:', err);
    } finally {
      setMatching(false);
    }
  };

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
    setRelevanceMode(false);
    activeMatchSkillsRef.current = '';
    isMatchSkillsActiveRef.current = false;
    
    sessionStorage.removeItem('gohyred_filter_query');
    // Drop cached job results so the reset state refetches fresh data.
    jobsMemoryCache.clear();
    window.history.pushState(null, '', window.location.pathname);

    setSelectedSkills([]);
    setSkillSearch('');
    setPortalMatchedJobs([]);
    setPortalMatchedMeta(null);
  };

  const handleSavedToggle = (jobId: string, nowSaved: boolean) => {
    setSavedJobIds(prev => {
      const next = new Set(prev);
      if (nowSaved) next.add(jobId);
      else next.delete(jobId);
      return next;
    });
  };

  // RULE 1 (removed): There used to be a client-side 10-day cutoff for careers
  // jobs here that silently hid valid 11–30 day old jobs (the canonical
  // server-side eligibility rule is MAX_JOB_AGE_DAYS = 30). Expired/stale jobs
  // are already excluded server-side via getActiveJobWhereClause(), so the
  // client renders exactly what the API returns.
  const jobsList = Array.isArray(jobs) ? jobs : [];

  // Derive authoritative resume, extracted skills, and explicit filter status
  const profileSkills = (profile?.skills || [])
    .map((s: any) => (typeof s === 'string' ? s : s?.name))
    .filter((name: any) => Boolean(name && String(name).trim()));
  const isLoggedOut = !profileLoading && !user;
  const hasUploadedResume = Boolean(profile?.resumeUrl || profile?.resumeText);
  const hasExtractedSkills = profileSkills.length > 0;
  const isUserWithoutResume = !profileLoading && Boolean(user) && !hasUploadedResume;
  const isPreviewUser = isLoggedOut || isUserWithoutResume;
  const hasResume = hasUploadedResume || profileSkills.length > 0;

  // Top Search is disabled ONLY for logged-out users. Once logged in, Top Search is fully enabled.
  const isTopSearchDisabled = !user;

  const hasExplicitInput = Boolean(
    activeQuery.trim() ||
    activeLocation.trim() ||
    selectedSkills.length > 0 ||
    selectedJobTypes.length > 0 ||
    selectedExpLevels.length > 0 ||
    remoteOnly ||
    datePosted
  );
  const canShowJobs = isPreviewUser || hasResume || hasExplicitInput;

  const hasSidebarFilters = selectedJobTypes.length > 0 || selectedExpLevels.length > 0 || remoteOnly || Boolean(datePosted) || selectedSkills.length > 0 || Boolean(skillSearch.trim());

  // Filter company jobs based on active sidebar filters (and query/location)
  const filteredCompanyJobs = Array.isArray(jobsList) ? jobsList.filter((j) => {
    if (selectedJobTypes.length > 0) {
      const typeStr = (j.type || '').toLowerCase();
      const matchesType = selectedJobTypes.some((t) => typeStr.includes(t.toLowerCase()));
      if (!matchesType) return false;
    }
    if (selectedExpLevels.length > 0) {
      const expStr = (j.experienceLevel || '').toLowerCase();
      const matchesExp = selectedExpLevels.some((l) => expStr.includes(l.toLowerCase()));
      if (!matchesExp) return false;
    }
    if (remoteOnly) {
      const isRem = j.locationType === 'remote' || (j.location && j.location.toLowerCase().includes('remote'));
      if (!isRem) return false;
    }
    if (datePosted && j.postedAtDate) {
      const d = new Date(j.postedAtDate);
      if (!isNaN(d.getTime())) {
        const now = Date.now();
        const diffMs = now - d.getTime();
        if (datePosted === '24h' && diffMs > 24 * 3600 * 1000) return false;
        if (datePosted === '3d' && diffMs > 3 * 24 * 3600 * 1000) return false;
        if (datePosted === '7d' && diffMs > 7 * 24 * 3600 * 1000) return false;
      }
    }
    if (selectedSkills.length > 0) {
      const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
      const matchesAny = selectedSkills.some((sk) => matchesSkillToken(sk, jobText));
      if (!matchesAny) return false;
    } else if (skillSearch.trim()) {
      const jobText = ((j.skills || []).join(' ') + ' ' + (j.title || '') + ' ' + (j.description || '')).toLowerCase();
      if (!matchesSkillToken(skillSearch.trim(), jobText)) return false;
    }
    return true;
  }) : [];

  const displayedCompanyJobs = (isPreviewUser || hasSidebarFilters) ? filteredCompanyJobs : jobsList;
  const effectiveCompanyCount = isPreviewUser
    ? Math.min(hasSidebarFilters ? filteredCompanyJobs.length : totalJobsCount, 40)
    : (hasSidebarFilters ? displayedCompanyJobs.length : totalJobsCount);

  return (
    <>
      <main className="flex-1 p-3 sm:p-4 lg:p-6 max-w-[1440px] w-full mx-auto space-y-5">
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
            <p className="text-muted-foreground text-sm">
              {profileLoading || loading
                ? 'Searching opportunities...'
                : !canShowJobs
                  ? 'Upload your resume to see matched jobs'
                  : isPreviewUser
                    ? `${effectiveCompanyCount.toLocaleString()} jobs`
                    : `${combinedJobsCount.toLocaleString()} jobs`
              }
            </p>
          </div>
          
          <div className="flex flex-col items-end gap-1.5">
            {usageStats && !usageStats.isPro && (
              <div className="flex items-center gap-2 mb-1">
                <div className="flex flex-col items-end bg-card px-3 py-1.5 rounded-xl border border-border shadow-sm">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider mb-1">
                    AI Usage Today
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="w-20 h-1.5 bg-muted rounded-full overflow-hidden">
                      <div 
                        className={cn("h-full rounded-full transition-all duration-500", 
                          (usageStats.featureUsage?.['match-my-skills'] || 0) >= (usageStats.matchSkillsLimit ?? usageStats.limit) 
                            ? "bg-red-500" 
                            : "bg-primary"
                        )}
                        style={{ width: `${Math.min(100, ((usageStats.featureUsage?.['match-my-skills'] || 0) / (usageStats.matchSkillsLimit ?? usageStats.limit)) * 100)}%` }}
                      />
                    </div>
                    <span className={cn("text-[11px] font-bold", 
                      (usageStats.featureUsage?.['match-my-skills'] || 0) >= (usageStats.matchSkillsLimit ?? usageStats.limit) ? "text-red-500" : "text-foreground"
                    )}>
                      {(usageStats.featureUsage?.['match-my-skills'] || 0)} / {(usageStats.matchSkillsLimit ?? usageStats.limit)} Used
                    </span>
                  </div>
                </div>
              </div>
            )}
            <Button 
              onClick={handleAISearch}
              disabled={loading || matching || !user}
              className="gradient-brand text-white border-0 rounded-xl h-10 px-5 font-semibold hover:opacity-90 shadow-md glow-sm flex items-center btn-press"
            >
              <Target className={cn("w-4.5 h-4.5 mr-2", matching && "animate-spin")} />
              {matching ? 'Matching skills...' : 'Match My Skills'}
            </Button>
            {skillWarning && (
              <p className="text-red-500 text-xs font-semibold mt-1">
                Please <Link href="/resume" className="underline font-bold hover:text-red-600 transition-colors">add your skills</Link> in the resume section first!
              </p>
            )}
          </div>
        </div>

        {/* Search Bar */}
        <div className={cn(
          "glass bg-white/90 dark:bg-black/60 backdrop-blur-3xl rounded-2xl p-2.5 border border-white/20 dark:border-white/8 shadow-sm relative z-30 transition-opacity",
          isTopSearchDisabled && "opacity-60"
        )}>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="flex flex-col flex-1 min-w-0">
              <div className="flex items-center gap-2.5 px-3">
                <Search className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <AutocompleteInput 
                  dataSource="roles"
                  value={queryInput} 
                  disabled={isTopSearchDisabled}
                  onChange={(e) => {
                    setQueryInput(e.target.value.slice(0, 100));
                    setIsQuerySelected(false);
                    setRoleError(false);
                  }}
                  onSelect={(val) => {
                    setQueryInput(val.slice(0, 100));
                    setIsQuerySelected(true);
                    setRoleError(false);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && handleManualSearch()}
                  maxLength={100}
                  placeholder="Role, title, or company..." 
                  className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm w-full min-w-0" 
                  wrapperClassName="w-full flex-1"
                />
              </div>
              {roleError && (
                <p className="text-red-500 text-xs font-semibold px-3 pt-1">
                  Please select from the suggestions.
                </p>
              )}
            </div>
            <div className="hidden sm:block w-px bg-border/60 my-2" />
            <div className="flex flex-col flex-1 min-w-0">
              <div className="flex items-center gap-2.5 px-3">
                <MapPin className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                <AutocompleteInput 
                  dataSource="locations"
                  value={locationInput} 
                  disabled={isTopSearchDisabled}
                  onChange={(e) => {
                    setLocationInput(e.target.value.slice(0, 100));
                    setIsLocationSelected(false);
                    setLocationError(false);
                  }}
                  onSelect={(val) => {
                    setLocationInput(val.slice(0, 100));
                    setIsLocationSelected(true);
                    setLocationError(false);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && handleManualSearch()}
                  maxLength={100}
                  placeholder="City, country or remote..." 
                  className="border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 focus:outline-none focus-visible:outline-none h-9 px-0 text-sm w-full min-w-0" 
                  wrapperClassName="w-full flex-1"
                />
                <Button onClick={handleManualSearch} size="sm" disabled={isTopSearchDisabled || isManualSearching} className="rounded-xl ml-2 gradient-brand text-white font-semibold">
                  {isManualSearching ? <Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> : null}
                  {isManualSearching ? 'Searching...' : 'Search'}
                </Button>
                {(queryInput || locationInput || activeQuery || activeLocation) && (
                  <Button 
                    disabled={isTopSearchDisabled}
                    onClick={() => {
                      setQueryInput('');
                      setLocationInput('');
                      setActiveQuery('');
                      setActiveLocation('');
                      setIsQuerySelected(true);
                      setIsLocationSelected(true);
                      setRoleError(false);
                      setLocationError(false);
                      setCurrentPage(1);
                      handleFilterChange(1, undefined, '', '');
                    }} 
                    size="icon" 
                    variant="ghost" 
                    className="rounded-full h-8 w-8 ml-1 shrink-0 bg-muted/50 hover:bg-muted/80 hover:text-foreground transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                )}
              </div>
              {locationError && (
                <p className="text-red-500 text-xs font-semibold px-3 pt-1">
                  Please select from the suggestions.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Compact Red Warning Resume Upload Card (Only for authenticated users without resume) */}
        {!profileLoading && Boolean(user) && !hasResume && (
          <div className="card-premium p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 border-red-500/30 bg-red-500/10 dark:bg-red-950/20 rounded-2xl shadow-sm">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/30 flex items-center justify-center flex-shrink-0 text-red-600 dark:text-red-400">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-foreground">
                  Please upload your resume to get personalized job recommendations.
                </h4>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Upload your resume to unlock AI-powered skill matching and accurate recommendations.
                </p>
              </div>
            </div>
            <Link href="/resume">
              <Button size="sm" className="rounded-xl gradient-brand text-white border-0 font-semibold text-xs shadow-md whitespace-nowrap btn-press">
                <Upload className="w-3.5 h-3.5 mr-1.5" />
                Upload Resume
              </Button>
            </Link>
          </div>
        )}



        {/* ─── Tab Switcher ─────────────────────────────────────────────────── */}
        <div className="relative flex items-center justify-center">
          {/* Background pill track */}
          <div className="relative flex items-center gap-1 p-1 rounded-2xl bg-card/60 border border-border/70 backdrop-blur-md shadow-sm">

            {/* Careers Tab */}
            <button
              id="tab-company-careers"
              onClick={() => setActiveTab('careers')}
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
              onClick={() => setActiveTab('portals')}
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
          
          {/* 1. Left Filtering Sidebar */}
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

            <Separator />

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

            {/* Reset All */}
            <Button onClick={clearAll} variant="outline" className="w-full rounded-xl text-xs h-9">
              Reset All Filters
            </Button>
          </aside>

          {/* 2. Right Job Cards feed */}
          <div className={cn("space-y-4", filtersCollapsed ? "lg:col-span-4" : "lg:col-span-3")}>
            
            {/* Header and Toolbar */}
            <div className="flex items-center justify-between bg-card/60 backdrop-blur-md p-3 rounded-2xl border border-border/85 shadow-sm">
              
              {/* Mobile Filter toggle button */}
              <Button 
                variant="outline" 
                size="sm" 
                onClick={() => setMobileFilters(true)}
                className="lg:hidden rounded-xl gap-1.5 h-9 text-xs"
              >
                <SlidersHorizontal className="w-4 h-4" />
                Filters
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
                      <strong className="text-foreground text-xs sm:text-sm">{effectiveCompanyCount.toLocaleString()}</strong> jobs
                    </>
                  )}
                </p>
              </div>

              <div className="flex items-center gap-3.5">
                {/* Sorting dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="rounded-xl border-border h-9 font-medium gap-1 text-xs select-none hover:bg-accent touch-auto">
                      Sort: {sortBy === 'oldest' ? 'Oldest Posted' : 'Latest Posted'}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 p-1.5 rounded-xl">
                    <DropdownMenuCheckboxItem
                      checked={sortBy === 'latest'}
                      onCheckedChange={() => {
                        setRelevanceMode(false);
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
                        setRelevanceMode(false);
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
                {matching ? (
                  <PremiumJobsLoader />
                ) : (profileLoading || loading) ? (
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
                ) : displayedCompanyJobs.length === 0 ? (
                  <div className="col-span-full flex flex-col items-center justify-center py-20 text-center bg-card/10 border border-dashed border-border/80 rounded-3xl p-8 space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-2">
                      <Activity className="w-8 h-8 text-muted-foreground" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="font-semibold text-base">No jobs found</h3>
                      <p className="text-muted-foreground text-xs max-w-xs mx-auto">No aggregate jobs match your criteria. Try adjusting filters or clearing them.</p>
                    </div>
                    <Button onClick={clearAll} variant="outline" className="rounded-xl">Clear All Filters</Button>
                  </div>
                ) : (
                  displayedCompanyJobs.map((job, i) => (
                    <JobCard
                      key={job._id}
                      job={job}
                      index={i}
                      userId={user?._id}
                      initialIsSaved={savedJobIds.has(job._id)}
                      initialIsApplied={appliedJobIds.has(job._id)}
                      hasUploadedResume={hasUploadedResume}
                      onSavedToggle={handleSavedToggle}
                      onLimitReached={handleLimitReached}
                    />
                  ))
                )}
              </div>
            </JobsErrorBoundary>

            {/* Pagination Controls */}
            {activeTab === 'careers' && !loading && !skillWarning && canShowJobs && displayedCompanyJobs.length > 0 && (
              <CompanyCareersPagination
                currentPage={currentPage}
                totalPages={isPreviewUser ? Math.min(totalPages, 2) : totalPages}
                totalJobs={isPreviewUser ? effectiveCompanyCount : totalJobsCount}
                limit={20}
                isLoading={isSearching}
                onPageChange={handlePageChange}
              />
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
                keyword={activeQuery}
                locationInput={activeLocation}
                profileSkills={profile?.skills?.map((s) => typeof s === 'string' ? s : s.name) || []}
                hasResume={hasResume}
                hasUploadedResume={hasUploadedResume}
                isLoggedOut={isLoggedOut}
                mobileFilters={mobileFilters}
                setMobileFilters={setMobileFilters}
                filtersCollapsed={filtersCollapsed}
                setFiltersCollapsed={setFiltersCollapsed}
                viewMode={viewMode}
                setViewMode={setViewMode}
                combinedJobsCount={combinedJobsCount}
                matchedJobs={portalMatchedJobs}
                isMatching={matching}
                onClearMatched={() => { setPortalMatchedJobs(null); setPortalMatchedMeta(null); }}
                matchedPage={portalMatchedMeta?.page ?? 1}
                matchedTotalPages={portalMatchedMeta?.totalPages ?? 1}
                onMatchedPageChange={handlePortalMatchedPage}
                onLimitReached={handleLimitReached}
              />
            </motion.div>
          </AnimatePresence>
        )}

        {/* Premium Upgrade Banner for Free Users */}
        {!isPro && (
          <div className="mt-12 p-6 sm:p-8 rounded-3xl bg-white dark:bg-card border border-border shadow-md relative overflow-hidden text-center sm:text-left flex flex-col sm:flex-row items-center justify-between gap-6">
            <div className="absolute -right-12 -top-12 w-48 h-48 bg-primary/5 rounded-full blur-3xl pointer-events-none" />
            <div className="space-y-2 max-w-xl relative z-10">
              <span className="px-3 py-1 rounded-full bg-primary/10 text-primary dark:bg-primary/20 dark:text-primary text-xs font-black uppercase tracking-wider border border-primary/20 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Unlock All Platforms
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-foreground leading-snug">
                Unlock jobs from 6+ platforms including Indeed, Internshala, Foundit, Naukri, Company Career Pages, and future integrations.
              </h3>
              <p className="text-xs text-muted-foreground">
                Free members can access LinkedIn and Wellfound. Upgrade to Premium for full multi-platform aggregation.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0 relative z-10 w-full sm:w-auto">
              <Button
                onClick={() => setShowUpgradeModal(true)}
                className="flex-1 sm:flex-none rounded-xl gradient-brand text-white font-bold h-11 px-6 shadow-lg hover:opacity-90"
              >
                Upgrade
              </Button>
              <Button
                variant="outline"
                onClick={() => router.push('/pricing')}
                className="flex-1 sm:flex-none rounded-xl border-border bg-background dark:bg-transparent h-11 px-6 font-semibold"
              >
                Compare Plans
              </Button>
            </div>
          </div>
        )}

      </main>

      {/* Loading Overlay */}
      <AnimatePresence>
        {matching && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-background/85 backdrop-blur-md z-50 flex flex-col items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="max-w-md w-full glass rounded-3xl p-8 border border-border shadow-2xl text-center space-y-6 bg-card/50"
            >
              <div className="relative w-24 h-24 mx-auto mb-4 flex items-center justify-center">
                {/* Central pulsing core */}
                <motion.div
                  className="w-10 h-10 rounded-full bg-gradient-to-tr from-primary to-purple-600 flex items-center justify-center text-white shadow-[0_0_20px_rgba(99,102,241,0.4)] z-10"
                  animate={{
                    scale: [1, 1.1, 1],
                  }}
                  transition={{
                    duration: 1.5,
                    repeat: Infinity,
                    ease: "easeInOut"
                  }}
                >
                  <div className="w-3.5 h-3.5 rounded-full bg-white animate-pulse" />
                </motion.div>
                
                {/* Radar sweep */}
                <motion.div
                  className="absolute inset-0 rounded-full border border-primary/30"
                  style={{ borderStyle: 'dashed' }}
                  animate={{ rotate: 360 }}
                  transition={{ duration: 8, repeat: Infinity, ease: "linear" }}
                />
                
                {/* Outer Ring */}
                <motion.div
                  className="absolute inset-2 rounded-full border border-purple-500/20"
                  animate={{ scale: [1, 1.25, 1], opacity: [0.3, 0.6, 0.3] }}
                  transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
                />

                {/* Orbiting nodes */}
                {[0, 1, 2].map((idx) => (
                  <motion.div
                    key={idx}
                    className="absolute w-3 h-3 rounded-full bg-primary"
                    style={{
                      top: '50%',
                      left: '50%',
                      marginTop: '-6px',
                      marginLeft: '-6px',
                    }}
                    animate={{
                      rotate: 360,
                    }}
                    transition={{
                      duration: 4 + idx * 2,
                      repeat: Infinity,
                      ease: "linear"
                    }}
                  >
                    <motion.div
                      className="w-3 h-3 rounded-full bg-gradient-to-r from-primary to-purple-500 shadow-md"
                      style={{
                        transform: `translate(${32 + idx * 10}px, 0)`,
                      }}
                    />
                  </motion.div>
                ))}
              </div>
              
              <div className="space-y-2">
                <h3 className="font-bold text-lg" style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}>Aggregating Job Openings</h3>
                <p className="text-xs text-muted-foreground">Scanning major job portals for roles matching your profile...</p>
              </div>

              {/* Portal Cycle Animation */}
              <div className="h-10 flex items-center justify-center text-sm font-semibold text-primary">
                <PortalStatusText />
              </div>

              {/* Minimal progress bar */}
              <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden relative">
                <motion.div
                  initial={{ left: "-100%" }}
                  animate={{ left: "100%" }}
                  transition={{
                    duration: 1.5,
                    repeat: Infinity,
                    ease: "linear"
                  }}
                  className="absolute top-0 bottom-0 w-1/3 gradient-brand rounded-full"
                />
              </div>

              <div className="flex justify-center gap-6 pt-2 flex-wrap">
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-500 animate-ping" /> Wellfound
                </span>
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" /> Company Careers
                </span>
                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-pink-500 animate-ping" /> Aggregator
                </span>
              </div>
            </motion.div>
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

      {/* Match My Skills Resume Requirement Modal */}
      <MatchMySkillsRequirementModal
        isOpen={showMatchRequirementModal}
        onClose={() => setShowMatchRequirementModal(false)}
        reason={matchRequirementReason}
      />

    </>
  );
}
