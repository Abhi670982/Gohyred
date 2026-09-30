"use client";

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { 
  ChevronRight, 
  ChevronLeft,
  ArrowLeft,
  Loader2,
  AlertCircle
} from 'lucide-react';
import { 
  GovtJobItem, 
  enrichGovtJob 
} from '@/lib/govt-jobs-utils';
import { GovtJobsLang } from '@/lib/govt-jobs-i18n';

function formatDate(isoString: string | null | undefined): string {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  const opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
  return d.toLocaleDateString('en-GB', opts);
}

export function ViewAllClient({ initialLang }: { initialLang: GovtJobsLang }) {
  const searchParams = useSearchParams();
  const router = useRouter();

  // Read filters from URL
  const category = searchParams.get('category') || 'all';
  const search = searchParams.get('q') || searchParams.get('search') || '';
  const state = searchParams.get('state') || '';
  const minAge = searchParams.get('minAge');
  const maxAge = searchParams.get('maxAge');
  const org = searchParams.get('org') || searchParams.get('organization') || '';
  const jobType = searchParams.get('jobType') || '';
  const status = searchParams.get('status') || '';
  const typeParam = searchParams.get('type') || 'job';
  
  const initialPage = Math.max(1, parseInt(searchParams.get('page') || '1', 10));

  const [jobs, setJobs] = useState<GovtJobItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [page, setPage] = useState(initialPage);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 20;

  const abortControllerRef = useRef<AbortController | null>(null);

  const fetchJobs = useCallback(async (targetPage: number) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setError(null);

    try {
      const qp = new URLSearchParams();
      if (category !== 'all') qp.set('category', category);
      if (search.trim()) qp.set('search', search.trim());
      if (state) qp.set('state', state);
      if (minAge) qp.set('minAge', minAge);
      if (maxAge) qp.set('maxAge', maxAge);
      if (org) qp.set('organization', org);
      if (jobType) qp.set('jobType', jobType);
      if (status) qp.set('status', status);
      qp.set('page', targetPage.toString());
      qp.set('limit', limit.toString());

      // Update URL without full refresh
      const newUrl = `${window.location.pathname}?${qp.toString()}&type=${typeParam}`;
      window.history.replaceState(null, '', newUrl);

      const res = await fetch(`/api/govt-jobs?${qp.toString()}`, {
        signal: controller.signal,
      });

      if (res.status === 304) {
        return;
      }

      if (!res.ok) {
        throw new Error(`Server returned error: ${res.status}`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        const sourceData = typeParam === 'admission' ? json.data.admissions : json.data.latestJobs;
        const enriched = (sourceData || []).map(enrichGovtJob);
        
        // For admissions, API currently doesn't paginate them properly (it slices 50).
        // If type is admission, we just use local pagination if it gave us 50.
        // But let's assume the API returns the correct page/totalPages for the requested items,
        // Wait, the API returns totalPages for `latestJobs` only.
        
        // Let's rely on json.data.total for total count.
        let actualTotal = json.data.total;
        if (typeParam === 'admission') {
           actualTotal = json.data.admissions.length; // Approximate, as API might not return total admissions accurately
           const startIndex = (targetPage - 1) * limit;
           setJobs(enriched.slice(startIndex, startIndex + limit));
           setTotalPages(Math.ceil(actualTotal / limit) || 1);
        } else {
           setJobs(enriched);
           setTotalPages(json.data.totalPages || 1);
        }
        setPage(targetPage);
      } else {
        throw new Error(json.error || 'Failed to fetch jobs');
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Fetch error:', err);
        setError('Unable to load jobs. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [category, search, state, minAge, maxAge, org, jobType, status, typeParam]);

  useEffect(() => {
    fetchJobs(page);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages) return;
    fetchJobs(newPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderPagination = () => {
    if (totalPages <= 1) return null;

    const pages = [];
    const maxVisible = 3;
    let start = Math.max(1, page - 1);
    const end = Math.min(totalPages, start + maxVisible - 1);
    
    if (end - start + 1 < maxVisible) {
      start = Math.max(1, end - maxVisible + 1);
    }

    if (start > 1) {
      pages.push(
        <Button key="first" variant="outline" size="sm" onClick={() => handlePageChange(1)} className="rounded-md w-8 h-8 p-0 cursor-pointer">1</Button>
      );
      if (start > 2) {
        pages.push(<span key="dots1" className="text-muted-foreground px-1">...</span>);
      }
    }

    for (let i = start; i <= end; i++) {
      pages.push(
        <Button 
          key={i} 
          variant={page === i ? 'default' : 'outline'} 
          size="sm" 
          onClick={() => handlePageChange(i)}
          className={`rounded-md w-8 h-8 p-0 cursor-pointer ${page === i ? 'bg-primary hover:bg-primary/90 text-primary-foreground' : ''}`}
        >
          {i}
        </Button>
      );
    }

    if (end < totalPages) {
      if (end < totalPages - 1) {
        pages.push(<span key="dots2" className="text-muted-foreground px-1">...</span>);
      }
      pages.push(
        <Button key="last" variant="outline" size="sm" onClick={() => handlePageChange(totalPages)} className="rounded-md w-8 h-8 p-0 cursor-pointer">{totalPages}</Button>
      );
    }

    return (
      <div className="flex items-center justify-center gap-1.5 mt-8 mb-4">
        {page > 1 && (
          <Button variant="outline" size="sm" onClick={() => handlePageChange(page - 1)} className="rounded-md h-8 px-3 cursor-pointer hidden sm:flex">
             &laquo; Previous
          </Button>
        )}
        {pages}
        {page < totalPages && (
          <Button variant="outline" size="sm" onClick={() => handlePageChange(page + 1)} className="rounded-md h-8 px-3 cursor-pointer text-primary font-medium">
             Next &raquo;
          </Button>
        )}
      </div>
    );
  };

  return (
    <div className="w-full">
      <div className="mb-6 flex items-center gap-4">
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => router.back()}
          className="rounded-full px-4 hover:bg-accent cursor-pointer text-muted-foreground"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back
        </Button>
        <h1 className="text-xl sm:text-2xl font-bold text-foreground">
          {typeParam === 'admission' ? 'All Admissions' : 'All Jobs'} {category !== 'all' && `- ${category.toUpperCase()}`}
        </h1>
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 flex items-center gap-3 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
          <Button variant="outline" size="sm" onClick={() => fetchJobs(page)} className="ml-auto rounded-lg text-xs h-8 border-rose-500/30 cursor-pointer">
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {loading ? (
          Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between p-4 bg-card border border-border/50 rounded-xl animate-pulse shadow-xs border-l-4 border-l-muted">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-muted shrink-0" />
                <div className="h-5 w-64 bg-muted rounded-md" />
              </div>
              <div className="h-4 w-24 bg-muted rounded-md shrink-0 ml-4" />
            </div>
          ))
        ) : jobs.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground bg-card rounded-2xl border border-border/50">
            No items found matching your criteria.
          </div>
        ) : (
          jobs.map((job) => {
            const isAdmission = typeParam === 'admission';
            return (
              <Link key={job.id} href={`/govt-jobs/${job.slug}`} className="block group">
                <div className={`flex items-center justify-between p-3.5 sm:p-4 bg-card hover:bg-accent/30 dark:hover:bg-accent/20 border border-border/60 rounded-xl shadow-xs border-l-4 transition-all ${
                  isAdmission 
                    ? 'border-l-emerald-500 hover:border-emerald-500/40 dark:hover:border-emerald-500/50' 
                    : 'border-l-primary hover:border-primary/40 dark:hover:border-primary/50'
                }`}>
                  <div className="flex items-center gap-3 sm:gap-4 overflow-hidden pr-2 flex-1">
                    <div className={`rounded-full w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center shrink-0 mt-0.5 self-start sm:self-auto ${
                      isAdmission 
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 group-hover:bg-emerald-500 group-hover:text-white' 
                        : 'bg-primary/15 text-primary group-hover:bg-primary group-hover:text-primary-foreground'
                    } transition-colors`}>
                      <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <h3 className={`text-sm sm:text-base font-semibold line-clamp-2 leading-snug ${
                      isAdmission
                        ? 'text-emerald-700 dark:text-emerald-400 group-hover:text-emerald-800 dark:group-hover:text-emerald-300'
                        : 'text-primary group-hover:text-primary/80'
                    }`}>
                      {job.title}
                    </h3>
                  </div>
                  <div className="text-[10px] sm:text-xs text-muted-foreground shrink-0 ml-2 sm:ml-4 font-medium flex flex-col items-end text-right min-w-[70px] max-w-[100px] sm:max-w-[140px] break-words">
                    <span className="opacity-80">Last Date:</span>
                    <span className="font-semibold text-foreground mt-0.5 whitespace-normal">
                      {job.lastDate || 'Not specified'}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })
        )}
      </div>

      {!loading && renderPagination()}
    </div>
  );
}
