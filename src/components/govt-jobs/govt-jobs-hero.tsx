"use client";

import React, { useState, useEffect } from "react";
import {
  Search, Filter, ChevronDown, Briefcase, Landmark, Building2,
  Train, MapPin, Swords, BookOpen, GraduationCap, Bell, ShieldCheck, Globe, Star,
} from "lucide-react";

const SupremeCourtSVG = () => (
  <svg viewBox="0 0 800 600" xmlns="http://www.w3.org/2000/svg" className="w-full h-full" aria-hidden="true">
    {/* Steps */}
    <rect x="50" y="480" width="700" height="14" rx="2" fill="#3b82f6" opacity="0.5" />
    <rect x="80" y="468" width="640" height="14" rx="2" fill="#3b82f6" opacity="0.45" />
    <rect x="110" y="456" width="580" height="14" rx="2" fill="#3b82f6" opacity="0.4" />
    <rect x="140" y="444" width="520" height="14" rx="2" fill="#3b82f6" opacity="0.35" />
    {/* Main Body */}
    <rect x="130" y="260" width="540" height="190" fill="#2563eb" opacity="0.22" />
    {/* Left Wing */}
    <rect x="60" y="310" width="120" height="140" fill="#2563eb" opacity="0.18" />
    <rect x="60" y="300" width="120" height="14" rx="1" fill="#2563eb" opacity="0.28" />
    <polygon points="60,300 180,300 120,250" fill="#3b82f6" opacity="0.25" />
    {/* Right Wing */}
    <rect x="620" y="310" width="120" height="140" fill="#2563eb" opacity="0.18" />
    <rect x="620" y="300" width="120" height="14" rx="1" fill="#2563eb" opacity="0.28" />
    <polygon points="620,300 740,300 680,250" fill="#3b82f6" opacity="0.25" />
    {/* Left Wing Columns */}
    <rect x="75" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="95" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="115" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="135" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="155" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    {/* Right Wing Columns */}
    <rect x="630" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="648" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="666" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="684" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    <rect x="702" y="314" width="8" height="128" rx="3" fill="#1d4ed8" opacity="0.35" />
    {/* Main Portico Columns */}
    <rect x="160" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="192" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="224" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="256" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="288" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="320" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="352" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="384" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="416" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="448" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="480" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    <rect x="512" y="240" width="14" height="212" rx="4" fill="#1e40af" opacity="0.4" />
    {/* Frieze */}
    <rect x="140" y="228" width="520" height="20" rx="2" fill="#1d4ed8" opacity="0.38" />
    <rect x="140" y="218" width="520" height="12" rx="2" fill="#2563eb" opacity="0.28" />
    {/* Central Drum + Dome */}
    <rect x="330" y="170" width="140" height="56" rx="4" fill="#2563eb" opacity="0.38" />
    <path d="M310,170 Q310,80 400,72 Q490,80 490,170 Z" fill="#1e40af" opacity="0.32" />
    <ellipse cx="400" cy="170" rx="90" ry="30" fill="#1d4ed8" opacity="0.2" />
    {/* Dome Ribs */}
    <path d="M400,72 Q322,120 312,170" stroke="#3b82f6" strokeWidth="1.5" fill="none" opacity="0.3" />
    <path d="M400,72 Q348,122 338,170" stroke="#3b82f6" strokeWidth="1.5" fill="none" opacity="0.3" />
    <path d="M400,72 Q397,122 397,170" stroke="#3b82f6" strokeWidth="1.5" fill="none" opacity="0.3" />
    <path d="M400,72 Q450,122 462,170" stroke="#3b82f6" strokeWidth="1.5" fill="none" opacity="0.3" />
    <path d="M400,72 Q474,122 486,170" stroke="#3b82f6" strokeWidth="1.5" fill="none" opacity="0.3" />
    {/* Lantern atop dome */}
    <rect x="390" y="58" width="20" height="16" rx="3" fill="#2563eb" opacity="0.55" />
    <ellipse cx="400" cy="58" rx="12" ry="5" fill="#1d4ed8" opacity="0.55" />
    {/* Flagpole */}
    <line x1="400" y1="58" x2="400" y2="4" stroke="#1e40af" strokeWidth="2.5" opacity="0.75" />
    {/* Indian Flag - Saffron stripe */}
    <path d="M400,4 Q422,8 442,5 L442,15 Q422,18 400,14 Z" fill="#FF9933" opacity="0.95" />
    {/* Indian Flag - White stripe */}
    <path d="M400,14 Q422,18 442,15 L442,25 Q422,28 400,24 Z" fill="#FFFFFF" opacity="0.95" />
    {/* Ashoka Chakra */}
    <circle cx="421" cy="19.5" r="4" fill="none" stroke="#000080" strokeWidth="0.8" opacity="0.85" />
    <line x1="421" y1="15.5" x2="421" y2="23.5" stroke="#000080" strokeWidth="0.65" opacity="0.85" />
    <line x1="417" y1="19.5" x2="425" y2="19.5" stroke="#000080" strokeWidth="0.65" opacity="0.85" />
    <line x1="418.2" y1="16.7" x2="423.8" y2="22.3" stroke="#000080" strokeWidth="0.65" opacity="0.85" />
    <line x1="423.8" y1="16.7" x2="418.2" y2="22.3" stroke="#000080" strokeWidth="0.65" opacity="0.85" />
    <line x1="419" y1="15.7" x2="422.8" y2="23.3" stroke="#000080" strokeWidth="0.55" opacity="0.7" />
    <line x1="422.8" y1="15.7" x2="419" y2="23.3" stroke="#000080" strokeWidth="0.55" opacity="0.7" />
    <line x1="417.2" y1="18" x2="424.8" y2="21" stroke="#000080" strokeWidth="0.55" opacity="0.7" />
    <line x1="417.2" y1="21" x2="424.8" y2="18" stroke="#000080" strokeWidth="0.55" opacity="0.7" />
    {/* Indian Flag - Green stripe */}
    <path d="M400,24 Q422,28 442,25 L442,35 Q422,38 400,34 Z" fill="#138808" opacity="0.95" />
    {/* Windows */}
    <rect x="185" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="240" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="295" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="350" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="405" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="460" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="515" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    <rect x="570" y="310" width="24" height="36" rx="4" fill="#1e40af" opacity="0.18" />
    {/* Central Arch */}
    <path d="M362,452 Q362,392 400,390 Q438,392 438,452 Z" fill="#1d4ed8" opacity="0.2" />
    <rect x="372" y="418" width="56" height="34" fill="#1e40af" opacity="0.12" />
  </svg>
);

