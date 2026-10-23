"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { 
  SlidersHorizontal, 
  X, 
  RotateCcw, 
  Search, 
  Check, 
  MapPin, 
  Calendar, 
  Building2, 
  Briefcase, 
  ChevronDown, 
  ChevronUp
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { 
  GOVT_STATES, 
  GOVT_ORGANIZATIONS, 
  GOVT_JOB_TYPES, 
  QUICK_AGE_OPTIONS 
} from "@/lib/govt-jobs-utils";
import { GovtJobsLang, GOVT_I18N } from "@/lib/govt-jobs-i18n";

export interface GovtJobFilterState {
  state?: string;
  minAge?: number | null;
  maxAge?: number | null;
  organization?: string;
  jobType?: string;
  status?: string;
}

export const EMPTY_GOVT_JOB_FILTERS: GovtJobFilterState = {
  state: "",
  minAge: null,
  maxAge: null,
  organization: "",
  jobType: "",
  status: "Applications Open",
};

export function getActiveFilterCount(filters: GovtJobFilterState): number {
  let count = 0;
  if (filters.state && filters.state.trim()) {
    count += filters.state.split(",").filter(Boolean).length;
  }
  if (typeof filters.minAge === "number" || typeof filters.maxAge === "number") {
    count += 1;
  }
  if (filters.organization && filters.organization.trim()) {
    count += filters.organization.split(",").filter(Boolean).length;
  }
  if (filters.jobType && filters.jobType.trim()) {
    count += filters.jobType.split(",").filter(Boolean).length;
  }
  return count;
}

type AccordionSection = "state" | "age" | "org" | "jobType" | null;

interface GovtJobsFilterPanelProps {
  isOpen: boolean;
  onClose: () => void;
  appliedFilters: GovtJobFilterState;
  onApplyFilters: (newFilters: GovtJobFilterState) => void;
  onResetFilters: () => void;
  lang?: GovtJobsLang;
}

/**
 * Compact, high-performance Filter Popover.
 * - Local draft state only: NO API calls while selecting/typing.
 * - Accordion layout: ONLY ONE section expands at a time.
 * - Exactly ONE API call emitted when clicking "Apply Filters".
 */
