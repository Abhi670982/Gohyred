"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Building2, Search, GraduationCap, Loader2, ChevronRight } from 'lucide-react';

interface Job {
  id: string;
  title: string;
  created_at: string;
  organizations?: {
    name: string;
    short_name: string;
    state: string;
  };
}

export function GovtJobsClient() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [latestJobs, setLatestJobs] = useState<Job[]>([]);
  const [admissions, setAdmissions] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);

  // Debounce search
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 400);
    return () => clearTimeout(handler);
  }, [search]);

  // Fetch data from API
  useEffect(() => {
    const fetchJobs = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/govt-jobs?search=${encodeURIComponent(debouncedSearch)}`);
        const data = await res.json();
        if (data.success) {
          setLatestJobs(data.data.latestJobs || []);
          setAdmissions(data.data.admissions || []);
        }
      } catch (error) {
        console.error("Failed to fetch govt jobs", error);
      } finally {
        setLoading(false);
      }
    };
    
    fetchJobs();
  }, [debouncedSearch]);

  return (
    <div className="w-full">
      {/* Search Bar */}
      <div className="max-w-xl mx-auto relative group mb-6">
        <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
          <Search className="h-5 w-5 text-muted-foreground group-focus-within:text-primary transition-colors" />
        </div>
        <input 
          type="text" 
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search for Exams, Results, or Organizations..." 
          className="flex h-12 w-full rounded-xl border border-input/80 bg-background/80 backdrop-blur-md px-4 py-2 pl-12 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 shadow-sm transition-all"
        />
        {loading && (
           <div className="absolute inset-y-0 right-4 flex items-center pointer-events-none">
              <Loader2 className="h-4 w-4 text-primary animate-spin" />
           </div>
        )}
      </div>

      {/* Stacked Layout for Latest Jobs and Admissions */}
      <div className="flex flex-col gap-12 w-full max-w-7xl mx-auto">
        
        {/* Latest Jobs Section */}
        <section className="flex flex-col">
          <div className="flex items-center gap-3 mb-6">
            <div className="bg-violet-500/20 p-2.5 rounded-xl">
              <Building2 className="w-6 h-6 text-violet-600 dark:text-violet-400" />
            </div>
            <h2 className="text-2xl font-bold text-foreground">Latest Jobs</h2>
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
            ) : latestJobs.length === 0 ? (
              <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50">No jobs found</div>
            ) : (
              latestJobs.slice(0, 50).map((item) => (
                <Link key={item.id} href={`/govt-jobs/${item.id}`} className="group bg-card hover:bg-accent/50 border border-border/50 hover:border-violet-500/30 rounded-2xl p-5 transition-all flex flex-col h-full shadow-sm hover:shadow-md min-h-[120px]">
                  <span className="text-sm font-semibold text-foreground group-hover:text-violet-600 dark:group-hover:text-violet-400 transition-colors line-clamp-3 mb-2">
                    {item.title}
                  </span>
                  <span className="text-xs text-muted-foreground mt-auto flex items-center justify-between">
                    {item.organizations?.name === 'Sarkari Result' ? 'Gohyred' : (item.organizations?.name || "Official Source")}
                    <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-violet-500" />
                  </span>
                </Link>
              ))
            )}
          </div>
          
          {latestJobs.length > 50 && (
            <div className="mt-6 text-center">
              <Link href="/govt-jobs/latest">
                <Button variant="outline" className="rounded-xl border-violet-200 hover:bg-violet-50 dark:border-violet-900/50 dark:hover:bg-violet-900/20 text-violet-700 dark:text-violet-400">
                  View All Latest Jobs <ChevronRight className="w-4 h-4 ml-2" />
                </Button>
              </Link>
            </div>
          )}
        </section>

        {/* Admissions Section */}
        <section className="flex flex-col">
          <div className="flex items-center gap-3 mb-6">
            <div className="bg-emerald-500/20 p-2.5 rounded-xl">
              <GraduationCap className="w-6 h-6 text-emerald-600 dark:text-emerald-400" />
            </div>
            <h2 className="text-2xl font-bold text-foreground">Admissions</h2>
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
            ) : admissions.length === 0 ? (
              <div className="col-span-full p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50">No admissions found</div>
            ) : (
              admissions.slice(0, 50).map((item) => (
                <Link key={item.id} href={`/govt-jobs/${item.id}`} className="group bg-card hover:bg-accent/50 border border-border/50 hover:border-emerald-500/30 rounded-2xl p-5 transition-all flex flex-col h-full shadow-sm hover:shadow-md min-h-[120px]">
                  <span className="text-sm font-semibold text-foreground group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors line-clamp-3 mb-2">
                    {item.title}
                  </span>
                  <span className="text-xs text-muted-foreground mt-auto flex items-center justify-between">
                    {item.organizations?.name === 'Sarkari Result' ? 'Gohyred' : (item.organizations?.name || "Official Source")}
                    <ChevronRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity text-emerald-500" />
                  </span>
                </Link>
              ))
            )}
          </div>
          
          {admissions.length > 50 && (
            <div className="mt-6 text-center">
              <Link href="/govt-jobs/admissions">
                <Button variant="outline" className="rounded-xl border-emerald-200 hover:bg-emerald-50 dark:border-emerald-900/50 dark:hover:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400">
                  View All Admissions <ChevronRight className="w-4 h-4 ml-2" />
                </Button>
              </Link>
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