const QUICK_CATS = [
  { id: "all", label: "All Jobs", Icon: Briefcase },
  { id: "upsc", label: "UPSC", Icon: Landmark },
  { id: "ssc", label: "SSC", Icon: Building2 },
  { id: "rrb", label: "RRB", Icon: Train },
  { id: "bank", label: "Bank Jobs", Icon: Landmark },
  { id: "state", label: "State PSC", Icon: MapPin },
  { id: "defence", label: "Defence", Icon: Swords },
  { id: "teaching", label: "Teaching", Icon: BookOpen },
  { id: "admissions", label: "Admissions", Icon: GraduationCap },
];

const PILL_CATS = [
  { id: "all", label: "All Jobs" },
  { id: "upsc", label: "UPSC" },
  { id: "ssc", label: "SSC" },
  { id: "rrb", label: "RRB" },
];

const POPULAR_TAGS = ["SSC", "UPSC", "Railway", "Bank Jobs", "State PSC", "Admit Card"];

const FEATURES = [
  { Icon: Bell, label: "Real-time Updates" },
  { Icon: ShieldCheck, label: "Verified Notifications" },
  { Icon: Globe, label: "All Major Exams" },
  { Icon: Star, label: "Trusted by Job Seekers" },
];

export interface GovtJobsHeroProps {
  activeCategory?: string;
  onCategoryChange?: (id: string) => void;
  searchQuery?: string;
  onSearchChange?: (val: string) => void;
  onSearchSubmit?: (e: React.FormEvent) => void;
  lang?: "en" | "hi";
  onLanguageChange?: (lang: "en" | "hi") => void;
  onOpenFilters?: () => void;
  activeFilterCount?: number;
  categoryCounts?: Record<string, number>;
}

