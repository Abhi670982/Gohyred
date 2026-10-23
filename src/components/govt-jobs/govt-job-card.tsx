"use client";

import React from 'react';
import Link from 'next/link';
import { 
  Building2, 
  GraduationCap, 
  Landmark, 
  Briefcase, 
  Train, 
  Calendar, 
  Clock, 
  ExternalLink, 
  FileText, 
  Users,
  Sparkles,
  Globe
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { 
  GovtJobItem, 
  cleanJobTitle,
  getGovtJobOrganization,
  getGovtJobApplyUrl,
  getGovtJobOfficialUrl,
  getGovtJobNotificationUrl
} from '@/lib/govt-jobs-utils';
import { GovtJobsLang, GOVT_I18N } from '@/lib/govt-jobs-i18n';
import { GovtOrgLogo } from './govt-org-logo';

interface GovtJobCardProps {
  job: GovtJobItem;
  jobType?: 'job' | 'admission';
  layout?: 'row' | 'grid';
  onOpenDescription?: (job: GovtJobItem) => void;
  lang?: GovtJobsLang;
  isNew?: boolean;
}

export function GovtJobCard({ 
  job, 
  jobType = 'job', 
  layout = 'row',
  onOpenDescription,
  lang = 'en',
  isNew = false,
}: GovtJobCardProps) {
  const t = GOVT_I18N[lang || 'en'].card;
  const isAdmission = jobType === 'admission' || job.sources?.name?.toLowerCase().includes('admission');
  const lowerTitle = (job.title || '').toLowerCase();
  const isAdmitCard = lowerTitle.includes('admit card') || lowerTitle.includes('hall ticket');
  const isResult = lowerTitle.includes('result') || lowerTitle.includes('score card');

  const cleanTitle = cleanJobTitle(job.title) || job.title;
  const displayTitle = cleanTitle;
  const organization = job.organizationName || (job.organizations?.name?.toLowerCase() !== 'gohyred' ? job.organizations?.short_name || job.organizations?.name : null) || getGovtJobOrganization(job);
  const applyUrl = job.applyUrl !== undefined ? job.applyUrl : getGovtJobApplyUrl(job);
  const officialUrl = job.officialUrl !== undefined ? job.officialUrl : getGovtJobOfficialUrl(job);
  const notificationUrl = getGovtJobNotificationUrl(job);
  const detailPageUrl = `/govt-jobs/${job.slug || job.id}${lang === 'hi' ? '?lang=hi' : ''}`;


  // Determine Central vs State Government
  const lowerOrg = `${job.title} ${organization || ''}`.toLowerCase();
  const isStateGov = Boolean(
    (job.state && job.state !== 'All India' && !job.state.toLowerCase().includes('central')) ||
    lowerOrg.includes('state') ||
    lowerOrg.includes('high court') ||
    lowerOrg.includes('upsssc') ||
    lowerOrg.includes('bpsc') ||
    lowerOrg.includes('rpsc') ||
    lowerOrg.includes('mppsc') ||
    lowerOrg.includes('wbpsc') ||
    lowerOrg.includes('police')
  );
  const govTypeLabel = isStateGov ? 'State Government' : 'Central Government';

  // Check if job is recently posted (within 14 days) or explicitly marked new
  const jobIsNew = isNew || (() => {
    if (!job.created_at) return false;
    const created = new Date(job.created_at).getTime();
    return Date.now() - created < 14 * 24 * 60 * 60 * 1000;
  })();

  // Helper to format clean display date without trailing time/extension text
  const formatCardDate = (rawDate: string | null | undefined): string => {
    if (!rawDate) return '';
    const cleaned = rawDate
      .replace(/,\s*till\s+[\d:apm\s]+/i, '')
      .replace(/\s*\(.*extended.*\)/i, '')
      .replace(/\s*upto\s+[\d:apm\s]+/i, '')
      .replace(/\s*\(.*last date.*\)/i, '')
      .trim();

    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Check for DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY
    const dmY = cleaned.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
    if (dmY) {
      const day = dmY[1].padStart(2, '0');
      const monthIdx = parseInt(dmY[2], 10) - 1;
      let year = parseInt(dmY[3], 10);
      if (year < 100) year += 2000;
      if (monthIdx >= 0 && monthIdx <= 11) {
        return `${day} ${MONTHS[monthIdx]} ${year.toString().slice(-2)}`;
      }
    }

    // Check if it's already in DD MMM YYYY format from the API
    const dMmmY = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})$/);
    if (dMmmY) {
      const day = dMmmY[1].padStart(2, '0');
      const monthStr = dMmmY[2];
      const yearStr = dMmmY[3].slice(-2);
      return `${day} ${monthStr} ${yearStr}`;
    }

    let d = new Date(cleaned);
    if (!isNaN(d.getTime())) {
      const day = d.getDate().toString().padStart(2, '0');
      const monthStr = MONTHS[d.getMonth()];
      const yearStr = d.getFullYear().toString().slice(-2);
      return `${day} ${monthStr} ${yearStr}`;
    }

    return cleaned;
  };

  const isExtendedLocal = job.isExtended || /extended/i.test(job.lastDate || '');

  const displayStartDate = formatCardDate(job.startDate) || job.startDate || t.notSpecified;
  const displayLastDate = formatCardDate(job.lastDate) || job.lastDate || t.notSpecified;

  // -------------------------------------------------------------
  // 1. Horizontal Row Layout (Exact Match to Image 2)
  // -------------------------------------------------------------
  if (layout === 'row') {
    return (
      <article className="group bg-card hover:bg-card/95 border border-border/70 hover:border-primary/40 rounded-2xl p-4 sm:p-5 shadow-xs hover:shadow-md transition-all duration-200 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        {/* Left Section: Logo + Title + Tags */}
        <div className="flex items-start sm:items-center gap-3.5 sm:gap-4 flex-1 min-w-[240px]">
          {/* Logo */}
          <GovtOrgLogo
            orgName={organization}
            jobTitle={displayTitle}
            logoUrl={(job as any).companyLogo || (job as any).logo_url}
            officialUrl={officialUrl}
            size={48}
            className="shrink-0 transition-transform group-hover:scale-105 w-9 h-9 sm:w-[48px] sm:h-[48px]"
          />

          {/* Title & Meta Details */}
          <div className="flex flex-col gap-1.5 min-w-0 flex-1">
            {/* Top Row: Organization Pill + "New" Badge */}
            <div className="flex items-center gap-2 flex-wrap">
              {organization && (
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border border-sky-200/80 dark:border-sky-800 truncate max-w-[240px]">
                  {organization}
                </span>
              )}
              {jobIsNew && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800 uppercase tracking-wide">
                  New
                </span>
              )}
            </div>

            {/* Job Title */}
            <Link href={detailPageUrl} className="block group/title">
              <h3
                className="text-sm sm:text-base font-bold text-foreground group-hover/title:text-primary transition-colors line-clamp-2 leading-snug cursor-pointer"
                title={job.title}
              >
                {displayTitle}
              </h3>
            </Link>

            {/* Bottom Badges */}
            <div className="flex items-center gap-2 flex-wrap text-[11px]">
              <span className="px-2 py-0.5 rounded-md bg-muted/80 text-muted-foreground font-medium">
                Government Job
              </span>
              <span className="px-2 py-0.5 rounded-md bg-muted/80 text-muted-foreground font-medium">
                {govTypeLabel}
              </span>
              {job.vacancies ? (
                <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  <span>{job.vacancies} Vacancies</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Right Section: Date Boxes + Action Buttons */}
        <div className="flex flex-col sm:flex-row xl:flex-row items-stretch sm:items-center justify-between xl:justify-end gap-3 sm:gap-4 shrink-0 pt-3 xl:pt-0 border-t xl:border-t-0 border-border/50 w-full xl:w-auto">
          {/* Structured Date UI Boxes */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full sm:w-auto shrink-0">
            {/* Box 1: Application Start */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 dark:bg-emerald-500/10 px-3 py-2 flex flex-col justify-center w-full sm:w-[135px] shrink-0">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="truncate">{t.applicationStart}</span>
              </div>
              <div className="text-xs sm:text-[13px] font-bold text-foreground tracking-tight truncate">
                {displayStartDate}
              </div>
            </div>

            {/* Box 2: Last Date */}
            <div
              className={`rounded-xl border px-3 py-2 flex flex-col justify-center w-full sm:w-[135px] shrink-0 ${
                isExtendedLocal
                  ? 'border-amber-500/35 bg-amber-500/10 dark:bg-amber-500/15'
                  : 'border-rose-500/25 bg-rose-500/5 dark:bg-rose-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold mb-0.5">
                <div
                  className={`flex items-center gap-1.5 truncate ${
                    isExtendedLocal
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-rose-700 dark:text-rose-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isExtendedLocal ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                  />
                  <span className="truncate">{t.lastDate}</span>
                </div>
                {isExtendedLocal && (
                  <span className="text-[9px] font-extrabold text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1 py-0.2 rounded shrink-0 leading-none">
                    {t.extendedBadge}
                  </span>
                )}
              </div>
              <div className="text-xs sm:text-[13px] font-bold text-foreground tracking-tight truncate">
                {displayLastDate}
              </div>
            </div>
          </div>

          {/* Action Buttons: [ Description ]  [ Apply Now / Official Website ] */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 w-full sm:w-auto shrink-0">
            {onOpenDescription ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenDescription(job)}
                className="w-full sm:w-auto rounded-xl font-semibold text-xs sm:text-sm h-9 px-3.5 border-border/80 hover:bg-accent hover:text-accent-foreground transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                aria-label={`View description for ${displayTitle}`}
              >
                <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{t.description}</span>
              </Button>
            ) : (
              <Link href={detailPageUrl} className="w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 px-3.5 border-border/80 hover:bg-accent hover:text-accent-foreground transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  aria-label={`View description for ${displayTitle}`}
                >
                  <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>{t.description}</span>
                </Button>
              </Link>
            )}

            {applyUrl ? (
              <a
                href={applyUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:w-auto"
              >
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto rounded-xl font-semibold text-xs sm:text-sm h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                  aria-label={isAdmitCard ? `Download admit card for ${displayTitle}` : `Apply now for ${displayTitle}`}
                >
                  <span>{isAdmitCard ? t.admitCard : isResult ? t.checkResult : t.applyNow}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </a>
            ) : officialUrl ? (
              <a
                href={officialUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:w-auto"
              >
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto rounded-xl font-semibold text-xs sm:text-sm h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                  aria-label={`Official website for ${displayTitle}`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span className="truncate">{t.officialWebsite}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </Button>
              </a>
            ) : notificationUrl ? (
              <a
                href={notificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:w-auto"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full sm:w-auto rounded-xl font-semibold text-xs sm:text-sm h-9 px-3.5 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/30 shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                  aria-label={`Official Notification for ${displayTitle}`}
                >
                  <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                  <span>{t.noticeOnly || "Notice"}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </Button>
              </a>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled
                className="w-full sm:w-auto rounded-xl text-xs h-9 px-3 text-muted-foreground/60 border-dashed cursor-not-allowed opacity-70"
                title="Link not available"
              >
                <span>{isAdmitCard ? t.noticeOnly : t.applyUnavailable}</span>
              </Button>
            )}
          </div>
        </div>
      </article>
    );
  }

  // -------------------------------------------------------------
  // 2. Compact Grid Layout (Fallback / Alternate Mode)
  // -------------------------------------------------------------
  return (
    <article
      className="group relative bg-card hover:bg-card/95 border border-border/70 hover:border-primary/40 rounded-2xl p-5 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col h-full overflow-hidden"
    >
      {/* Top Meta Header: Icon + Org Badge */}
      <div className="flex items-center gap-2.5 mb-3">
        <GovtOrgLogo
          orgName={organization}
          jobTitle={displayTitle}
          logoUrl={(job as any).companyLogo || (job as any).logo_url}
          officialUrl={officialUrl}
          size={32}
          className="shrink-0 w-7 h-7 sm:w-8 sm:h-8"
        />

        {organization && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-muted/80 text-foreground border border-border/60 truncate max-w-[200px]">
            {organization}
          </span>
        )}
      </div>

      {/* Job Title */}
      <Link href={detailPageUrl} className="block mb-2 group/title">
        <h3
          className="text-sm sm:text-base font-bold text-foreground group-hover/title:text-primary transition-colors line-clamp-2 leading-snug cursor-pointer"
          title={job.title}
        >
          {displayTitle}
        </h3>
      </Link>

      {/* Optional Vacancies Badge */}
      {job.vacancies ? (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mb-3 font-medium">
          <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>{t.vacancies}: <strong className="text-foreground">{job.vacancies}</strong></span>
        </div>
      ) : null}

      {/* Structured Date / Status UI Boxes */}
      <div className="w-full max-w-[320px] mx-auto grid grid-cols-2 gap-4 sm:gap-5 my-auto py-2">
        {/* Application Start Box */}
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 dark:bg-emerald-500/10 px-3 py-2 flex flex-col justify-center transition-colors">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate">{t.applicationStart}</span>
          </div>
          <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight truncate">
            {displayStartDate}
          </div>
        </div>

        {/* Last Date Box */}
        <div
          className={`rounded-xl border px-3 py-2 flex flex-col justify-center transition-colors ${
            isExtendedLocal
              ? 'border-amber-500/35 bg-amber-500/10 dark:bg-amber-500/15'
              : 'border-rose-500/25 bg-rose-500/5 dark:bg-rose-500/10'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-xs font-semibold mb-0.5">
            <div className={`flex items-center gap-1.5 truncate ${
              isExtendedLocal ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isExtendedLocal ? 'bg-amber-500' : 'bg-rose-500'}`} />
              <span className="truncate">{t.lastDate}</span>
            </div>
            {isExtendedLocal && (
              <span className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded shrink-0 leading-none">
                {t.extendedBadge}
              </span>
            )}
          </div>
          <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight truncate">
            {displayLastDate}
          </div>
        </div>
      </div>

      {/* Action Buttons: [ Description ]  [ Apply Now / Official Website ] */}
      <div className="pt-3 mt-3 border-t border-border/60">
        <div className="w-full max-w-[320px] mx-auto flex items-center gap-4 sm:gap-5">
          {onOpenDescription ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenDescription(job)}
              className="flex-1 rounded-xl font-semibold text-xs sm:text-sm h-9 border-border/80 hover:bg-accent hover:text-accent-foreground transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <FileText className="w-3.5 h-3.5 text-muted-foreground" />
              <span>{t.description}</span>
            </Button>
          ) : (
            <Link href={detailPageUrl} className="flex-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 border-border/80 hover:bg-accent hover:text-accent-foreground transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
              >
                <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{t.description}</span>
              </Button>
            </Link>
          )}

          {applyUrl ? (
            <a
              href={applyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 bg-blue-600 hover:bg-blue-700 text-white shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
              >
                <span>{isAdmitCard ? t.admitCard : isResult ? t.checkResult : t.applyNow}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Button>
            </a>
          ) : officialUrl ? (
            <a
              href={officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 bg-blue-600 hover:bg-blue-700 text-white shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{t.officialWebsite}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Button>
            </a>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className="flex-1 rounded-xl text-xs h-9 text-muted-foreground/60 border-dashed cursor-not-allowed opacity-70"
            >
              <span>{t.applyUnavailable}</span>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