export function GovtJobsFilterPanel({
  isOpen,
  onClose,
  appliedFilters,
  onApplyFilters,
  onResetFilters,
  lang = 'en',
}: GovtJobsFilterPanelProps) {
  const t = GOVT_I18N[lang || 'en'].filterPanel;
  const tCommon = GOVT_I18N[lang || 'en'];

  // Local Draft State (zero API calls while modifying)
  const [draft, setDraft] = useState<GovtJobFilterState>(appliedFilters);
  
  // Accordion state: only one section expands at a time
  const [expandedSection, setExpandedSection] = useState<AccordionSection>("state");

  // Client-side local search inputs (zero API calls)
  const [stateSearch, setStateSearch] = useState("");
  const [orgSearch, setOrgSearch] = useState("");
  const [jobTypeSearch, setJobTypeSearch] = useState("");

  const popoverRef = useRef<HTMLDivElement>(null);

  // Sync draft with appliedFilters whenever popover opens
  useEffect(() => {
    if (isOpen) {
      setDraft(appliedFilters);
    }
  }, [isOpen, appliedFilters]);

  // Prevent background scrolling when filter modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalBodyOverflow = document.body.style.overflow;
    const originalTouchAction = document.body.style.touchAction;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";

    const handleWheel = (e: WheelEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        e.preventDefault();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        e.preventDefault();
      }
    };

    window.addEventListener("wheel", handleWheel, { passive: false });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });

    return () => {
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overflow = originalBodyOverflow;
      document.body.style.touchAction = originalTouchAction;
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("touchmove", handleTouchMove);
    };
  }, [isOpen]);

  // Click outside to close without applying
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, onClose]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Accordion toggle: opening one closes all others
  const toggleSection = (section: AccordionSection) => {
    setExpandedSection((prev) => (prev === section ? null : section));
  };

  // Helper arrays for multi-value draft strings
  const draftStates = useMemo(() => {
    return draft.state ? draft.state.split(",").filter(Boolean) : [];
  }, [draft.state]);

  const draftOrgs = useMemo(() => {
    return draft.organization ? draft.organization.split(",").filter(Boolean) : [];
  }, [draft.organization]);

  const draftJobTypes = useMemo(() => {
    return draft.jobType ? draft.jobType.split(",").filter(Boolean) : [];
  }, [draft.jobType]);

  // Filtered lists for client-side search (0 API calls)
  const filteredStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    if (!q) return GOVT_STATES;
    return GOVT_STATES.filter((s) => s.toLowerCase().includes(q));
  }, [stateSearch]);

  const filteredOrgs = useMemo(() => {
    const q = orgSearch.trim().toLowerCase();
    if (!q) return GOVT_ORGANIZATIONS;
    return GOVT_ORGANIZATIONS.filter((o) => o.toLowerCase().includes(q));
  }, [orgSearch]);

  const filteredJobTypes = useMemo(() => {
    const q = jobTypeSearch.trim().toLowerCase();
    if (!q) return GOVT_JOB_TYPES;
    return GOVT_JOB_TYPES.filter((t) => t.toLowerCase().includes(q));
  }, [jobTypeSearch]);

  // State selection toggle
  const toggleState = (st: string) => {
    const next = draftStates.includes(st)
      ? draftStates.filter((s) => s !== st)
      : [...draftStates, st];
    setDraft({ ...draft, state: next.join(",") });
  };

  // Organization selection toggle
  const toggleOrg = (org: string) => {
    const next = draftOrgs.includes(org)
      ? draftOrgs.filter((o) => o !== org)
      : [...draftOrgs, org];
    setDraft({ ...draft, organization: next.join(",") });
  };

  // Job Type selection toggle
  const toggleJobType = (jt: string) => {
    const next = draftJobTypes.includes(jt)
      ? draftJobTypes.filter((t) => t !== jt)
      : [...draftJobTypes, jt];
    setDraft({ ...draft, jobType: next.join(",") });
  };

  // Quick Age select
  const selectQuickAge = (opt: { minAge: number; maxAge: number }) => {
    if (draft.minAge === opt.minAge && draft.maxAge === opt.maxAge) {
      setDraft({ ...draft, minAge: null, maxAge: null });
    } else {
      setDraft({ ...draft, minAge: opt.minAge, maxAge: opt.maxAge });
    }
  };

  // Apply Handler: ONLY point where appliedFilters is updated and API is called
  const handleApply = () => {
    onApplyFilters(draft);
    onClose();
  };

  // Reset Handler
  const handleReset = () => {
    setDraft(EMPTY_GOVT_JOB_FILTERS);
    onResetFilters();
    onClose();
  };

  const draftActiveCount = getActiveFilterCount(draft);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3.5 sm:p-4">
      {/* Fullscreen Backdrop covering everything including navbar */}
      <div 
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-150"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Filter Modal: Perfectly Centered on Screen */}
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-label="Filter Options"
        className="relative z-10 w-full max-w-[430px] sm:max-w-[460px] bg-card border border-border/80 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[580px] animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4.5 py-3.5 border-b border-border/60 bg-muted/20 shrink-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4.5 h-4.5 text-primary" />
            <span className="text-base font-bold text-foreground">{t.title}</span>
            {draftActiveCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                {draftActiveCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {draftActiveCount > 0 && (
              <button
                type="button"
                onClick={() => setDraft(EMPTY_GOVT_JOB_FILTERS)}
                className="text-xs font-semibold text-muted-foreground hover:text-foreground px-2.5 py-1 rounded-md transition-colors cursor-pointer"
              >
                {tCommon.reset}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label="Close filters"
            >
              <X className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>

        {/* Accordion Body: Only One Section Expands at a Time */}
        <div className="overflow-y-auto divide-y divide-border/40 p-2 text-sm">
          
          {/* SECTION 1: STATE */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("state")}
              className={`w-full flex items-center justify-between p-3.5 sm:p-4 font-semibold text-sm sm:text-[15px] transition-colors cursor-pointer text-left ${
                expandedSection === "state" ? "bg-muted/40 text-foreground" : "hover:bg-muted/20 text-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-primary shrink-0" />
                <span>State</span>
                {draftStates.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold text-xs">
                    {draftStates.length}
                  </span>
                )}
              </div>
              {expandedSection === "state" ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
              )}
            </button>

            {expandedSection === "state" && (
              <div className="p-3.5 bg-card border-t border-border/30 space-y-2.5 animate-in fade-in duration-100">
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={stateSearch}
                    onChange={(e) => setStateSearch(e.target.value)}
                    placeholder="Search state..."
                    className="w-full h-9.5 rounded-xl border border-input bg-background/80 px-3 pl-9.5 pr-8 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  {stateSearch && (
                    <button
                      type="button"
                      onClick={() => setStateSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-44 sm:max-h-48 overflow-y-auto space-y-1 pr-1.5">
                  {filteredStates.map((st) => {
                    const isSelected = draftStates.includes(st);
                    return (
                      <label
                        key={st}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-colors text-sm ${
                          isSelected ? "bg-primary/10 text-primary font-semibold" : "hover:bg-muted/50 text-foreground"
                        }`}
                      >
                        <span className="truncate">{st}</span>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleState(st)}
                          className="rounded border-border text-primary focus:ring-primary h-4 w-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                  {filteredStates.length === 0 && (
                    <p className="text-xs text-muted-foreground py-3 text-center">
                      No states found.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* SECTION 2: AGE LIMIT */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("age")}
              className={`w-full flex items-center justify-between p-3.5 sm:p-4 font-semibold text-sm sm:text-[15px] transition-colors cursor-pointer text-left ${
                expandedSection === "age" ? "bg-muted/40 text-foreground" : "hover:bg-muted/20 text-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-primary shrink-0" />
                <span>Age Limit</span>
                {(draft.minAge !== null || draft.maxAge !== null) && (
                  <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold text-xs">
                    {draft.minAge ? `${draft.minAge}–` : "Up to "}
                    {draft.maxAge ? `${draft.maxAge} yrs` : "Any"}
                  </span>
                )}
              </div>
              {expandedSection === "age" ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
              )}
            </button>

            {expandedSection === "age" && (
              <div className="p-3.5 bg-card border-t border-border/30 space-y-3.5 animate-in fade-in duration-100">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-foreground/80 mb-1">
                      Minimum Age
                    </label>
                    <input
                      type="number"
                      min="14"
                      max="65"
                      value={draft.minAge ?? ""}
                      onChange={(e) => {
                        const v = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        setDraft({ ...draft, minAge: isNaN(v as number) ? null : v });
                      }}
                      placeholder="e.g. 18"
                      className="w-full h-9.5 rounded-xl border border-input bg-background/80 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-foreground/80 mb-1">
                      Maximum Age
                    </label>
                    <input
                      type="number"
                      min="18"
                      max="70"
                      value={draft.maxAge ?? ""}
                      onChange={(e) => {
                        const v = e.target.value === "" ? null : parseInt(e.target.value, 10);
                        setDraft({ ...draft, maxAge: isNaN(v as number) ? null : v });
                      }}
                      placeholder="e.g. 30"
                      className="w-full h-9.5 rounded-xl border border-input bg-background/80 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </div>
                </div>

                <div>
                  <span className="block text-xs font-semibold text-muted-foreground mb-2">
                    Quick Options:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_AGE_OPTIONS.map((opt) => {
                      const isActive =
                        draft.minAge === opt.minAge && draft.maxAge === opt.maxAge;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => selectQuickAge(opt)}
                          className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all cursor-pointer border ${
                            isActive
                              ? "bg-primary text-primary-foreground border-primary shadow-xs"
                              : "bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground border-border/60"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SECTION 3: ORGANIZATION */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("org")}
              className={`w-full flex items-center justify-between p-3.5 sm:p-4 font-semibold text-sm sm:text-[15px] transition-colors cursor-pointer text-left ${
                expandedSection === "org" ? "bg-muted/40 text-foreground" : "hover:bg-muted/20 text-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Building2 className="w-4 h-4 text-primary shrink-0" />
                <span>Organization</span>
                {draftOrgs.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold text-xs">
                    {draftOrgs.length}
                  </span>
                )}
              </div>
              {expandedSection === "org" ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
              )}
            </button>

            {expandedSection === "org" && (
              <div className="p-3.5 bg-card border-t border-border/30 space-y-2.5 animate-in fade-in duration-100">
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={orgSearch}
                    onChange={(e) => setOrgSearch(e.target.value)}
                    placeholder="Search organization..."
                    className="w-full h-9.5 rounded-xl border border-input bg-background/80 px-3 pl-9.5 pr-8 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  {orgSearch && (
                    <button
                      type="button"
                      onClick={() => setOrgSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-44 sm:max-h-48 overflow-y-auto space-y-1 pr-1.5">
                  {filteredOrgs.map((org) => {
                    const isSelected = draftOrgs.includes(org);
                    return (
                      <label
                        key={org}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-colors text-sm ${
                          isSelected ? "bg-primary/10 text-primary font-semibold" : "hover:bg-muted/50 text-foreground"
                        }`}
                      >
                        <span className="truncate">{org}</span>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleOrg(org)}
                          className="rounded border-border text-primary focus:ring-primary h-4 w-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                  {filteredOrgs.length === 0 && (
                    <p className="text-xs text-muted-foreground py-3 text-center">
                      No organizations found.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* SECTION 4: JOB TYPE */}
          <div className="rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection("jobType")}
              className={`w-full flex items-center justify-between p-3.5 sm:p-4 font-semibold text-sm sm:text-[15px] transition-colors cursor-pointer text-left ${
                expandedSection === "jobType" ? "bg-muted/40 text-foreground" : "hover:bg-muted/20 text-muted-foreground"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Briefcase className="w-4 h-4 text-primary shrink-0" />
                <span>Job Type</span>
                {draftJobTypes.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold text-xs">
                    {draftJobTypes.length}
                  </span>
                )}
              </div>
              {expandedSection === "jobType" ? (
                <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />
              )}
            </button>

            {expandedSection === "jobType" && (
              <div className="p-3.5 bg-card border-t border-border/30 space-y-2.5 animate-in fade-in duration-100">
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={jobTypeSearch}
                    onChange={(e) => setJobTypeSearch(e.target.value)}
                    placeholder="Search job type..."
                    className="w-full h-9.5 rounded-xl border border-input bg-background/80 px-3 pl-9.5 pr-8 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  {jobTypeSearch && (
                    <button
                      type="button"
                      onClick={() => setJobTypeSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-44 sm:max-h-48 overflow-y-auto space-y-1 pr-1.5">
                  {filteredJobTypes.map((jt) => {
                    const isSelected = draftJobTypes.includes(jt);
                    return (
                      <label
                        key={jt}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl cursor-pointer transition-colors text-sm ${
                          isSelected ? "bg-primary/10 text-primary font-semibold" : "hover:bg-muted/50 text-foreground"
                        }`}
                      >
                        <span className="truncate">{jt}</span>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleJobType(jt)}
                          className="rounded border-border text-primary focus:ring-primary h-4 w-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                  {filteredJobTypes.length === 0 && (
                    <p className="text-xs text-muted-foreground py-3 text-center">
                      No job types found.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

        </div>

        {/* Footer: Triggers exactly ONE API call */}
        <div className="px-4.5 py-3.5 sm:py-4 border-t border-border/60 bg-muted/20 flex items-center justify-between gap-3 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs sm:text-sm font-medium h-9.5 px-3 text-muted-foreground hover:text-foreground cursor-pointer rounded-xl"
          >
            {tCommon.clearAll}
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleApply}
            className="text-xs sm:text-sm font-semibold h-9.5 px-5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl shadow-sm cursor-pointer"
          >
            {tCommon.applyFilters}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Filter Chips Bar shown below the search/category area.
 * Displays only active applied filters.
 * Clicking 'X' removes that filter and triggers a single API fetch.
 */
interface GovtJobFilterChipsProps {
  filters: GovtJobFilterState;
  appliedSearch: string;
  onRemoveState: (state: string) => void;
  onRemoveAge: () => void;
  onRemoveOrg: (org: string) => void;
  onRemoveJobType: (jobType: string) => void;
  onClearSearch: () => void;
  onClearAll: () => void;
  totalFilteredCount: number;
  lang?: GovtJobsLang;
}

export function GovtJobFilterChips({
  filters,
  appliedSearch,
  onRemoveState,
  onRemoveAge,
  onRemoveOrg,
  onRemoveJobType,
  onClearSearch,
  onClearAll,
  totalFilteredCount,
  lang = 'en',
}: GovtJobFilterChipsProps) {
  const t = GOVT_I18N[lang || 'en'].filterPanel;
  const tCommon = GOVT_I18N[lang || 'en'];

  const states = useMemo(() => {
    return filters.state ? filters.state.split(",").filter(Boolean) : [];
  }, [filters.state]);

  const orgs = useMemo(() => {
    return filters.organization ? filters.organization.split(",").filter(Boolean) : [];
  }, [filters.organization]);

  const jobTypes = useMemo(() => {
    return filters.jobType ? filters.jobType.split(",").filter(Boolean) : [];
  }, [filters.jobType]);

  const hasAge = filters.minAge !== null && filters.minAge !== undefined || 
                 filters.maxAge !== null && filters.maxAge !== undefined;

  const hasAnyFilter =
    states.length > 0 ||
    hasAge ||
    orgs.length > 0 ||
    jobTypes.length > 0 ||
    Boolean(appliedSearch);

  if (!hasAnyFilter) return null;

  return (
    <div className="max-w-7xl mx-auto mb-6 px-2 flex flex-wrap items-center gap-2 animate-in fade-in duration-150">
      <span className="text-xs font-semibold text-muted-foreground mr-1">
        {t.activeFilters}:
      </span>

      {/* Search Chip */}
      {appliedSearch && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-primary/10 text-primary border border-primary/20 shadow-2xs">
          <span>Search: &quot;{appliedSearch}&quot;</span>
          <button
            type="button"
            onClick={onClearSearch}
            className="hover:bg-primary/20 rounded-md p-0.5 cursor-pointer"
            aria-label="Remove search"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {/* State Chips */}
      {states.map((st) => (
        <span
          key={`chip-state-${st}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-card border border-border/80 text-foreground shadow-2xs"
        >
          <MapPin className="w-3 h-3 text-muted-foreground" />
          <span>{st}</span>
          <button
            type="button"
            onClick={() => onRemoveState(st)}
            className="hover:bg-muted rounded-md p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={`Remove ${st}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}

      {/* Age Chip */}
      {hasAge && (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-card border border-border/80 text-foreground shadow-2xs">
          <Calendar className="w-3 h-3 text-muted-foreground" />
          <span>
            {lang === 'hi' ? 'आयु: ' : 'Age: '}
            {filters.minAge ? `${filters.minAge}–` : (lang === 'hi' ? 'अधिकतम ' : 'Up to ')}
            {filters.maxAge ? `${filters.maxAge} ${lang === 'hi' ? 'वर्ष' : 'yrs'}` : (lang === 'hi' ? 'कोई भी' : 'Any')}
          </span>
          <button
            type="button"
            onClick={onRemoveAge}
            className="hover:bg-muted rounded-md p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label="Remove age filter"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      )}

      {/* Organization Chips */}
      {orgs.map((org) => (
        <span
          key={`chip-org-${org}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-card border border-border/80 text-foreground shadow-2xs"
        >
          <Building2 className="w-3 h-3 text-muted-foreground" />
          <span>{org}</span>
          <button
            type="button"
            onClick={() => onRemoveOrg(org)}
            className="hover:bg-muted rounded-md p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={`Remove ${org}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}

      {/* Job Type Chips */}
      {jobTypes.map((jt) => (
        <span
          key={`chip-jt-${jt}`}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-card border border-border/80 text-foreground shadow-2xs"
        >
          <Briefcase className="w-3 h-3 text-muted-foreground" />
          <span>{jt}</span>
          <button
            type="button"
            onClick={() => onRemoveJobType(jt)}
            className="hover:bg-muted rounded-md p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
            aria-label={`Remove ${jt}`}
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}

      {/* Clear All */}
      <div className="flex items-center gap-2 ml-auto">
        <button
          type="button"
          onClick={onClearAll}
          className="text-xs font-semibold text-muted-foreground hover:text-foreground hover:underline ml-2 cursor-pointer flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" />
          <span>{tCommon.clearAll}</span>
        </button>
      </div>
    </div>
  );
}
