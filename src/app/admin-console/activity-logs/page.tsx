"use client";

import { useState, useEffect } from "react";
import {
  Search,
  User,
  Loader2,
  Building2,
  MapPin,
  Radio,
  Trash2,
  RotateCcw,
  Sparkles,
  ShieldAlert,
} from "lucide-react";

interface ActivityLogItem {
  _id: string;
  userId: {
    fullName: string;
    email: string;
    profileImage: string;
  } | null;
  type: string;
  jobTitle?: string;
  company?: string;
  details?: string;
  createdAt: string;
}

interface StartupHistoryItem {
  id: string;
  startupId: string;
  startupName: string;
  eventType: string;
  previousState: string | null;
  newState: string | null;
  details: string | null;
  metadata: any;
  adminEmail: string | null;
  createdAt: string;
}

export default function AdminActivityLogs() {
  const [activeTab, setActiveTab] = useState<"jobs" | "startups">("jobs");

  // ── Job Activity Logs State ──
  const [activities, setActivities] = useState<ActivityLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);

  // ── Startup History State ──
  const [startupLogs, setStartupLogs] = useState<StartupHistoryItem[]>([]);
  const [startupTotal, setStartupTotal] = useState(0);
  const [startupPage, setStartupPage] = useState(1);
  const [startupPages, setStartupPages] = useState(1);
  const [startupSearch, setStartupSearch] = useState("");
  const [startupEventType, setStartupEventType] = useState("ALL");
  const [startupLoading, setStartupLoading] = useState(false);

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [debouncedStartupSearch, setDebouncedStartupSearch] = useState(startupSearch);

  // Fetch Jobs / User Activity Logs
  const fetchActivities = async () => {
    setLoading(true);
    try {
      const url = `/api/admin/activity-logs?page=${page}&limit=15&q=${encodeURIComponent(
        debouncedSearch
      )}&type=${typeFilter}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setActivities(data.data.activities);
        setTotal(data.data.total);
        setPages(data.data.pages);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch Startup History Logs
  const fetchStartupHistory = async () => {
    setStartupLoading(true);
    try {
      const url = `/api/admin/startup-locations/history?page=${startupPage}&limit=15&q=${encodeURIComponent(
        debouncedStartupSearch
      )}&eventType=${startupEventType}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success && data.data) {
        setStartupLogs(data.data.items || []);
        setStartupTotal(data.data.total || 0);
        setStartupPages(data.data.pages || 1);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setStartupLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedStartupSearch(startupSearch);
    }, 350);
    return () => clearTimeout(timer);
  }, [startupSearch]);

  useEffect(() => {
    if (activeTab === "jobs") {
      fetchActivities();
    } else {
      fetchStartupHistory();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, page, typeFilter, debouncedSearch, startupPage, startupEventType, debouncedStartupSearch]);

  const getActivityTypeStyles = (type: string) => {
    switch (type) {
      case "admin_action":
        return { label: "admin action", color: "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20" };
      case "failed_login":
        return { label: "failed login", color: "bg-red-500/10 text-red-400 border border-red-500/20" };
      case "system_event":
        return { label: "system event", color: "bg-teal-500/10 text-teal-400 border border-teal-500/20" };
      case "applied":
        return { label: "applied job", color: "bg-pink-500/10 text-pink-400 border border-pink-500/20" };
      case "saved":
        return { label: "saved job", color: "bg-rose-500/10 text-rose-400 border border-rose-500/20" };
      case "updated_resume":
        return { label: "resume upload", color: "bg-purple-500/10 text-purple-400 border border-purple-500/20" };
      case "registered":
        return { label: "registered", color: "bg-blue-500/10 text-blue-400 border border-blue-500/20" };
      default:
        return { label: type.replace("_", " "), color: "bg-[#27272a] text-[#a1a1aa]" };
    }
  };

  const getStartupEventTypeStyles = (type: string) => {
    switch (type) {
      case "STARTUP_DISCOVERED":
        return {
          label: "Discovered",
          icon: Sparkles,
          color: "bg-purple-500/10 text-purple-400 border border-purple-500/30",
        };
      case "STARTUP_LOCATION_UPDATED":
        return {
          label: "Location Resolved",
          icon: MapPin,
          color: "bg-indigo-500/10 text-indigo-400 border border-indigo-500/30",
        };
      case "STARTUP_MADE_LIVE":
        return {
          label: "Made Live",
          icon: Radio,
          color: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30",
        };
      case "STARTUP_REMOVED":
        return {
          label: "Removed",
          icon: Trash2,
          color: "bg-red-500/10 text-red-400 border border-red-500/30",
        };
      case "STARTUP_RESTORED":
        return {
          label: "Restored",
          icon: RotateCcw,
          color: "bg-teal-500/10 text-teal-400 border border-teal-500/30",
        };
      case "STARTUP_STATUS_CHANGED":
      default:
        return {
          label: type.replace("STARTUP_", "").replace(/_/g, " "),
          icon: ShieldAlert,
          color: "bg-amber-500/10 text-amber-400 border border-amber-500/30",
        };
    }
  };

  const formatActivityMessage = (act: ActivityLogItem) => {
    if (act.type === "applied") {
      return `Applied to '${act.jobTitle || "Job"}' position at '${act.company || "Company"}'`;
    }
    if (act.type === "saved") {
      return `Saved '${act.jobTitle || "Job"}' vacancy at '${act.company || "Company"}'`;
    }
    if (act.type === "updated_resume") {
      return act.details || "Uploaded and parsed resume";
    }
    return act.details || act.type.replace("_", " ");
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Title */}
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#f4f4f5]" style={{ fontFamily: "var(--font-jakarta)" }}>
          Audit Trail & Activity Logs
        </h2>
        <p className="text-xs text-[#a1a1aa] mt-1">
          Track user actions, job application events, and dedicated Startup Radar lifecycle state changes.
        </p>
      </div>

      {/* ── Separate Section Tabs: [ Jobs ] [ Startups ] ── */}
      <div className="flex items-center gap-2 border-b border-[#27272a] pb-2">
        <button
          onClick={() => { setActiveTab("jobs"); setPage(1); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeTab === "jobs"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-[#18181b]/60 text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]/60 border border-[#27272a]"
          }`}
        >
          <User className="w-3.5 h-3.5" />
          <span>Job & User Activity</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/30 font-semibold">{total}</span>
        </button>

        <button
          onClick={() => { setActiveTab("startups"); setStartupPage(1); }}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            activeTab === "startups"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-[#18181b]/60 text-[#a1a1aa] hover:text-[#f4f4f5] hover:bg-[#27272a]/60 border border-[#27272a]"
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Startup Radar History</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/30 font-semibold">{startupTotal}</span>
        </button>
      </div>

      {/* ── TAB 1: Job & User Activities ── */}
      {activeTab === "jobs" && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-4 bg-[#18181b]/30 p-4 rounded-2xl border border-[#27272a]/60">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#71717a]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search activities by detail or user name..."
                className="w-full bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] pl-10 pr-4 py-2.5 rounded-xl outline-none transition-all placeholder-[#71717a]"
              />
            </div>

            {/* Log Type Filter */}
            <select
              value={typeFilter}
              onChange={(e) => { setPage(1); setTypeFilter(e.target.value); }}
              className="bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-4 py-2.5 rounded-xl outline-none transition-all touch-auto"
            >
              <option value="">All Job & User Events</option>
              <option value="admin_action">Admin Actions</option>
              <option value="registered">New Signups</option>
              <option value="updated_resume">Resume Uploads</option>
              <option value="applied">Job Applications</option>
              <option value="saved">Saved Jobs</option>
              <option value="failed_login">Failed Logins</option>
              <option value="system_event">System Events</option>
            </select>
          </div>

          {/* Table */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 overflow-hidden shadow-sm">
            {loading && activities.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                <p className="text-xs text-[#a1a1aa]">Fetching operations log history...</p>
              </div>
            ) : activities.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-xs text-[#71717a]">No activity logs found.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#27272a] bg-[#18181b]/40 text-[10px] uppercase font-bold text-[#71717a] tracking-wider">
                      <th className="px-6 py-4">User / Actor</th>
                      <th className="px-6 py-4">Event Type</th>
                      <th className="px-6 py-4">Activity Message</th>
                      <th className="px-6 py-4 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272a]/40 text-xs">
                    {activities.map((act) => {
                      const typeStyles = getActivityTypeStyles(act.type);
                      return (
                        <tr key={act._id} className="hover:bg-[#18181b]/40 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-7.5 h-7.5 rounded-full border border-[#27272a]/60 bg-[#09090b] overflow-hidden flex-shrink-0 flex items-center justify-center">
                                {act.userId?.profileImage ? (
                                  <img src={act.userId.profileImage} alt="" className="w-full h-full object-cover" />
                                ) : (
                                  <User className="w-3.5 h-3.5 text-[#71717a]" />
                                )}
                              </div>
                              <div>
                                <p className="font-bold text-[#e4e4e7]">{act.userId ? act.userId.fullName : "System"}</p>
                                <p className="text-[9px] text-[#71717a]">{act.userId ? act.userId.email : "automation"}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-0.5 rounded-full text-[8px] font-bold uppercase ${typeStyles.color}`}>
                              {typeStyles.label}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-[#a1a1aa] leading-normal font-medium max-w-sm truncate" title={formatActivityMessage(act)}>
                            {formatActivityMessage(act)}
                          </td>
                          <td className="px-6 py-4 text-right text-[#71717a] font-medium tabular-nums text-[11px] space-y-0.5">
                            <p>{new Date(act.createdAt).toLocaleDateString("en-IN")}</p>
                            <p className="text-[9px] text-[#52525b] font-semibold">
                              {new Date(act.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {pages > 1 && (
              <div className="px-6 py-4 border-t border-[#27272a]/60 bg-[#18181b]/10 flex items-center justify-between">
                <span className="text-[10px] text-[#71717a] font-semibold uppercase">Total: {total} log entries</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    className="px-3 py-1.5 rounded-xl border border-[#27272a] bg-[#18181b]/40 text-xs font-semibold hover:bg-[#27272a]/50 text-[#e4e4e7] disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-[#a1a1aa] font-semibold px-2 tabular-nums">
                    Page {page} of {pages}
                  </span>
                  <button
                    onClick={() => setPage((p) => Math.min(pages, p + 1))}
                    disabled={page === pages}
                    className="px-3 py-1.5 rounded-xl border border-[#27272a] bg-[#18181b]/40 text-xs font-semibold hover:bg-[#27272a]/50 text-[#e4e4e7] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── TAB 2: Startup History & Lifecycle Audit (ISOLATED SECTION) ── */}
      {activeTab === "startups" && (
        <div className="space-y-4">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center gap-4 bg-[#18181b]/30 p-4 rounded-2xl border border-[#27272a]/60">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#71717a]" />
              <input
                type="text"
                value={startupSearch}
                onChange={(e) => setStartupSearch(e.target.value)}
                placeholder="Search by startup name, details, or admin email..."
                className="w-full bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] pl-10 pr-4 py-2.5 rounded-xl outline-none transition-all placeholder-[#71717a]"
              />
            </div>

            {/* Event Type Filter */}
            <select
              value={startupEventType}
              onChange={(e) => { setStartupPage(1); setStartupEventType(e.target.value); }}
              className="bg-[#09090b]/60 border border-[#27272a] hover:border-[#3f3f46] text-xs text-[#f4f4f5] px-4 py-2.5 rounded-xl outline-none transition-all touch-auto"
            >
              <option value="ALL">All Startup Events</option>
              <option value="STARTUP_DISCOVERED">Discovered from Jobs</option>
              <option value="STARTUP_LOCATION_UPDATED">Location Updated / Resolved</option>
              <option value="STARTUP_MADE_LIVE">Made Live</option>
              <option value="STARTUP_REMOVED">Removed</option>
              <option value="STARTUP_RESTORED">Restored</option>
              <option value="STARTUP_STATUS_CHANGED">Status Changed</option>
            </select>
          </div>

          {/* Startup History Table */}
          <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 overflow-hidden shadow-sm">
            {startupLoading && startupLogs.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                <p className="text-xs text-[#a1a1aa]">Fetching startup lifecycle history...</p>
              </div>
            ) : startupLogs.length === 0 ? (
              <div className="p-12 text-center">
                <Building2 className="w-8 h-8 text-[#71717a] mx-auto opacity-40 mb-2" />
                <p className="text-xs text-[#71717a]">No startup history records found.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#27272a] bg-[#18181b]/40 text-[10px] uppercase font-bold text-[#71717a] tracking-wider">
                      <th className="px-6 py-4">Startup / Company</th>
                      <th className="px-6 py-4">Event Type</th>
                      <th className="px-6 py-4">Lifecycle State Transition</th>
                      <th className="px-6 py-4">Details</th>
                      <th className="px-6 py-4">Actor</th>
                      <th className="px-6 py-4 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#27272a]/40 text-xs">
                    {startupLogs.map((log) => {
                      const style = getStartupEventTypeStyles(log.eventType);
                      const Icon = style.icon;

                      return (
                        <tr key={log.id} className="hover:bg-[#18181b]/40 transition-colors">
                          {/* Startup Name */}
                          <td className="px-6 py-4 font-semibold text-[#f4f4f5]">
                            <div className="flex items-center gap-2">
                              <Building2 className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                              <span>{log.startupName}</span>
                            </div>
                          </td>

                          {/* Event Type Badge */}
                          <td className="px-6 py-4 whitespace-nowrap">
                            <span className={`px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider flex items-center gap-1 w-fit ${style.color}`}>
                              <Icon className="w-3 h-3 flex-shrink-0" />
                              {style.label}
                            </span>
                          </td>

                          {/* State Transition */}
                          <td className="px-6 py-4 whitespace-nowrap">
                            {log.previousState || log.newState ? (
                              <div className="flex items-center gap-1.5 font-mono text-[10px]">
                                <span className="px-1.5 py-0.5 rounded bg-[#27272a] text-[#a1a1aa]">
                                  {log.previousState || "NONE"}
                                </span>
                                <span className="text-[#71717a]">→</span>
                                <span className="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-bold border border-indigo-500/30">
                                  {log.newState || "LIVE"}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[#71717a] text-[10px]">—</span>
                            )}
                          </td>

                          {/* Details */}
                          <td className="px-6 py-4 text-[#a1a1aa] leading-normal font-medium max-w-sm truncate" title={log.details || ""}>
                            {log.details || "Lifecycle update recorded"}
                          </td>

                          {/* Actor */}
                          <td className="px-6 py-4 text-[11px] text-[#71717a]">
                            {log.adminEmail ? (
                              <span className="text-indigo-300 font-medium">{log.adminEmail}</span>
                            ) : (
                              <span>System / Job Discovery</span>
                            )}
                          </td>

                          {/* Timestamp */}
                          <td className="px-6 py-4 text-right text-[#71717a] font-medium tabular-nums text-[11px] space-y-0.5">
                            <p>{new Date(log.createdAt).toLocaleDateString("en-IN")}</p>
                            <p className="text-[9px] text-[#52525b] font-semibold">
                              {new Date(log.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                            </p>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {startupPages > 1 && (
              <div className="px-6 py-4 border-t border-[#27272a]/60 bg-[#18181b]/10 flex items-center justify-between">
                <span className="text-[10px] text-[#71717a] font-semibold uppercase">Total: {startupTotal} history entries</span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setStartupPage((p) => Math.max(1, p - 1))}
                    disabled={startupPage === 1}
                    className="px-3 py-1.5 rounded-xl border border-[#27272a] bg-[#18181b]/40 text-xs font-semibold hover:bg-[#27272a]/50 text-[#e4e4e7] disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-[#a1a1aa] font-semibold px-2 tabular-nums">
                    Page {startupPage} of {startupPages}
                  </span>
                  <button
                    onClick={() => setStartupPage((p) => Math.min(startupPages, p + 1))}
                    disabled={startupPage === startupPages}
                    className="px-3 py-1.5 rounded-xl border border-[#27272a] bg-[#18181b]/40 text-xs font-semibold hover:bg-[#27272a]/50 text-[#e4e4e7] disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
