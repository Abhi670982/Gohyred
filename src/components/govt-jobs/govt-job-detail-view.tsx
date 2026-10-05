"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { 
  Building2, 
  Calendar, 
  Users, 
  ExternalLink, 
  ArrowLeft, 
  ShieldCheck, 
  Globe,
  FileText
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { 
  GovtJobsLang, 
  GOVT_I18N, 
  fastTranslateTitle, 
  getCachedTitleTranslations, 
  saveTitleTranslations,
  translateSarkariDetailText
} from "@/lib/govt-jobs-i18n";
import { GovtJobLanguageToggle } from "./govt-job-language-toggle";

export interface CleanTable {
  title?: string;
  headers: string[];
  rows: string[][];
  isWide: boolean;
}

interface GovtJobDetailViewProps {
  job: any;
  cleanTitle: string;
  orgName?: string | null;
  applyUrl?: string | null;
  notificationUrl?: string | null;
  officialUrl?: string | null;
  cleanTables: CleanTable[];
  displayStart?: string | null;
  displayEnd?: string | null;
  isExtended?: boolean;
  verifiedLinks?: Array<{ label: string; url: string }>;
  initialLang?: GovtJobsLang;
  isExpired?: boolean;
}

export function GovtJobDetailView({
  job,
  cleanTitle,
  orgName,
  applyUrl,
  notificationUrl,
  officialUrl,
  cleanTables,
  displayStart,
  displayEnd,
  isExtended,
  verifiedLinks = [],
  initialLang = "en",
  isExpired = false,
}: GovtJobDetailViewProps) {
  const searchParams = useSearchParams();
  const urlLang = searchParams?.get("lang") as GovtJobsLang;

  // 1. Synchronously resolve language: URL -> initialLang -> cookie -> localStorage -> 'en'
  const [lang, setLang] = useState<GovtJobsLang>(() => {
    if (urlLang === "hi" || urlLang === "en") return urlLang;
    if (initialLang === "hi" || initialLang === "en") return initialLang;
    if (typeof document !== "undefined") {
      const match = document.cookie.match(/govt_jobs_lang=(hi|en)/);
      if (match) return match[1] as GovtJobsLang;
      try {
        const local = localStorage.getItem("govt_jobs_lang") as GovtJobsLang;
        if (local === "hi" || local === "en") return local;
      } catch {}
    }
    return "en";
  });

  const [translatedTitle, setTranslatedTitle] = useState<string>(() => {
    if (lang === "hi") {
      const cached = getCachedTitleTranslations();
      return cached[cleanTitle] || fastTranslateTitle(cleanTitle);
    }
    return cleanTitle;
  });

  // Handle language switch and keep cookie & localStorage in sync
  const handleLanguageChange = (newLang: GovtJobsLang) => {
    setLang(newLang);
    try {
      localStorage.setItem("govt_jobs_lang", newLang);
      document.cookie = `govt_jobs_lang=${newLang}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {}

    // Update URL query string smoothly
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (newLang === "hi") {
        params.set("lang", "hi");
      } else {
        params.delete("lang");
      }
      const newUrl = params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname;
      window.history.replaceState(null, "", newUrl);
    }
  };

  // Translate title when in Hindi
  useEffect(() => {
    if (lang !== "hi") {
      setTranslatedTitle(cleanTitle);
      return;
    }

    const cached = getCachedTitleTranslations();
    if (cached[cleanTitle]) {
      setTranslatedTitle(cached[cleanTitle]);
      return;
    }

    // Instant local fallback
    const fallback = fastTranslateTitle(cleanTitle);
    setTranslatedTitle(fallback);

    // Background fetch for high-fidelity translation
    let isCancelled = false;
    fetch("/api/govt-jobs/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titles: [cleanTitle] }),
    })
      .then((res) => res.json())
      .then((data) => {
        if (!isCancelled && data?.translations && data.translations[cleanTitle]) {
          const trans = data.translations[cleanTitle];
          setTranslatedTitle(trans);
          saveTitleTranslations({ [cleanTitle]: trans });
        }
      })
      .catch((err) => {
        console.warn("Detail title translation error:", err);
      });

    return () => {
      isCancelled = true;
    };
  }, [lang, cleanTitle]);

  const t = GOVT_I18N[lang].detail;
  // User preference: Job titles stay in standard English for clarity & brand recognition
  const displayTitle = cleanTitle;

  return (
    <div className="min-h-screen bg-background">
      <main className="w-full max-w-[96%] 2xl:max-w-[1600px] mx-auto px-2 sm:px-6 lg:px-8 py-8">
        
        {/* Top Action Bar: Back Navigation + Language Switcher */}
        <div className="flex items-center justify-between gap-4 mb-6 flex-wrap">
          <Link 
            href={`/govt-jobs${lang === "hi" ? "?lang=hi" : ""}`}
            className="inline-flex items-center text-sm font-semibold text-muted-foreground hover:text-primary transition-colors cursor-pointer group"
          >
            <ArrowLeft className="w-4 h-4 mr-2 transition-transform group-hover:-translate-x-1" />
            <span>{t.backToJobs}</span>
          </Link>

          {/* Language Toggle on the Detail Page */}
          <div className="flex items-center gap-2">
            <GovtJobLanguageToggle
              lang={lang}
              onLanguageChange={handleLanguageChange}
            />
          </div>
        </div>

        <div className="bg-card rounded-3xl border border-border shadow-sm overflow-hidden">
          {/* Header Banner */}
          <div className="bg-primary/5 border-b border-border/40 p-6 sm:p-10 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-10 pointer-events-none">
              <Building2 className="w-48 h-48" />
            </div>
            
            <div className="relative z-10">
              {isExpired && (
                <div className="flex items-center gap-2 p-3 mb-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400">
                  <ShieldCheck className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-semibold m-0">
                    Application Closed: The last date to apply for this position has passed.
                  </p>
                </div>
              )}
              {orgName && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-primary/10 text-primary border border-primary/20 mb-3">
                  <Building2 className="w-3.5 h-3.5" />
                  <span>{orgName}</span>
                </div>
              )}
              
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-foreground leading-tight mb-6">
                {displayTitle}
              </h1>

              <div className="flex flex-wrap gap-3 sm:gap-4 text-xs sm:text-sm font-medium text-muted-foreground">
                {job.vacancies && (
                  <div className="flex items-center bg-background/80 backdrop-blur-sm px-3.5 py-1.5 rounded-full ring-1 ring-border shadow-xs">
                    <Users className="w-4 h-4 mr-2 text-emerald-500" />
                    <span className="text-foreground font-bold mr-1">{job.vacancies}</span> {t.vacancies}
                  </div>
                )}
                {displayStart && (
                  <div className="flex items-center bg-background/80 backdrop-blur-sm px-3.5 py-1.5 rounded-full ring-1 ring-border shadow-xs">
                    <Calendar className="w-4 h-4 mr-2 text-primary" />
                    <span>{t.starts} <strong className="text-foreground ml-1">{displayStart}</strong></span>
                  </div>
                )}
                {displayEnd && (
                  <div className="flex items-center bg-background/80 backdrop-blur-sm px-3.5 py-1.5 rounded-full ring-1 ring-border shadow-xs">
                    <Calendar className="w-4 h-4 mr-2 text-rose-500" />
                    <span>{t.ends} <strong className="text-foreground ml-1">{displayEnd}</strong></span>
                    {isExtended && (
                      <span className="text-xs text-amber-600 dark:text-amber-400 font-bold ml-1.5">
                        {t.extended}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Content Body */}
          <div className="p-6 sm:p-10">
            <div className="prose dark:prose-invert max-w-none">
              
              {/* Official Source Verification Box */}
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-5 sm:p-6 mb-8 flex gap-4">
                <ShieldCheck className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-amber-900 dark:text-amber-300 font-bold m-0 mb-1 text-sm sm:text-base">
                    {t.officialVerification}
                  </h3>
                  <p className="text-amber-800 dark:text-amber-300/80 m-0 text-xs sm:text-sm leading-relaxed">
                    {t.verificationNote}
                  </p>
                </div>
              </div>

              {/* Short Information */}
              {job.extracted_json && (job.extracted_json as any).short_info && (
                <div className="mb-8">
                  <h3 className="text-lg font-bold mb-2 text-foreground">{t.shortInfo}</h3>
                  <p className="text-muted-foreground leading-relaxed text-sm sm:text-base">
                    {lang === "hi" 
                      ? translateSarkariDetailText((job.extracted_json as any).short_info, "hi") 
                      : (job.extracted_json as any).short_info}
                  </p>
                </div>
              )}
              
              {/* Application Fee & Important Dates Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8 mb-8">
                {/* Application Fee Box */}
                {((job.fee as any)?.items?.length > 0 || (job.fee as any)?.details) && (
                  <div className="bg-card border border-border/80 rounded-2xl p-5 sm:p-6 shadow-xs">
                    <h3 className="m-0 mb-4 text-base sm:text-lg font-bold flex items-center text-foreground">
                      <span className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center mr-3 font-semibold">₹</span>
                      {t.applicationFee}
                    </h3>
                    <ul className="space-y-2.5 m-0 list-none p-0">
                      {Array.isArray((job.fee as any)?.items) 
                        ? (job.fee as any).items.map((item: string, i: number) => (
                            <li key={i} className="flex text-xs sm:text-sm text-muted-foreground items-start">
                              <span className="mr-2 text-primary font-bold mt-0.5">•</span>
                              <span>{translateSarkariDetailText(item, lang)}</span>
                            </li>
                          ))
                        : (job.fee as any)?.details && (
                            <li className="flex text-xs sm:text-sm text-muted-foreground items-start">
                              <span className="mr-2 text-primary font-bold mt-0.5">•</span>
                              <span>{translateSarkariDetailText((job.fee as any).details, lang)}</span>
                            </li>
                          )}
                    </ul>
                  </div>
                )}
                
                {/* Important Dates Box */}
                {job.extracted_json && Array.isArray((job.extracted_json as any).dates) && ((job.extracted_json as any).dates.length > 0) && (
                  <div className="bg-card border border-border/80 rounded-2xl p-5 sm:p-6 shadow-xs">
                    <h3 className="m-0 mb-4 text-base sm:text-lg font-bold flex items-center text-foreground">
                      <Calendar className="w-5 h-5 text-primary mr-3" />
                      {t.importantDates}
                    </h3>
                    <ul className="space-y-2.5 m-0 list-none p-0">
                      {((job.extracted_json as any).dates).map((item: string, i: number) => {
                        const parts = item.split(":");
                        const label = translateSarkariDetailText(parts[0], lang);
                        const value = parts.slice(1).join(":");
                        return (
                          <li key={i} className="flex flex-col text-xs sm:text-sm text-muted-foreground border-b border-border/40 pb-2 last:border-0 last:pb-0">
                            <span className="font-semibold text-foreground">{label}</span>
                            {value && <span className="text-muted-foreground mt-0.5">{value}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
              
              {/* Age Limit Box */}
              {((job.eligibility as any)?.items?.length > 0 || (job.eligibility as any)?.details) && (
                <div className="mb-8 bg-card border border-border/80 rounded-2xl p-5 sm:p-6 shadow-xs">
                  <h3 className="m-0 mb-4 text-base sm:text-lg font-bold text-foreground">{t.ageLimit}</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {Array.isArray((job.eligibility as any)?.items)
                      ? (job.eligibility as any).items.map((item: string, i: number) => (
                          <div key={i} className="bg-muted/30 p-3.5 rounded-xl border border-border/50">
                            <p className="text-xs sm:text-sm m-0 font-medium text-foreground">
                              {translateSarkariDetailText(item, lang)}
                            </p>
                          </div>
                        ))
                      : (job.eligibility as any)?.details && (
                          <div className="bg-muted/30 p-3.5 rounded-xl border border-border/50">
                            <p className="text-xs sm:text-sm m-0 font-medium text-foreground">
                              {translateSarkariDetailText((job.eligibility as any).details, lang)}
                            </p>
                          </div>
                        )}
                  </div>
                </div>
              )}

              {/* Clean Tables (Vacancy Details / Post Wise Breakdown) */}
              {cleanTables.map((tbl, tblIdx) => {
                const isCompact = tbl.headers.length <= 4;
                const tblTitle = tbl.title 
                  ? (tbl.title.toLowerCase().includes("category") 
                      ? t.categoryWiseVacancy 
                      : tbl.title.toLowerCase().includes("vacancy") 
                        ? t.vacancyDetails 
                        : tbl.title)
                  : t.vacancyDetails;

                return (
                  <div key={tblIdx} className="mb-8 bg-card border border-border/80 rounded-2xl p-4 sm:p-6 shadow-xs overflow-hidden">
                    <h3 className="m-0 mb-4 text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-primary inline-block"></span>
                      {tblTitle}
                    </h3>
                    <div className="w-full overflow-x-auto pb-2">
                      <table className="w-full text-xs sm:text-sm border-collapse border border-border/60 table-auto">
                        <thead className="bg-primary/10 text-primary font-bold">
                          <tr>
                            {tbl.headers.map((col, cIdx) => {
                              const headerLower = col.toLowerCase().trim();
                              const isEligibility = headerLower.includes("eligibility") || headerLower.includes("qualification") || headerLower.includes("criteria");
                              const isPost = cIdx === 0 || headerLower.includes("post") || headerLower.includes("subject");

                              let headerAlign = "text-center";
                              let headerWidth = "";
                              let headerWrap = "whitespace-nowrap";

                              if (isEligibility) {
                                headerAlign = "text-left";
                                headerWrap = "whitespace-normal";
                                headerWidth = isCompact ? "w-auto sm:w-[55%]" : "min-w-[240px]";
                              } else if (isPost) {
                                headerAlign = "text-left";
                                headerWrap = "whitespace-normal";
                                headerWidth = isCompact ? "w-auto sm:w-[30%]" : "min-w-[160px]";
                              } else if (cIdx === 1 && tbl.headers.length === 3) {
                                headerWidth = "w-auto sm:w-[15%]";
                              }

                              const localizedHeader = lang === "hi"
                                ? (isEligibility 
                                    ? "शैक्षणिक योग्यता एवं पात्रता" 
                                    : isPost 
                                      ? "पद का नाम (Post Name)" 
                                      : headerLower.includes("total") 
                                        ? "कुल पद" 
                                        : headerLower.includes("category") 
                                          ? "श्रेणी" 
                                          : col)
                                : col;

                              return (
                                <th
                                  key={cIdx}
                                  className={`px-3 py-2.5 sm:px-4 sm:py-3 font-bold border border-border/60 align-middle text-xs sm:text-[13px] tracking-wide ${headerAlign} ${headerWidth} ${headerWrap}`}
                                >
                                  {localizedHeader}
                                </th>
                              );
                            })}
                          </tr>
                        </thead>
                        <tbody>
                          {tbl.rows.map((rawRow, rIdx) => {
                            const row = tbl.headers.map((_, cIdx) => rawRow[cIdx] || "");
                            return (
                              <tr key={rIdx} className="even:bg-muted/15 hover:bg-muted/30 transition-colors">
                              {row.map((cell, cIdx) => {
                                const headerName = tbl.headers[cIdx]?.toLowerCase().trim() || "";
                                const isEligibilityCol = headerName.includes("eligibility") || headerName.includes("qualification") || headerName.includes("criteria") || headerName.includes("requirement");
                                const isTotalCol = !isEligibilityCol && (headerName === "total" || headerName === "total post" || (headerName.includes("total") && !headerName.includes("detail")));
                                const isPostCol = cIdx === 0 || headerName.includes("post") || headerName.includes("subject") || headerName.includes("district");

                                let cellAlign = "text-center";
                                let cellClass = "text-muted-foreground";

                                if (isEligibilityCol) {
                                  cellAlign = "text-left";
                                  cellClass = "whitespace-pre-line leading-relaxed text-muted-foreground break-words";
                                } else if (isTotalCol) {
                                  cellAlign = "text-center";
                                  cellClass = "font-bold text-primary bg-primary/5 whitespace-nowrap";
                                } else if (isPostCol) {
                                  cellAlign = "text-left";
                                  cellClass = "font-semibold text-foreground leading-snug";
                                } else {
                                  cellAlign = "text-center";
                                  cellClass = "whitespace-nowrap font-mono text-xs sm:text-sm text-foreground";
                                }

                                const cellContent = (lang === "hi" && isEligibilityCol) 
                                  ? translateSarkariDetailText(cell, "hi") 
                                  : cell;

                                return (
                                  <td
                                    key={cIdx}
                                    className={`px-3 py-2.5 sm:px-4 sm:py-3 border border-border/60 align-middle ${cellAlign} ${cellClass}`}
                                  >
                                    {cellContent}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}

              <h3 className="mb-2 text-foreground text-base sm:text-lg font-bold">{t.importantLinks}</h3>
              <p className="text-muted-foreground text-xs sm:text-sm mb-6">{t.importantLinksSub}</p>
            </div>

            {/* Action Buttons: Apply Online, Official Website, Notification */}
            <div className="mt-6 flex flex-col sm:flex-row flex-wrap gap-3.5 items-center">
              {/* Primary Apply Online Button */}
              {applyUrl && (
                <a href={applyUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                  <Button size="lg" className="w-full rounded-xl font-semibold shadow-xs bg-primary hover:bg-primary/90 text-primary-foreground flex items-center justify-center gap-2 cursor-pointer active:scale-98">
                    <span>{t.applyOnline}</span>
                    <ExternalLink className="w-4 h-4" />
                  </Button>
                </a>
              )}

              {/* Official Website Button */}
              {officialUrl && officialUrl !== applyUrl && (
                <a href={officialUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                  <Button
                    size="lg"
                    variant={applyUrl ? "outline" : "default"}
                    className={`w-full rounded-xl font-semibold shadow-xs flex items-center justify-center gap-2 cursor-pointer active:scale-98 ${
                      !applyUrl
                        ? "bg-blue-600 hover:bg-blue-700 text-white"
                        : "border-blue-300 dark:border-blue-800 bg-blue-50/80 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-300"
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                    <span>{t.officialWebsite}</span>
                    <ExternalLink className="w-4 h-4" />
                  </Button>
                </a>
              )}

              {/* Download Notification Button */}
              {notificationUrl && (
                <a href={notificationUrl} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                  <Button size="lg" variant="secondary" className="w-full rounded-xl font-semibold shadow-xs flex items-center justify-center gap-2 cursor-pointer active:scale-98">
                    <FileText className="w-4 h-4 text-muted-foreground" />
                    <span>{t.downloadNotification}</span>
                    <ExternalLink className="w-4 h-4" />
                  </Button>
                </a>
              )}

              {/* Extra Genuine Verified Links (Admit Card, Result, etc.) */}
              {verifiedLinks.map((link, i) => {
                const labelLow = link.label.toLowerCase();
                const isAdmit = labelLow.includes("admit");
                const isResult = labelLow.includes("result");

                let btnClass = "w-full rounded-xl font-semibold shadow-xs cursor-pointer";
                let btnVariant: any = "outline";

                if (isAdmit) {
                  btnVariant = "default";
                  btnClass += " bg-blue-600 hover:bg-blue-700 text-white border-0";
                } else if (isResult) {
                  btnVariant = "default";
                  btnClass += " bg-emerald-600 hover:bg-emerald-700 text-white border-0";
                }

                const localizedLabel = lang === "hi"
                  ? (isAdmit ? "प्रवेश पत्र (Admit Card) डाउनलोड करें" : isResult ? "परीक्षा परिणाम (Result) देखें" : link.label)
                  : link.label;

                return (
                  <a key={i} href={link.url} target="_blank" rel="noopener noreferrer" className="w-full sm:w-auto">
                    <Button size="lg" variant={btnVariant} className={btnClass}>
                      <span>{localizedLabel}</span>
                      <ExternalLink className="w-4 h-4 ml-2" />
                    </Button>
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
