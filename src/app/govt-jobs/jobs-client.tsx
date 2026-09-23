"use client";

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { 
  Building2, 
  Search, 
  GraduationCap, 
  ChevronRight, 
  Calendar, 
  Clock, 
  Layers, 
  Landmark, 
  Briefcase, 
  Train,
  X,
  Loader2,
  Sparkles
} from 'lucide-react';
import { isGovtJobExpired } from '@/lib/govt-jobs-utils';

interface Job {
  id: string;
  title: string;
  created_at: string;
  startDate?: string | null;
  lastDate?: string | null;
  isExtended?: boolean;
  organizations?: {
    name: string;
    short_name: string;
    state: string;
  };
}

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

function matchesCategoryFilter(job: Job, category: CategoryId): boolean {
  if (category === 'all') return true;
  const t = job.title.toLowerCase();
  const orgShort = job.organizations?.short_name?.toLowerCase() || '';
  const orgName = job.organizations?.name?.toLowerCase() || '';

  if (category === 'upsc') {
    return /\bupsc\b/i.test(t) || t.includes('union public service') || orgShort === 'upsc' || orgName.includes('union public service');
  }
  if (category === 'ssc') {
    return /\bssc\b/i.test(t) || t.includes('staff selection') || orgShort === 'ssc' || orgName.includes('staff selection');
  }
  if (category === 'rrb') {
    return /\b(rrb|railway|railways|rrc)\b/i.test(t) || t.includes('railway recruitment') || orgShort === 'rrb' || orgName.includes('railway');
  }
  return true;
}