export function GovtJobsHero({
  activeCategory: propCategory,
  onCategoryChange,
  searchQuery: propSearch,
  onSearchChange,
  onSearchSubmit,
  lang: propLang,
  onLanguageChange,
  onOpenFilters,
  activeFilterCount = 0,
  categoryCounts: propCounts,
}: GovtJobsHeroProps = {}) {
  const [internalCategory, setInternalCategory] = useState("all");
  const [internalLang, setInternalLang] = useState<"en" | "hi">("en");
  const [internalSearch, setInternalSearch] = useState("");
  const [internalCounts, setInternalCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    // If no real counts were passed in props, check sessionStorage or fetch from cached API
    if (!propCounts || Object.keys(propCounts).length === 0) {
      try {
        const cached = typeof window !== 'undefined' ? sessionStorage.getItem('gj_category_counts') : null;
        if (cached) {
          const parsed = JSON.parse(cached);
          if (parsed && typeof parsed === 'object') {
            setInternalCounts(parsed);
            return;
          }
        }
      } catch {
        // ignore
      }

      fetch("/api/govt-jobs?limit=1")
        .then((r) => r.json())
        .then((d) => {
          if (d.data?.categoryCounts) {
            setInternalCounts(d.data.categoryCounts);
            try {
              sessionStorage.setItem('gj_category_counts', JSON.stringify(d.data.categoryCounts));
            } catch { }
          }
        })
        .catch(() => { });
    }
  }, [propCounts]);

  const activeCategory = propCategory !== undefined ? propCategory : internalCategory;
  const activeLang = propLang !== undefined ? propLang : internalLang;
  const searchVal = propSearch !== undefined ? propSearch : internalSearch;
  const counts = propCounts && Object.keys(propCounts).length > 0 ? propCounts : internalCounts;

  const handleCategorySelect = (id: string) => {
    setInternalCategory(id);
    onCategoryChange?.(id);
  };

  const handleLangSelect = (l: "en" | "hi") => {
    setInternalLang(l);
    onLanguageChange?.(l);
  };

  const handleSearchInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInternalSearch(val);
    onSearchChange?.(val);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearchSubmit?.(e);
  };

  const handleTagClick = (tag: string) => {
    setInternalSearch(tag);
    onSearchChange?.(tag);
  };

  return (
    <>
      {/* ===== HERO SECTION ===== */}
      <section className="relative overflow-hidden bg-gradient-to-br from-blue-50 via-slate-50 to-indigo-50 dark:from-slate-950 dark:via-slate-900 dark:to-slate-950 pt-10 pb-6 md:pt-16 md:pb-10">

        {/* BG illustration - desktop right */}
        <div className="pointer-events-none select-none absolute inset-y-0 right-0 w-[55%] md:w-[48%] lg:w-[44%] opacity-[0.13] dark:opacity-[0.06] hidden md:block" style={{ zIndex: 0 }}>
          <SupremeCourtSVG />
        </div>
        {/* BG illustration - mobile centered */}
        <div className="pointer-events-none select-none absolute inset-0 flex items-center justify-center md:hidden opacity-[0.06]" style={{ zIndex: 0 }}>
          <div className="w-72 h-72"><SupremeCourtSVG /></div>
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row gap-8 lg:gap-12 items-start lg:items-center">

            {/* Left: Hero Text */}
            <div className="w-full lg:w-[48%] space-y-5">
              <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold leading-tight tracking-tight text-gray-900 dark:text-white">
                Your Ultimate Portal for{" "}
                <span className="block text-transparent bg-clip-text bg-gradient-to-r from-blue-600 via-blue-500 to-indigo-500 dark:from-blue-400 dark:to-indigo-400">
                  Government Jobs &amp; Admissions
                </span>
              </h1>
              <p className="text-sm sm:text-base text-gray-500 dark:text-gray-400 leading-relaxed max-w-lg">
                Get the latest updates on Sarkari Jobs, Admissions, and Admit Cards across SSC, UPSC, IBPS, Railways, and State PSCs.
              </p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3 pt-1">
                {FEATURES.map(({ Icon, label }) => (
                  <div key={label} className="flex items-center gap-2 text-xs sm:text-sm text-gray-600 dark:text-gray-400 font-medium">
                    <Icon className="w-4 h-4 text-blue-500 flex-shrink-0" />
                    {label}
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Search Card */}
            <div className="w-full lg:w-[52%]">
              <div className="bg-white/50 dark:bg-slate-900/50 backdrop-blur-xl border border-white/60 dark:border-slate-800/60 rounded-2xl sm:rounded-3xl shadow-sm p-4 sm:p-6 space-y-4 font-sans mt-4 lg:mt-0">
                {/* Search input */}
                <form onSubmit={handleFormSubmit} className="relative flex items-center">
                  <Search className="absolute left-3.5 w-4 h-4 sm:w-4.5 sm:h-4.5 text-muted-foreground/70 flex-shrink-0" />
                  <input
                    type="text"
                    value={searchVal}
                    onChange={handleSearchInputChange}
                    placeholder="Search for Exams, Admissions, or Organizations..."
                    className="w-full pl-10 sm:pl-11 pr-24 sm:pr-26 py-2.5 sm:py-3 text-xs sm:text-[13.5px] bg-muted/40 dark:bg-muted/20 border border-border/80 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-foreground placeholder:text-muted-foreground transition-all font-normal"
                  />
                  <button
                    type="submit"
                    className="absolute right-1.5 px-4 sm:px-5 py-1.5 bg-primary hover:bg-primary/90 text-primary-foreground text-xs sm:text-sm font-medium rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    Search
                  </button>
                </form>

                {/* Language + Filters */}
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="inline-flex items-center rounded-xl bg-muted/60 p-1 border border-border/50">
                    {(["en", "hi"] as const).map((l) => (
                      <button
                        key={l}
                        type="button"
                        onClick={() => handleLangSelect(l)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs sm:text-[13px] font-medium transition-all cursor-pointer ${activeLang === l
                            ? "bg-primary text-primary-foreground shadow-2xs"
                            : "text-muted-foreground hover:text-foreground"
                          }`}
                      >
                        {l === "en" ? "English" : "हिन्दी"}
                      </button>
                    ))}
                  </div>
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={onOpenFilters}
                    className="inline-flex items-center gap-1.5 sm:gap-2 px-3.5 py-1.5 bg-card hover:bg-accent/80 border border-border/80 text-foreground text-xs sm:text-[13px] font-medium rounded-xl transition-all shadow-2xs cursor-pointer"
                  >
                    <Filter className="w-3.5 h-3.5 text-muted-foreground" />
                    <span>Filters</span>
                    {activeFilterCount > 0 && (
                      <span className="w-4 h-4 rounded-full bg-primary text-primary-foreground text-[10px] flex items-center justify-center font-bold">
                        {activeFilterCount}
                      </span>
                    )}
                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground/80 ml-0.5" />
                  </button>
                </div>

                {/* Category pills */}
                <div className="flex flex-wrap items-center gap-2">
                  {PILL_CATS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleCategorySelect(cat.id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-[13px] font-medium transition-all border cursor-pointer ${activeCategory === cat.id
                          ? "bg-primary text-primary-foreground border-primary shadow-2xs"
                          : "bg-card hover:bg-accent/80 text-foreground/85 border-border/80 shadow-2xs"
                        }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Popular searches */}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-border/40">
                  <span className="text-[11px] font-bold text-muted-foreground/70 uppercase tracking-wider flex-shrink-0">
                    Popular Searches:
                  </span>
                  {POPULAR_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleTagClick(tag)}
                      className="px-3 py-1 bg-primary/10 hover:bg-primary/15 text-primary text-xs font-medium rounded-full cursor-pointer transition-colors border border-primary/15"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== CATEGORY ROW (REAL-TIME DATA) ===== */}
      <section className="hidden md:block bg-white dark:bg-slate-900 border-b border-gray-100 dark:border-slate-800 py-3 mb-6 sm:mb-8 shadow-xs">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6">
          <div className="flex overflow-x-auto lg:overflow-visible pb-1 lg:pb-0 gap-2.5 lg:grid lg:grid-cols-9 ghero-scroll">
            {QUICK_CATS.map(({ id, label, Icon }) => {
              const isActive = activeCategory === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleCategorySelect(id)}
                  className={`flex-shrink-0 flex flex-col items-center gap-1 px-2.5 py-2 rounded-xl border transition-all min-w-[76px] lg:min-w-0 group cursor-pointer ${isActive
                      ? "bg-blue-50 dark:bg-blue-900/20 border-blue-400 dark:border-blue-600 ring-1 ring-blue-400/30 shadow-xs"
                      : "bg-white dark:bg-slate-800 border-gray-200 dark:border-slate-700 hover:border-gray-300 hover:shadow-xs"
                    }`}
                >
                  <div className={`p-1.5 rounded-lg ${isActive ? "bg-blue-100 dark:bg-blue-800/50 text-blue-600 dark:text-blue-400" : "bg-gray-100 dark:bg-slate-700 text-gray-500 dark:text-gray-400 group-hover:bg-gray-200"}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </div>
                  <span className={`text-[11px] font-bold leading-tight text-center ${isActive ? "text-blue-700 dark:text-blue-300" : "text-gray-800 dark:text-gray-200"}`}>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <style>{`.ghero-scroll::-webkit-scrollbar{display:none}.ghero-scroll{-ms-overflow-style:none;scrollbar-width:none}`}</style>
    </>
  );
}
