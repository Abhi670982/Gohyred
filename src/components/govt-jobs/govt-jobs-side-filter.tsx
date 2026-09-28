"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  Filter,
  Search,
  Calendar,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ChevronRight,
  X,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";

export interface SideFilterState {
  departments: string[];
  states: string[];
  statuses: string[];
  dateRange?: string | null;
  departmentSearch?: string;
  stateSearch?: string;
}

export const EMPTY_SIDE_FILTERS: SideFilterState = {
  departments: [],
  states: [],
  statuses: [],
  dateRange: null,
  departmentSearch: "",
  stateSearch: "",
};

interface GovtJobsSideFilterProps {
  filters: SideFilterState;
  onFilterChange: (filters: SideFilterState) => void;
  onReset: () => void;
  departmentCounts?: Record<string, number>;
  stateCounts?: Record<string, number>;
  statusCounts?: {
    open: number;
    closingSoon: number;
    extended: number;
    notSpecified: number;
  };
  className?: string;
  hideHeader?: boolean;
  defaultDeptExpanded?: boolean;
}

const DEPARTMENTS = [
  { id: "upsc", label: "UPSC" },
  { id: "ssc", label: "SSC" },
  { id: "rrb", label: "RRB" },
  { id: "banking", label: "Banking" },
  { id: "state", label: "State PSC" },
  { id: "defence", label: "Defence" },
  { id: "teaching", label: "Teaching" },
  { id: "others", label: "Others" },
];

const STATUS_ITEMS = [
  { id: "open", label: "Open", dotColor: "bg-emerald-500", key: "open" as const },
  { id: "closing_soon", label: "Closing Soon", dotColor: "bg-amber-400", key: "closingSoon" as const },
  { id: "extended", label: "Extended", dotColor: "bg-orange-500", key: "extended" as const },
  { id: "not_specified", label: "Not Specified", dotColor: "bg-slate-400", key: "notSpecified" as const },
];