export function GovtJobsClient({
  initialLatestJobs = [],
  initialAdmissions = [],
}: {
  initialLatestJobs?: Job[];
  initialAdmissions?: Job[];
}) {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const [activeCategory, setActiveCategory] = useState<CategoryId>('all');
  const [rawLatestJobs, setRawLatestJobs] = useState<Job[]>(initialLatestJobs);
  const [rawAdmissions, setRawAdmissions] = useState<Job[]>(initialAdmissions);
  const [loading, setLoading] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const clientCacheRef = useRef<Map<string, { latestJobs: Job[]; admissions: Job[] }>>(new Map());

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

  // Only fetch from API if SSR did not provide initial jobs
  useEffect(() => {
    if (rawLatestJobs.length > 0) return;

    const fetchJobs = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/govt-jobs');
        const data = await res.json();
        if (data.success) {
          setRawLatestJobs(data.data.latestJobs || []);
          setRawAdmissions(data.data.admissions || []);
        }
      } catch (error) {
        console.error("Failed to fetch govt jobs", error);
      } finally {
        setLoading(false);
      }
    };
    
    fetchJobs();
  }, [rawLatestJobs.length]);

  // Instant client-side suggestions generation (0 API calls, 0 DB hits)
  const suggestions = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (q.length < 2) return [];

    const matches: string[] = [];

    // 1. Search in popular exam keywords
    for (const kw of POPULAR_KEYWORDS) {
      if (kw.toLowerCase().includes(q) && !matches.includes(kw)) {
        matches.push(kw);
      }
    }

    // 2. Search in current job titles
    for (const j of initialLatestJobs) {
      if (matches.length >= 8) break;
      const t = j.title;
      if (t.toLowerCase().includes(q)) {
        const cleaned = t.length > 55 ? t.slice(0, 52) + '...' : t;
        if (!matches.includes(cleaned)) {
          matches.push(cleaned);
        }
      }
    }

    // 3. Search in organization names
    for (const j of initialLatestJobs) {
      if (matches.length >= 8) break;
      const org = j.organizations?.name;
      if (org && org.toLowerCase().includes(q) && !matches.includes(org)) {
        matches.push(org);
      }
    }

    return matches.slice(0, 6);
  }, [searchInput, initialLatestJobs]);

  // Execute Search logic with local cache and Redis-cached endpoint (Zero repeated DB hits)
  const executeSearch = async (term: string) => {
    const trimmed = term.trim();
    setAppliedSearch(trimmed);
    setShowSuggestions(false);
    setHighlightedIndex(-1);

    if (!trimmed) {
      setRawLatestJobs(initialLatestJobs);
      setRawAdmissions(initialAdmissions);
      return;
    }

    const cacheKey = trimmed.toLowerCase();

    // 1. In-browser memory cache (0 network requests, 0 DB calls)
    if (clientCacheRef.current.has(cacheKey)) {
      const cached = clientCacheRef.current.get(cacheKey)!;
      setRawLatestJobs(cached.latestJobs);
      setRawAdmissions(cached.admissions);
      return;
    }

    // 2. Fetch from /api/govt-jobs (Redis-cached for 24h, zero repeated DB calls across all users)
    setIsSearching(true);
    try {
      const res = await fetch(`/api/govt-jobs?search=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (data.success && data.data) {
        const jobs = data.data.latestJobs || [];
        const admissions = data.data.admissions || [];
        clientCacheRef.current.set(cacheKey, { latestJobs: jobs, admissions });
        setRawLatestJobs(jobs);
        setRawAdmissions(admissions);
      }
    } catch (err) {
      console.error('Search fetch error:', err);
    } finally {
      setIsSearching(false);
    }
  };

  const handleClear = () => {
    setSearchInput('');
    executeSearch('');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(searchInput);
  };

  const handleSelectSuggestion = (item: string) => {
    setSearchInput(item);
    executeSearch(item);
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

  // Instant client-side filtering for Category (0 API calls, 0 DB hits)
  const filteredLatestJobs = useMemo(() => {
    return rawLatestJobs.filter(j => {
      if (isGovtJobExpired(j)) return false;
      return matchesCategoryFilter(j, activeCategory);
    });
  }, [rawLatestJobs, activeCategory]);

  const filteredAdmissions = useMemo(() => {
    return rawAdmissions.filter(j => {
      if (isGovtJobExpired(j)) return false;
      return matchesCategoryFilter(j, activeCategory);
    });
  }, [rawAdmissions, activeCategory]);

  const handleCategoryClick = (catId: CategoryId) => {
    // If clicking already selected filter, toggle back to all
    if (activeCategory === catId) {
      setActiveCategory('all');
    } else {
      setActiveCategory(catId);
    }
  };

  return (
    <div className="w-full">
      {/* Search Bar Container */}
      <div ref={searchContainerRef} className="max-w-xl mx-auto relative mb-4">
        <form onSubmit={handleSearchSubmit} className="relative flex items-center">
          <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
            <Search className="h-5 w-5 text-muted-foreground transition-colors" />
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
                executeSearch('');
              }
            }}
            onFocus={() => {
              if (searchInput.trim().length >= 2) setShowSuggestions(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search for Exams, Admissions, or Organizations..." 
            className="flex h-12 sm:h-13 w-full rounded-2xl border border-input/80 bg-card/70 backdrop-blur-md px-4 py-2 pl-12 pr-24 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shadow-sm transition-all"
          />

          {/* Dedicated Search Action Button */}
          <Button
            type="submit"
            disabled={isSearching}
            className="absolute right-1.5 top-1.5 bottom-1.5 px-4 rounded-xl font-semibold text-xs sm:text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
          >
            {isSearching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Search</span>
          </Button>
        </form>

        {/* Instant Client-side Suggestions Dropdown (Zero DB / Network Hits) */}
        {showSuggestions && suggestions.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-2 z-50 bg-card/95 backdrop-blur-xl border border-border/80 rounded-2xl shadow-xl overflow-hidden py-1.5 animate-in fade-in zoom-in-95 duration-150">
            <div className="px-3.5 py-1.5 text-[11px] font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5 border-b border-border/40">
              <Sparkles className="w-3 h-3 text-primary" />
              <span>Suggested Searches</span>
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

      {/* Quick Category Filters (UPSC, SSC, RRB) with Zero API Re-fetch Overhead */}
      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 max-w-2xl mx-auto mb-10 px-2">
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          const Icon = cat.icon;

          return (
            <button
              key={cat.id}
              onClick={() => handleCategoryClick(cat.id)}
              className={`group relative inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer border shadow-sm select-none active:scale-95 ${
                isActive
                  ? cat.activeClasses
                  : 'bg-card hover:bg-accent/80 text-muted-foreground hover:text-foreground border-border/70 hover:border-border'
              }`}
              title={cat.description}
            >
              <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 transition-transform group-hover:scale-110 ${
                isActive ? cat.iconActiveClasses : 'text-muted-foreground/80 group-hover:text-foreground'
              }`} />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Filter Info Banner */}
      {activeCategory !== 'all' && (
        <div className="max-w-7xl mx-auto mb-6 flex items-center justify-between gap-4 px-4 py-2.5 rounded-2xl bg-accent/40 border border-border/60 text-xs sm:text-sm backdrop-blur-sm transition-all animate-in fade-in duration-200">
          <div className="flex items-center gap-2 text-foreground font-medium">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>
              Showing {activeCategory.toUpperCase()} {activeCategory === 'rrb' ? '(Railways)' : activeCategory === 'ssc' ? '(Staff Selection)' : '(Civil Services)'} vacancies
            </span>
          </div>
          <button 
            onClick={() => setActiveCategory('all')}
            className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1.5 px-3 py-1 rounded-lg bg-background/60 hover:bg-background border border-border/50 shadow-xs transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            Clear filter
          </button>
        </div>
      )}

      {/* Stacked Layout for Latest Jobs and Admissions */}
      <div className="flex flex-col gap-12 w-full max-w-7xl mx-auto">
        
        {/* Latest Jobs Section */}
        <section className="flex flex-col">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="bg-violet-500/20 p-2.5 rounded-xl">
                <Building2 className="w-6 h-6 text-violet-600 dark:text-violet-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-foreground">Latest Jobs</h2>
                <p className="text-xs text-muted-foreground">
                  {activeCategory === 'all' 
                    ? 'Verified recruitment notifications across all government departments' 
                    : `Showing latest notifications for ${activeCategory.toUpperCase()}`}
                </p>
              </div>
            </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="bg-card border border-border/50 rounded-2xl p-5 h-[120px] flex flex-col animate-pulse shadow-sm">
                  <div className="h-4 bg-muted rounded w-3/4 mb-3"></div>
                  <div className="h-4 bg-muted rounded w-1/2"></div>
                  <div className="h-3 bg-muted rounded w-1/3 mt-auto"></div>
                </div>
              ))
            ) : filteredLatestJobs.length === 0 ? (
              <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50 flex flex-col items-center justify-center gap-3">
                <Building2 className="w-10 h-10 text-muted-foreground/60" />
                <p className="font-medium text-foreground">
                  No {activeCategory !== 'all' ? activeCategory.toUpperCase() : ''} jobs found
                </p>
                <p className="text-xs max-w-sm text-muted-foreground">
                  {appliedSearch ? `No jobs matched "${appliedSearch}". Try searching with different keywords.` : 'There are currently no active job postings under this category.'}
                </p>
                <div className="flex items-center gap-2 mt-2">
                  {appliedSearch && (
                    <Button 
                      variant="default" 
                      size="sm" 
                      onClick={handleClear}
                      className="rounded-xl"
                    >
                      Clear Search
                    </Button>
                  )}
                  {activeCategory !== 'all' && (
                    <Button 
                      variant="outline" 
                      size="sm" 
                      onClick={() => setActiveCategory('all')}
                      className="rounded-xl"
                    >
                      View All Jobs
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              filteredLatestJobs.slice(0, 50).map((item) => (
                <Link key={item.id} href={`/govt-jobs/${item.id}`} className="group bg-card hover:bg-accent/50 border border-border/50 hover:border-violet-500/30 rounded-2xl p-5 transition-all flex flex-col h-full shadow-sm hover:shadow-md min-h-[125px]">
                  <span className="text-sm font-semibold text-foreground group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors line-clamp-3 mb-3">
                    {item.title}
                  </span>
                  <div className="text-xs text-muted-foreground mt-auto flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-medium text-muted-foreground/80">Gohyred</span>
                    <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] font-medium ml-auto">
                      {item.startDate && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          <Calendar className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span>Start: <span className="font-semibold text-foreground/90">{item.startDate}</span></span>
                        </span>
                      )}
                      {item.lastDate && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                          <Clock className="w-3 h-3 text-rose-500 shrink-0" />
                          <span>Last: <span className="font-semibold text-foreground/90">{item.lastDate}</span></span>
                          {item.isExtended && <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 ml-0.5">(Ext.)</span>}
                        </span>
                      )}
                      <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-violet-500 shrink-0 hidden sm:block" />
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
          
          {filteredLatestJobs.length > 50 && (
            <div className="mt-6 text-center">
              <Link href="/govt-jobs/latest">
                <Button variant="outline" className="rounded-xl border-violet-200 hover:bg-violet-50 dark:border-violet-900/50 dark:hover:bg-violet-900/20 text-violet-700 dark:text-violet-400">
                  View All Latest Jobs <ChevronRight className="w-4 h-4 ml-2" />
                </Button>
              </Link>
            </div>
          )}
        </section>

        {/* Admissions Section - Displayed when 'All' is selected or when category has matching admissions */}
        {(activeCategory === 'all' || filteredAdmissions.length > 0) && (
          <section className="flex flex-col">
            <div className="flex items-center gap-3 mb-6">
              <div className="bg-emerald-500/20 p-2.5 rounded-xl">
                <GraduationCap className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-foreground">Admissions</h2>
                <p className="text-xs text-muted-foreground">National entrance examinations, counselling & admissions</p>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="bg-card border border-border/50 rounded-2xl p-5 h-[120px] flex flex-col animate-pulse shadow-sm">
                    <div className="h-4 bg-muted rounded w-3/4 mb-3"></div>
                    <div className="h-4 bg-muted rounded w-1/2"></div>
                    <div className="h-3 bg-muted rounded w-1/3 mt-auto"></div>
                  </div>
                ))
              ) : filteredAdmissions.length === 0 ? (
                <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50">No admissions found</div>
              ) : (
                filteredAdmissions.slice(0, 50).map((item) => (
                  <Link key={item.id} href={`/govt-jobs/${item.id}`} className="group bg-card hover:bg-accent/50 border border-border/50 hover:border-emerald-500/30 rounded-2xl p-5 transition-all flex flex-col h-full shadow-sm hover:shadow-md min-h-[125px]">
                    <span className="text-sm font-semibold text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors line-clamp-3 mb-3">
                      {item.title}
                    </span>
                    <div className="text-xs text-muted-foreground mt-auto flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-medium text-muted-foreground/80">Gohyred</span>
                      <div className="flex items-center gap-1.5 sm:gap-2 text-[11px] font-medium ml-auto">
                        {item.startDate && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <Calendar className="w-3 h-3 text-emerald-500 shrink-0" />
                            <span>Start: <span className="font-semibold text-foreground/90">{item.startDate}</span></span>
                          </span>
                        )}
                        {item.lastDate && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
                            <Clock className="w-3 h-3 text-rose-500 shrink-0" />
                            <span>Last: <span className="font-semibold text-foreground/90">{item.lastDate}</span></span>
                            {item.isExtended && <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 ml-0.5">(Ext.)</span>}
                          </span>
                        )}
                        <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-500 shrink-0 hidden sm:block" />
                      </div>
                    </div>
                  </Link>
                ))
              )}
            </div>
            
            {filteredAdmissions.length > 50 && (
              <div className="mt-6 text-center">
                <Link href="/govt-jobs/admissions">
                  <Button variant="outline" className="rounded-xl border-emerald-200 hover:bg-emerald-50 dark:border-emerald-900/50 dark:hover:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400">
                    View All Admissions <ChevronRight className="w-4 h-4 ml-2" />
                  </Button>
                </Link>
              </div>
            )}
          </section>
        )}

      </div>
    </div>
  );
}

