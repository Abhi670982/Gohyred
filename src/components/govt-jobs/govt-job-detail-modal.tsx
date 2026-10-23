"use client";

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { 
  X, 
  ExternalLink, 
  FileText, 
  Calendar, 
  Clock, 
  Users, 
  ShieldCheck, 
  Building2, 
  CheckCircle2, 
  Loader2, 
  Globe, 
  ArrowUpRight 
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { 
  GovtJobItem, 
  cleanJobTitle, 
  processJobTables, 
  isGenuineGovLink, 
  CleanTable,
  getGovtJobOfficialUrl,
  getGovtJobApplyUrl,
  getGovtJobNotificationUrl,
  getGovtJobOrganization
} from '@/lib/govt-jobs-utils';
import { GovtJobsLang, GOVT_I18N } from '@/lib/govt-jobs-i18n';

interface GovtJobDetailModalProps {
  job: GovtJobItem | null;
  isOpen: boolean;
  onClose: () => void;
  lang?: GovtJobsLang;
}

export function GovtJobDetailModal({ job, isOpen, onClose, lang = 'en' }: GovtJobDetailModalProps) {
  const [detailedJob, setDetailedJob] = useState<GovtJobItem | null>(job);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const t = GOVT_I18N[lang].detail;

  // Sync state and fetch on-demand if detailed fields (extracted_json) are missing
  useEffect(() => {
    if (!isOpen || !job) {
      setDetailedJob(null);
      setFetchError(null);
      return;
    }

    setDetailedJob(job);

    // If extracted_json or tables are not present, fetch full record from API
    const needsFetch = !job.extracted_json || (
      !job.extracted_json.dates && 
      !job.extracted_json.vacancy_table && 
      !job.extracted_json.important_links
    );

    if (needsFetch) {
      let isMounted = true;
      setLoadingDetails(true);
      setFetchError(null);

      fetch(`/api/govt-jobs/${job.id}`)
        .then((res) => res.json())
        .then((resData) => {
          if (!isMounted) return;
          if (resData.success && resData.data) {
            setDetailedJob(resData.data);
          }
        })
        .catch((err) => {
          if (!isMounted) return;
          console.warn('Failed to load full job details for modal:', err);
          // Keep existing basic job data without failing
        })
        .finally(() => {
          if (isMounted) setLoadingDetails(false);
        });

      return () => {
        isMounted = false;
      };
    }
  }, [isOpen, job]);

  // Handle ESC key to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Completely lock background scroll (both html and body) when modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalBodyOverflow = document.body.style.overflow;
    const originalHtmlOverscroll = document.documentElement.style.overscrollBehavior;
    const originalBodyOverscroll = document.body.style.overscrollBehavior;
    const originalBodyPaddingRight = document.body.style.paddingRight;

    // Calculate scrollbar width to prevent layout shift
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    // Lock both root html and body to hide the browser window scrollbar
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';

    // Prevent wheel and touch events from bubbling to window/background
    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      const scrollable = target?.closest('.modal-scrollable-content') as HTMLElement | null;
      if (!scrollable) {
        if (e.cancelable) e.preventDefault();
        return;
      }

      // If at top or bottom boundaries of the modal content, prevent scroll chaining to background
      const { scrollTop, scrollHeight, clientHeight } = scrollable;
      const isScrollingUp = e.deltaY < 0;
      const isScrollingDown = e.deltaY > 0;

      if (isScrollingUp && scrollTop <= 0) {
        if (e.cancelable) e.preventDefault();
      } else if (isScrollingDown && scrollTop + clientHeight >= scrollHeight - 1) {
        if (e.cancelable) e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.modal-scrollable-content')) {
        if (e.cancelable) e.preventDefault();
      }
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });

    return () => {
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overscrollBehavior = originalHtmlOverscroll;
      document.body.style.overscrollBehavior = originalBodyOverscroll;
      document.body.style.paddingRight = originalBodyPaddingRight;
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('touchmove', handleTouchMove);
    };
  }, [isOpen]);

  if (!isOpen || !job) return null;

  const currentJob = detailedJob || job;
  const cleanTitle = cleanJobTitle(currentJob.title) || currentJob.title;
  const organization = currentJob.organizationName || (
    currentJob.organizations?.name?.toLowerCase() !== 'gohyred'
      ? currentJob.organizations?.short_name || currentJob.organizations?.name
      : null
  ) || getGovtJobOrganization(currentJob);

  const applyUrl = currentJob.applyUrl !== undefined ? currentJob.applyUrl : getGovtJobApplyUrl(currentJob);
  const notificationUrl = currentJob.notificationUrl !== undefined ? currentJob.notificationUrl : getGovtJobNotificationUrl(currentJob);
  const officialUrl = currentJob.officialUrl !== undefined ? currentJob.officialUrl : getGovtJobOfficialUrl(currentJob);
  const extracted = currentJob.extracted_json || {};

  // Extract fee items (strip competitor text, only show non-empty)
  const feeItems: string[] = Array.isArray(extracted.fee?.items) && extracted.fee.items.length > 0
    ? extracted.fee.items
    : Array.isArray(currentJob.fee?.items)
    ? currentJob.fee.items
    : typeof currentJob.fee?.details === 'string' && currentJob.fee.details.trim()
    ? [currentJob.fee.details.trim()]
    : [];

  // Extract eligibility/age items
  const eligibilityItems: string[] = Array.isArray(extracted.eligibility?.items) && extracted.eligibility.items.length > 0
    ? extracted.eligibility.items
    : Array.isArray(currentJob.eligibility?.items)
    ? currentJob.eligibility.items
    : typeof currentJob.eligibility?.details === 'string' && currentJob.eligibility.details.trim()
    ? [currentJob.eligibility.details.trim()]
    : [];

  // Extract all relevant date strings
  const dateEntries: string[] = Array.isArray(extracted.dates) && extracted.dates.length > 0
    ? extracted.dates
    : [];

  // Extract clean tables
  const cleanTables: CleanTable[] = processJobTables(currentJob);

  // Extract genuine verified important links
  const verifiedImportantLinks = Array.isArray(extracted.important_links)
    ? extracted.important_links.filter(isGenuineGovLink)
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="govt-job-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200 overflow-hidden overscroll-none"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[90vh] bg-background border border-border/80 rounded-2xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <header className="sticky top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border/70 p-5 sm:p-6 pb-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              {/* Badges Bar */}
              <div className="flex items-center gap-2 flex-wrap mb-2.5">
                <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0 border border-primary/20">
                  <Building2 className="w-3.5 h-3.5" />
                </div>

                {organization && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-muted text-foreground border border-border/60">
                    {organization}
                  </span>
                )}

                {currentJob.sources?.name?.toLowerCase().includes('admission') && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                    Admission
                  </span>
                )}

                {currentJob.isExtended && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                    <Clock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                    <span>Deadline Extended</span>
                  </span>
                )}
              </div>

              {/* Title */}
              <h2
                id="govt-job-modal-title"
                className="text-lg sm:text-2xl font-extrabold text-foreground leading-snug break-words"
              >
                {cleanTitle}
              </h2>
            </div>

            {/* Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-accent/80 transition-colors focus:outline-none focus:ring-2 focus:ring-primary cursor-pointer shrink-0"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Quick Date & Vacancy Badges */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 mt-3 pt-3 border-t border-border/40 text-xs">
            {currentJob.startDate && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 font-medium">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>{t.starts} <strong className="text-foreground">{currentJob.startDate}</strong></span>
              </span>
            )}

            {currentJob.lastDate && (
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
                currentJob.isExtended
                  ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/25'
                  : 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20'
              }`}>
                <span className={`w-2 h-2 rounded-full ${currentJob.isExtended ? 'bg-amber-500' : 'bg-rose-500'}`} />
                <span>{t.ends} <strong className="text-foreground">{currentJob.lastDate}</strong></span>
                {currentJob.isExtended && <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 ml-0.5">{t.extended}</span>}
              </span>
            )}

            {currentJob.vacancies && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 text-primary border border-primary/20 font-medium">
                <Users className="w-3.5 h-3.5" />
                <span>Vacancies: <strong className="text-foreground">{currentJob.vacancies}</strong></span>
              </span>
            )}
          </div>
        </header>

        {/* Scrollable Content Body */}
        <div className="modal-scrollable-content overflow-y-auto overscroll-contain p-5 sm:p-6 sm:px-8 space-y-6 flex-1 focus:outline-none">
          {loadingDetails && (
            <div className="flex items-center justify-center p-4 bg-primary/5 rounded-xl border border-primary/10 text-xs text-primary font-medium gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Fetching complete notification details...</span>
            </div>
          )}

          {/* Official Verification Notice */}
          <div className="flex items-start gap-3 p-3.5 sm:p-4 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs sm:text-sm">
            <ShieldCheck className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed m-0">
              Official government recruitment details. Please verify all eligibility criteria and guidelines directly on the official notification before applying.
            </p>
          </div>

          {/* Short Information (if present) */}
          {extracted.short_info && (
            <section className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                <span>Short Information</span>
              </h4>
              <p className="text-sm text-foreground/90 leading-relaxed m-0 whitespace-pre-line">
                {extracted.short_info}
              </p>
            </section>
          )}

          {/* Dates & Fee 2-Column Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Important Dates Box */}
            <section className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-primary" />
                <span>Important Dates</span>
              </h4>

              {dateEntries.length > 0 ? (
                <ul className="space-y-2.5 list-none p-0 m-0 text-xs sm:text-sm">
                  {dateEntries.map((item, idx) => {
                    const colonIdx = item.indexOf(':');
                    const label = colonIdx !== -1 ? item.substring(0, colonIdx).trim() : item.trim();
                    const val = colonIdx !== -1 ? item.substring(colonIdx + 1).trim() : '';

                    return (
                      <li key={idx} className="flex flex-col border-b border-border/40 pb-2 last:border-0 last:pb-0">
                        <span className="font-semibold text-foreground">{label}</span>
                        {val && <span className="text-muted-foreground text-xs mt-0.5">{val}</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="space-y-2 text-xs sm:text-sm">
                  {currentJob.startDate && (
                    <div className="flex justify-between py-1 border-b border-border/40">
                      <span className="text-muted-foreground">Application Start</span>
                      <span className="font-bold text-foreground">{currentJob.startDate}</span>
                    </div>
                  )}
                  {currentJob.lastDate && (
                    <div className="flex justify-between py-1 border-b border-border/40">
                      <span className="text-muted-foreground">Last Date for Apply</span>
                      <span className="font-bold text-foreground">
                        {currentJob.lastDate} {currentJob.isExtended ? '(Extended)' : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Application Fee Box (only if fee items exist) */}
            {feeItems.length > 0 && (
              <section className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold">₹</span>
                  <span>Application Fee</span>
                </h4>
                <ul className="space-y-2 list-none p-0 m-0 text-xs sm:text-sm">
                  {feeItems.map((fee, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-foreground/90">
                      <span className="text-primary font-bold mt-0.5">•</span>
                      <span>{fee}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Age Limit & Eligibility (only if items exist) */}
          {eligibilityItems.length > 0 && (
            <section className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                Eligibility & Age Limit
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {eligibilityItems.map((elig, idx) => (
                  <div key={idx} className="bg-muted/30 p-3.5 rounded-xl border border-border/50 text-xs sm:text-sm text-foreground/90">
                    {elig}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Clean Vacancy & Category Tables (only if genuine tables exist) */}
          {cleanTables.map((tbl, tblIdx) => (
            <section key={tblIdx} className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs overflow-hidden">
              {tbl.title && (
                <h4 className="text-sm font-bold text-foreground mb-3 flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-primary" />
                  <span>{tbl.title}</span>
                </h4>
              )}
              <div className="w-full overflow-x-auto rounded-xl border border-border/60">
                <table className="w-full text-xs sm:text-sm border-collapse table-auto text-left">
                  <thead className="bg-primary/10 text-primary font-bold">
                    <tr>
                      {tbl.headers.map((col, cIdx) => (
                        <th
                          key={cIdx}
                          className="px-3 py-2.5 font-bold border-b border-border/60 align-middle whitespace-nowrap"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {tbl.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-muted/30 transition-colors">
                        {tbl.headers.map((_, cIdx) => {
                          const cell = row[cIdx] || '';
                          const isFirstCol = cIdx === 0;
                          return (
                            <td
                              key={cIdx}
                              className={`px-3 py-2.5 align-middle ${
                                isFirstCol ? 'font-semibold text-foreground' : 'text-muted-foreground'
                              }`}
                            >
                              <div className="whitespace-pre-line leading-relaxed max-w-sm">
                                {cell}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}

          {/* Important Links Section */}
          <section className="bg-card border border-border/60 rounded-2xl p-4 sm:p-5 shadow-2xs">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
              Official Links & Resources
            </h4>
            <div className="flex flex-wrap gap-2.5">
              {applyUrl && (
                <a href={applyUrl} target="_blank" rel="noopener noreferrer">
                  <Button variant="default" size="sm" className="rounded-xl font-semibold gap-1.5 shadow-xs cursor-pointer">
                    <span>Apply Online</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </a>
              )}

              {notificationUrl && (
                <a href={notificationUrl} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="sm" className="rounded-xl font-semibold gap-1.5 border-border/80 cursor-pointer">
                    <FileText className="w-3.5 h-3.5 text-primary" />
                    <span>Download Official Notification</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Button>
                </a>
              )}

              {officialUrl && officialUrl !== applyUrl && (
                <a href={officialUrl} target="_blank" rel="noopener noreferrer">
                  <Button
                    variant="outline"
                    size="sm"
                    className={`rounded-xl font-semibold gap-2 shadow-2xs hover:shadow-xs transition-all cursor-pointer group ${
                      !applyUrl
                        ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-600 hover:border-blue-700 shadow-sm'
                        : 'bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/30 hover:border-blue-500/50'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                        !applyUrl ? 'bg-white/20 text-white' : 'bg-blue-500/20 text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                    </div>
                    <span>Official Website</span>
                    <ExternalLink
                      className={`w-3.5 h-3.5 shrink-0 ${
                        !applyUrl ? 'text-white/90' : 'text-blue-600 dark:text-blue-400'
                      } group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform`}
                    />
                  </Button>
                </a>
              )}

              {/* Extra links from verifiedImportantLinks */}
              {verifiedImportantLinks.map((link: { label: string; url: string }, idx: number) => {
                const labelLow = link.label.toLowerCase();
                if (
                  (applyUrl && labelLow.includes('apply')) ||
                  (notificationUrl && labelLow.includes('notification')) ||
                  (officialUrl && labelLow.includes('official website'))
                ) {
                  return null; // Skip duplicates
                }

                return (
                  <a key={idx} href={link.url} target="_blank" rel="noopener noreferrer">
                    <Button variant="outline" size="sm" className="rounded-xl font-semibold gap-1.5 border-border/80 cursor-pointer">
                      <span>{link.label}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </a>
                );
              })}
            </div>
          </section>
        </div>

        {/* Sticky Footer Action Area */}
        <footer className="sticky bottom-0 z-20 bg-background/95 backdrop-blur-md border-t border-border/70 p-4 sm:p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl font-semibold px-4 h-10 border-border/80 hover:bg-accent cursor-pointer"
            >
              Close
            </Button>

            {currentJob.id && (
              <Link href={`/govt-jobs/${currentJob.id}`}>
                <Button
                  type="button"
                  variant="ghost"
                  className="rounded-xl font-semibold text-xs sm:text-sm text-muted-foreground hover:text-foreground hidden sm:flex items-center gap-1 cursor-pointer"
                >
                  <span>Open Full Page</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2">
            {notificationUrl && (
              <a href={notificationUrl} target="_blank" rel="noopener noreferrer" className="hidden sm:block">
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-xl font-semibold h-10 px-4 flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4" />
                  <span>Notification</span>
                </Button>
              </a>
            )}

            {applyUrl ? (
              <a href={applyUrl} target="_blank" rel="noopener noreferrer">
                <Button
                  type="button"
                  variant="default"
                  className="rounded-xl font-semibold h-10 px-5 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm hover:shadow transition-all flex items-center gap-1.5 cursor-pointer active:scale-98"
                >
                  <span>Apply Now</span>
                  <ExternalLink className="w-4 h-4" />
                </Button>
              </a>
            ) : officialUrl ? (
              <a href={officialUrl} target="_blank" rel="noopener noreferrer">
                <Button
                  type="button"
                  variant="default"
                  className="rounded-xl font-semibold h-10 px-5 bg-blue-600 hover:bg-blue-700 text-white shadow-sm hover:shadow transition-all flex items-center gap-1.5 cursor-pointer active:scale-98"
                >
                  <Globe className="w-4 h-4" />
                  <span>Visit Official Website</span>
                  <ExternalLink className="w-4 h-4" />
                </Button>
              </a>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled
                className="rounded-xl text-xs h-10 text-muted-foreground/60 border-dashed cursor-not-allowed opacity-70"
              >
                Apply Unavailable
              </Button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