export function GovtJobsSideFilter({
  filters,
  onFilterChange,
  onReset,
  departmentCounts = {},
  stateCounts = {},
  statusCounts = { open: 0, closingSoon: 0, extended: 0, notSpecified: 0 },
  className = "",
  hideHeader = false,
  defaultDeptExpanded = false,
}: GovtJobsSideFilterProps) {
  const [deptSearch, setDeptSearch] = useState("");
  const [stateSearch, setStateSearch] = useState("");
  const [isDeptExpanded, setIsDeptExpanded] = useState(defaultDeptExpanded);
  const [isStateExpanded, setIsStateExpanded] = useState(false);
  const [isStatusExpanded, setIsStatusExpanded] = useState(false);
  const [isDateExpanded, setIsDateExpanded] = useState(false);
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

  const filteredDepartments = useMemo(() => {
    if (!deptSearch.trim()) return DEPARTMENTS;
    const q = deptSearch.toLowerCase().trim();
    return DEPARTMENTS.filter((d) => d.label.toLowerCase().includes(q));
  }, [deptSearch]);

  const availableStates = useMemo(() => {
    // Only show states that have at least 1 job or are currently selected
    const selected = filters.states || [];
    const entries = Object.entries(stateCounts)
      .filter(([name, count]) => count > 0 || selected.includes(name))
      .sort((a, b) => {
        // All India at the end, others by count descending, then alphabetical
        if (a[0] === 'All India') return 1;
        if (b[0] === 'All India') return -1;
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0]);
      })
      .map(([name]) => name);

    if (!stateSearch.trim()) return entries;
    const q = stateSearch.toLowerCase().trim();
    return entries.filter((st) => st.toLowerCase().includes(q));
  }, [stateCounts, filters.states, stateSearch]);

  const handleDeptToggle = (deptId: string) => {
    const current = filters.departments;
    const exists = current.includes(deptId);
    const updated = exists
      ? current.filter((id) => id !== deptId)
      : [...current, deptId];
    onFilterChange({ ...filters, departments: updated });
  };

  const handleStateToggle = (st: string) => {
    const current = filters.states || [];
    const exists = current.includes(st);
    const updated = exists
      ? current.filter((s) => s !== st)
      : [...current, st];
    onFilterChange({ ...filters, states: updated });
  };

  const handleStatusToggle = (statusId: string) => {
    const current = filters.statuses;
    const exists = current.includes(statusId);
    const updated = exists
      ? current.filter((id) => id !== statusId)
      : [...current, statusId];
    onFilterChange({ ...filters, statuses: updated });
  };

  const handleDateSelect = (rangeKey: string | null) => {
    onFilterChange({ ...filters, dateRange: rangeKey });
    setIsDatePickerOpen(false);
  };

  const activeCount =
    filters.departments.length +
    (filters.states?.length || 0) +
    filters.statuses.length +
    (filters.dateRange ? 1 : 0);

  return (
    <div
      className={`bg-card border border-border/70 rounded-2xl p-5 shadow-2xs ${className}`}
    >
      {/* Top Header */}
      {!hideHeader && (
        <div className="flex items-center justify-between pb-4 border-b border-border/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 flex items-center justify-center text-blue-600 dark:text-blue-400">
              <Filter className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-base text-foreground">Filters</h3>
          </div>
          <button
            type="button"
            onClick={onReset}
            className="text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors cursor-pointer"
          >
            Reset All
          </button>
        </div>
      )}

      {/* Section 1: Department / Organization */}
      <div className="py-4 border-b border-border/60">
        <button
          type="button"
          onClick={() => setIsDeptExpanded(!isDeptExpanded)}
          className="w-full flex items-center justify-between text-xs font-bold text-foreground mb-3 cursor-pointer group"
        >
          <span className="group-hover:text-primary transition-colors">
            Department / Organization
          </span>
          {isDeptExpanded ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {isDeptExpanded && (
          <div className="space-y-3">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={deptSearch}
                onChange={(e) => setDeptSearch(e.target.value)}
                placeholder="Search department..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-muted/40 hover:bg-muted/60 focus:bg-background border border-border/70 rounded-xl focus:outline-none focus:ring-1 focus:ring-primary transition-all placeholder:text-muted-foreground/70"
              />
              {deptSearch && (
                <button
                  type="button"
                  onClick={() => setDeptSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Checkbox List */}
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {filteredDepartments.map((dept) => {
                const isChecked = filters.departments.includes(dept.id);
                const count = departmentCounts[dept.id] ?? 0;

                return (
                  <label
                    key={dept.id}
                    className="flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-accent/40 cursor-pointer text-xs transition-colors group select-none"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Checkbox
                        checked={isChecked}
                        onCheckedChange={() => handleDeptToggle(dept.id)}
                        className="rounded"
                      />
                      <span
                        className={`truncate ${
                          isChecked
                            ? "font-semibold text-foreground"
                            : "text-muted-foreground group-hover:text-foreground"
                        }`}
                      >
                        {dept.label}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground ml-2 tabular-nums">
                      ({count})
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Section: State / Location */}
      {availableStates.length > 0 && (
        <div className="py-4 border-b border-border/60">
          <button
            type="button"
            onClick={() => setIsStateExpanded(!isStateExpanded)}
            className="w-full flex items-center justify-between text-xs font-bold text-foreground mb-3 cursor-pointer group"
          >
            <div className="flex items-center gap-1.5 group-hover:text-primary transition-colors">
              <span>State / Location</span>
              {filters.states && filters.states.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-blue-600 text-white font-bold">
                  {filters.states.length}
                </span>
              )}
            </div>
            {isStateExpanded ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </button>

          {isStateExpanded && (
            <div className="space-y-3">
              {/* State Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={stateSearch}
                  onChange={(e) => setStateSearch(e.target.value)}
                  placeholder="Search state..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-muted/40 hover:bg-muted/60 focus:bg-background border border-border/70 rounded-xl focus:outline-none focus:ring-1 focus:ring-primary transition-all placeholder:text-muted-foreground/70"
                />
                {stateSearch && (
                  <button
                    type="button"
                    onClick={() => setStateSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* State Checkbox List */}
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {availableStates.map((st) => {
                  const isChecked = (filters.states || []).includes(st);
                  const count = stateCounts[st] ?? 0;

                  return (
                    <label
                      key={st}
                      className="flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-accent/40 cursor-pointer text-xs transition-colors group select-none"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => handleStateToggle(st)}
                          className="rounded"
                        />
                        <span
                          className={`truncate ${
                            isChecked
                              ? "font-semibold text-foreground"
                              : "text-muted-foreground group-hover:text-foreground"
                          }`}
                        >
                          {st}
                        </span>
                      </div>
                      <span className="text-[11px] text-muted-foreground ml-2 tabular-nums">
                        ({count})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Section 2: Application Status */}
      <div className="py-4 border-b border-border/60">
        <button
          type="button"
          onClick={() => setIsStatusExpanded(!isStatusExpanded)}
          className="w-full flex items-center justify-between text-xs font-bold text-foreground mb-3 cursor-pointer group"
        >
          <span className="group-hover:text-primary transition-colors">
            Application Status
          </span>
          {isStatusExpanded ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {isStatusExpanded && (
          <div className="space-y-2">
            {STATUS_ITEMS.map((item) => {
              const isChecked = filters.statuses.includes(item.id);
              const count = statusCounts[item.key] ?? 0;

              return (
                <label
                  key={item.id}
                  className="flex items-center justify-between py-1 px-1.5 rounded-lg hover:bg-accent/40 cursor-pointer text-xs transition-colors group select-none"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => handleStatusToggle(item.id)}
                      className="rounded"
                    />
                    <span className={`w-2 h-2 rounded-full ${item.dotColor} shrink-0`} />
                    <span
                      className={`truncate ${
                        isChecked
                          ? "font-semibold text-foreground"
                          : "text-muted-foreground group-hover:text-foreground"
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground ml-2 tabular-nums">
                    ({count})
                  </span>
                </label>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: Last Date */}
      <div className="pt-4">
        <button
          type="button"
          onClick={() => setIsDateExpanded(!isDateExpanded)}
          className="w-full flex items-center justify-between text-xs font-bold text-foreground mb-3 cursor-pointer group"
        >
          <span className="group-hover:text-primary transition-colors">
            Last Date
          </span>
          {isDateExpanded ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>

        {isDateExpanded && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setIsDatePickerOpen(!isDatePickerOpen)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs bg-muted/40 hover:bg-muted/60 border border-border/70 rounded-xl text-muted-foreground hover:text-foreground transition-all cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <Calendar className="w-3.5 h-3.5 text-primary" />
                <span className="truncate">
                  {filters.dateRange === "7days"
                    ? "Closing in 7 days"
                    : filters.dateRange === "15days"
                    ? "Closing in 15 days"
                    : filters.dateRange === "30days"
                    ? "Closing this month"
                    : "Select date range"}
                </span>
              </div>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>

            {isDatePickerOpen && (
              <div className="p-2 bg-popover border border-border/80 rounded-xl shadow-md space-y-1 animate-in fade-in zoom-in-95 duration-150">
                <button
                  type="button"
                  onClick={() => handleDateSelect(null)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    !filters.dateRange
                      ? "bg-primary/10 text-primary font-bold"
                      : "hover:bg-accent text-foreground"
                  }`}
                >
                  All Dates
                </button>
                <button
                  type="button"
                  onClick={() => handleDateSelect("7days")}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    filters.dateRange === "7days"
                      ? "bg-primary/10 text-primary font-bold"
                      : "hover:bg-accent text-foreground"
                  }`}
                >
                  Closing in 7 days
                </button>
                <button
                  type="button"
                  onClick={() => handleDateSelect("15days")}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    filters.dateRange === "15days"
                      ? "bg-primary/10 text-primary font-bold"
                      : "hover:bg-accent text-foreground"
                  }`}
                >
                  Closing in 15 days
                </button>
                <button
                  type="button"
                  onClick={() => handleDateSelect("30days")}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    filters.dateRange === "30days"
                      ? "bg-primary/10 text-primary font-bold"
                      : "hover:bg-accent text-foreground"
                  }`}
                >
                  Closing this month
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function GovtJobsSideFilterMobileModal({
  isOpen,
  onClose,
  filters,
  onFilterChange,
  onReset,
  departmentCounts,
  stateCounts,
  statusCounts,
}: GovtJobsSideFilterProps & { isOpen: boolean; onClose: () => void }) {
  const [draft, setDraft] = useState<SideFilterState>(filters);

  // Sync draft with filters when modal opens
  useEffect(() => {
    if (isOpen) setDraft(filters);
  }, [isOpen, filters]);

  // Prevent background scrolling when filter modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalHtmlOverflow = document.documentElement.style.overflow;
    const originalBodyOverflow = document.body.style.overflow;
    const originalTouchAction = document.body.style.touchAction;

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";

    return () => {
      document.documentElement.style.overflow = originalHtmlOverflow;
      document.body.style.overflow = originalBodyOverflow;
      document.body.style.touchAction = originalTouchAction;
    };
  }, [isOpen]);

  const handleApply = () => {
    onFilterChange(draft);
    onClose();
  };

  const handleReset = () => {
    setDraft(EMPTY_SIDE_FILTERS);
    onReset();
    onClose();
  };

  if (!isOpen) return null;

  const draftActiveCount =
    draft.departments.length +
    (draft.states?.length || 0) +
    draft.statuses.length +
    (draft.dateRange ? 1 : 0);

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-3.5 sm:p-4">
       <div className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in duration-150" onClick={onClose} />
       <div className="relative z-10 w-full max-w-[430px] bg-card border border-border/80 rounded-2xl shadow-2xl flex flex-col max-h-[calc(100dvh-2.5rem)] sm:max-h-[85vh] animate-in fade-in zoom-in-95 duration-150">
          <div className="flex items-center justify-between px-4.5 py-3.5 border-b border-border/60 bg-muted/20 shrink-0">
             <div className="flex items-center gap-2">
                <Filter className="w-4.5 h-4.5 text-primary" />
                <span className="text-base font-bold text-foreground">Filters</span>
                {draftActiveCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-primary text-primary-foreground">
                    {draftActiveCount}
                  </span>
                )}
             </div>
             <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer">
                <X className="w-4.5 h-4.5" />
             </button>
          </div>
          <div className="overflow-y-auto p-0 flex-1">
             <GovtJobsSideFilter 
               filters={draft}
               onFilterChange={setDraft}
               onReset={() => setDraft(EMPTY_SIDE_FILTERS)}
               departmentCounts={departmentCounts}
               stateCounts={stateCounts}
               statusCounts={statusCounts}
               className="border-none p-5 shadow-none bg-transparent"
               hideHeader={true}
             />
          </div>
          <div className="px-4.5 py-3.5 sm:py-4 border-t border-border/60 bg-muted/20 flex items-center justify-between gap-3 shrink-0">
             <Button type="button" variant="ghost" size="sm" onClick={handleReset} className="text-xs sm:text-sm font-medium h-9.5 px-3 text-muted-foreground hover:text-foreground cursor-pointer rounded-xl">Clear All</Button>
             <Button type="button" variant="default" size="sm" onClick={handleApply} className="text-xs sm:text-sm font-semibold h-9.5 px-5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-xl shadow-sm cursor-pointer">Apply Filters</Button>
          </div>
       </div>
    </div>
  );
}
