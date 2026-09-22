"use client";

import React, { useState, useEffect, useMemo } from 'react';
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
  X
} from 'lucide-react';

interface Job {
  id: string;
  title: string;
  created_at: string;
  startDate?: string | null;
  lastDate?: string | null;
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
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<CategoryId>('all');
  const [rawLatestJobs, setRawLatestJobs] = useState<Job[]>(initialLatestJobs);
  const [rawAdmissions, setRawAdmissions] = useState<Job[]>(initialAdmissions);
  const [loading, setLoading] = useState(false);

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

  // Instant client-side filtering for both Category AND Search text (0 API calls, 0 DB hits)
  const filteredLatestJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawLatestJobs.filter(j => {
      const matchCat = matchesCategoryFilter(j, activeCategory);
      const matchSearch = !q || j.title.toLowerCase().includes(q) || (j.organizations?.name?.toLowerCase().includes(q) ?? false);
      return matchCat && matchSearch;
    });
  }, [rawLatestJobs, activeCategory, search]);

  const filteredAdmissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawAdmissions.filter(j => {
      const matchCat = matchesCategoryFilter(j, activeCategory);
      const matchSearch = !q || j.title.toLowerCase().includes(q) || (j.organizations?.name?.toLowerCase().includes(q) ?? false);
      return matchCat && matchSearch;
    });
  }, [rawAdmissions, activeCategory, search]);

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
      {/* Search Bar */}
      <div className="max-w-xl mx-auto relative group mb-4">
        <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
          <Search className="h-5 w-5 text-muted-foreground group-focus-within:text-primary transition-colors" />
        </div>
        <input 
          type="text" 
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search for Exams, Admissions, or Organizations..." 
          className="flex h-12 w-full rounded-2xl border border-input/80 bg-card/70 backdrop-blur-md px-4 py-2 pl-12 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shadow-sm transition-all"
        />
        {search && (
          <button 
            onClick={() => setSearch('')}
            className="absolute inset-y-0 right-4 flex items-center text-muted-foreground hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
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
                  {search ? `No jobs matched "${search}". Try searching with different keywords.` : 'There are currently no active job postings under this category.'}
                </p>
                {activeCategory !== 'all' && (
                  <Button 
                    variant="outline" 
                    size="sm" 
                    onClick={() => setActiveCategory('all')}
                    className="mt-2 rounded-xl"
                  >
                    View All Jobs
                  </Button>
                )}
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

