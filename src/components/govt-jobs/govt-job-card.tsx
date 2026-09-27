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

interface GovtJobCardProps {
  job: GovtJobItem;
  jobType?: 'job' | 'admission';
  onOpenDescription?: (job: GovtJobItem) => void;
  lang?: GovtJobsLang;
}

export function GovtJobCard({ 
  job, 
  jobType = 'job', 
  onOpenDescription,
  lang = 'en',
}: GovtJobCardProps) {
  const t = GOVT_I18N[lang || 'en'].card;
  const isAdmission = jobType === 'admission' || job.sources?.name?.toLowerCase().includes('admission');
  const lowerTitle = (job.title || '').toLowerCase();
  const isAdmitCard = lowerTitle.includes('admit card') || lowerTitle.includes('hall ticket');
  const isResult = lowerTitle.includes('result') || lowerTitle.includes('score card');

  const cleanTitle = cleanJobTitle(job.title) || job.title;
  // User preference: Job titles stay in standard English for clarity & brand recognition
  const displayTitle = cleanTitle;
  const organization = job.organizationName || (job.organizations?.name?.toLowerCase() !== 'gohyred' ? job.organizations?.short_name || job.organizations?.name : null) || getGovtJobOrganization(job);
  const applyUrl = job.applyUrl !== undefined ? job.applyUrl : getGovtJobApplyUrl(job);
  const officialUrl = job.officialUrl !== undefined ? job.officialUrl : getGovtJobOfficialUrl(job);
  const notificationUrl = getGovtJobNotificationUrl(job);
  const detailPageUrl = `/govt-jobs/${job.slug || job.id}${lang === 'hi' ? '?lang=hi' : ''}`;

  // Determine category icon
  const lowerOrg = (job.title + ' ' + (organization || '')).toLowerCase();
  const isRailway = lowerOrg.includes('railway') || lowerOrg.includes('rrb') || lowerOrg.includes('rrc');
  const isUpsc = lowerOrg.includes('upsc') || lowerOrg.includes('high court') || lowerOrg.includes('supreme court');
  const isSsc = lowerOrg.includes('ssc') || lowerOrg.includes('commission');
  
  const OrgIcon = isAdmission ? GraduationCap : isRailway ? Train : isUpsc ? Landmark : isSsc ? Briefcase : Building2;

  return (
    <article
      className="group relative bg-card hover:bg-card/95 border border-border/70 hover:border-primary/40 rounded-2xl p-5 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col h-full overflow-hidden"
    >
      {/* Top Meta Header: Icon + Org Badge */}
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0 border border-primary/20 transition-transform group-hover:scale-105">
          <OrgIcon className="w-4 h-4 text-primary" />
        </div>

        {organization && (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold bg-muted/80 text-foreground border border-border/60 truncate max-w-[220px]">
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
        {isAdmitCard ? (
          <>
            {/* Box 1: Admit Card Status */}
            <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 dark:bg-blue-500/10 px-3 py-2 flex flex-col justify-center transition-colors">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                <span className="truncate">{t.admitCard}</span>
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight">
                {t.availableNow}
              </div>
            </div>

            {/* Box 2: Exam Date / Release */}
            <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 dark:bg-indigo-500/10 px-3 py-2 flex flex-col justify-center transition-colors">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-400 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                <span className="truncate">{t.examDate}</span>
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight truncate">
                {job.lastDate || job.startDate || t.checkNotice}
              </div>
            </div>
          </>
        ) : isResult ? (
          <>
            {/* Box 1: Result Status */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 dark:bg-emerald-500/10 px-3 py-2 flex flex-col justify-center transition-colors">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="truncate">{t.resultStatus}</span>
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight">
                {t.declared}
              </div>
            </div>

            {/* Box 2: Score Card */}
            <div className="rounded-xl border border-muted bg-muted/30 px-3 py-2 flex flex-col justify-center transition-colors">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground shrink-0" />
                <span className="truncate">{t.scoreCard}</span>
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight">
                {t.available}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Application Start Box */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 dark:bg-emerald-500/10 px-3 py-2 flex flex-col justify-center transition-colors">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="truncate">{t.applicationStart}</span>
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight truncate">
                {job.startDate || t.notSpecified}
              </div>
            </div>

            {/* Last Date Box */}
            <div
              className={`rounded-xl border px-3 py-2 flex flex-col justify-center transition-colors ${
                job.isExtended
                  ? 'border-amber-500/35 bg-amber-500/10 dark:bg-amber-500/15'
                  : 'border-rose-500/25 bg-rose-500/5 dark:bg-rose-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-xs font-semibold mb-0.5">
                <div className={`flex items-center gap-1.5 truncate ${
                  job.isExtended ? 'text-amber-700 dark:text-amber-400' : 'text-rose-700 dark:text-rose-400'
                }`}>
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${job.isExtended ? 'bg-amber-500' : 'bg-rose-500'}`} />
                  <span className="truncate">{t.lastDate}</span>
                </div>
                {job.isExtended && (
                  <span className="text-[10px] font-extrabold text-amber-700 dark:text-amber-300 bg-amber-500/20 px-1.5 py-0.5 rounded shrink-0 leading-none">
                    {t.extendedBadge}
                  </span>
                )}
              </div>
              <div className="text-sm sm:text-[15px] font-bold text-foreground tracking-tight truncate">
                {job.lastDate || t.notSpecified}
              </div>
            </div>
          </>
        )}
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
              aria-label={`View description for ${displayTitle}`}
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
              className="flex-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                variant="default"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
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
              className="flex-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 bg-blue-500/10 hover:bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/30 hover:border-blue-500/50 shadow-2xs hover:shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                aria-label={`Official website for ${displayTitle}`}
              >
                <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span>{t.officialWebsite}</span>
                <ExternalLink className="w-3.5 h-3.5 text-blue-500 dark:text-blue-400" />
              </Button>
            </a>
          ) : notificationUrl ? (
            <a
              href={notificationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full rounded-xl font-semibold text-xs sm:text-sm h-9 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/30 hover:border-rose-500/50 shadow-2xs hover:shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98"
                aria-label={`Official Notification for ${displayTitle}`}
              >
                <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>{t.noticeOnly || "Notification"}</span>
                <ExternalLink className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400" />
              </Button>
            </a>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled
              className="flex-1 rounded-xl text-xs h-9 text-muted-foreground/60 border-dashed cursor-not-allowed opacity-70"
              title="Link not available in official notification"
            >
              <span>{isAdmitCard ? t.noticeOnly : t.applyUnavailable}</span>
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
