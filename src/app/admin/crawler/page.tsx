"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Server,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Database,
  Layers,
  FileCheck,
  RotateCcw,
  Zap,
  ShieldCheck,
  Activity,
  Terminal
} from "lucide-react";

interface OverviewMetrics {
  totalJobsInDb: number;
  activeJobs: number;
  totalInactiveInDb: number;
  newJobsToday: number;
  updatedJobsToday: number;
  expiredJobsRemovedToday: number;
  duplicateJobsToday: number;
  failedJobs: number;
}

interface LastCrawlData {
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  status: string;
  jobsFetched: number;
  newJobs: number;
  updatedJobs: number;
  duplicateJobs: number;
  expiredJobs: number;
  failedSources: number;
  successfulSources: number;
  triggeredBy: string;
}

interface SourceBreakdownItem {
  source: string;
  status: string;
  statusReason?: string | null;
  lastAttemptedAt: string | null;
  lastSuccessfulAt: string | null;
  lastFailedAt: string | null;
  rawJobs: number;
  validJobs: number;
  newJobs: number;
  updatedJobs: number;
  duplicateJobs: number;
  failedJobs: number;
  totalInDb: number;
  provider: string;
}

interface ErrorLogItem {
  id: string;
  source: string;
  timestamp: string;
  errorCategory: string;
  errorMessage: string;
  httpStatus: number;
  retryCount: number;
  usedFallback: boolean;
}

interface RunHistoryItem {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  status: string;
  triggeredBy: string;
  jobsFetched: number;
  newJobs: number;
  updatedJobs: number;
  duplicateJobs: number;
  expiredJobs: number;
}

interface ScheduleInfo {
  automaticRunsToday: number;
  manualRunsToday: number;
  totalRunsToday: number;
  maxAutomaticRuns: number;
  remainingAutomaticRuns: number;
  nextScheduledCrawl: string | null;
}

interface ProviderMetric {
  requests: number;
  retries: number;
  failures: number;
  quotaStatus?: string;
}

interface ProviderStats {
  apify: ProviderMetric;
  brightdata: ProviderMetric;
  serpapi: ProviderMetric;
}

interface PriorityCompanyStat {
  rank: number;
  companyName: string;
  careersUrl: string;
  crawlerProvider: string;
  enabled: boolean;
  status: string;
  totalJobsInDb: number;
  activeJobsInDb: number;
}

export default function AdminCrawlerMonitoringPage() {
  const [crawlerStatus, setCrawlerStatus] = useState<string>("IDLE");
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(null);
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [providerStats, setProviderStats] = useState<ProviderStats | null>(null);
  const [lastCrawl, setLastCrawl] = useState<LastCrawlData | null>(null);
  const [sources, setSources] = useState<SourceBreakdownItem[]>([]);
  const [priorityCompanies, setPriorityCompanies] = useState<PriorityCompanyStat[]>([]);
  const [errorLogs, setErrorLogs] = useState<ErrorLogItem[]>([]);
  const [recentRuns, setRecentRuns] = useState<RunHistoryItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [testingSource, setTestingSource] = useState<string | null>(null);
  const [manualMessage, setManualMessage] = useState<string | null>(null);

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [providerUsage, setProviderUsage] = useState<any | null>(null);

  const safeParseJson = async (res: Response) => {
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      console.error("[Admin Crawler] Received non-JSON response:", text.slice(0, 200));
      return { success: false, error: "Crawler request failed. The server returned an unexpected response." };
    }
  };

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/crawler-stats");
      const json = await safeParseJson(res);

      if (json.success && json.data) {
        setCrawlerStatus(json.data.crawlerStatus || "IDLE");
        setSchedule(json.data.schedule || null);
        setOverview(json.data.overview || null);
        setProviderStats(json.data.providerStats || null);
        setProviderUsage(json.data.providerUsage || null);
        setLastCrawl(json.data.lastCrawl || null);
        setSources(json.data.sourceBreakdown || []);
        setPriorityCompanies(json.data.priorityCompaniesStats || []);
        setErrorLogs(json.data.errorLogs || []);
        setRecentRuns(json.data.recentRuns || []);
      }
    } catch (err) {
      console.error("Failed to fetch crawler stats:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  useEffect(() => {
    if (crawlerStatus === "RUNNING") {
      const timer = setInterval(() => {
        fetchStats();
      }, 4000);
      return () => clearInterval(timer);
    }
  }, [crawlerStatus, fetchStats]);

  const executeRunCrawlNow = async () => {
    setShowConfirmModal(false);
    setTriggering(true);
    setManualMessage("Initiating background job aggregation pass across all portals...");
    try {
      const res = await fetch("/api/admin/crawler-stats", { method: "POST" });
      const json = await safeParseJson(res);

      if (json.success) {
        setManualMessage(json.message || "Background crawler started successfully.");
        setCrawlerStatus("RUNNING");
        await fetchStats();
      } else {
        if (res.status === 409 || json.status === "ALREADY_RUNNING") {
          setManualMessage(json.message || "A crawler run is already in progress.");
          setCrawlerStatus("RUNNING");
        } else if (res.status === 429 || json.status === "CRAWL_COOLDOWN") {
          setManualMessage(json.message || "Manual crawl cooldown active. Please wait a few minutes.");
        } else {
          setManualMessage(json.error || json.message || "Crawler request failed. Please check server logs.");
        }
      }
    } catch (err: any) {
      setManualMessage(err.message || "Execution error: Failed to trigger crawl.");
    } finally {
      setTriggering(false);
    }
  };

  const handleTestSource = async (sourceName: string) => {
    setTestingSource(sourceName);
    setManualMessage(`Running diagnostic crawl test for ${sourceName.toUpperCase()}...`);
    try {
      const res = await fetch("/api/admin/crawler-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: sourceName }),
      });
      const json = await safeParseJson(res);

      if (json.success) {
        const msg = json.errorMessage
          ? `${sourceName.toUpperCase()} test finished (${json.status}). Fetched ${json.metrics?.rawJobs || 0} jobs. Warning: ${json.errorMessage}`
          : `${sourceName.toUpperCase()} test completed successfully (${json.status}). Fetched ${json.metrics?.rawJobs || 0} raw jobs, inserted ${json.metrics?.jobsInserted || 0} new jobs into DB.`;
        setManualMessage(msg);
        await fetchStats();
      } else {
        setManualMessage(json.error || `Diagnostic test for ${sourceName} failed.`);
      }
    } catch (err: any) {
      setManualMessage(`Diagnostic test error for ${sourceName}: ${err.message}`);
    } finally {
      setTestingSource(null);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "RUNNING":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/10 border border-blue-500/20 text-blue-400">
            <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping" />
            RUNNING
          </span>
        );
      case "HEALTHY":
      case "SUCCESS":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            HEALTHY
          </span>
        );
      case "NO_DATA":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/10 border border-blue-500/20 text-blue-400">
            <CheckCircle2 className="w-3.5 h-3.5" />
            NO DATA
          </span>
        );
      case "QUOTA_EXHAUSTED":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            QUOTA EXHAUSTED
          </span>
        );
      case "PARTIAL":
      case "PARTIAL_SUCCESS":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            PARTIAL
          </span>
        );
      case "FAILED":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/10 border border-rose-500/20 text-rose-400">
            <XCircle className="w-3.5 h-3.5" />
            FAILED
          </span>
        );
      case "NEVER_RUN":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#27272a] border border-[#3f3f46] text-[#a1a1aa]">
            <Clock className="w-3.5 h-3.5" />
            NEVER RUN
          </span>
        );
      default:
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#27272a] border border-[#3f3f46] text-[#a1a1aa]">
            <Clock className="w-3.5 h-3.5" />
            IDLE
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500/20 border-t-indigo-500 animate-spin" />
        <p className="text-xs text-[#a1a1aa] font-semibold animate-pulse">Loading Crawler Monitoring Diagnostics...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-bold tracking-tight text-[#f4f4f5]" style={{ fontFamily: "var(--font-jakarta)" }}>
              Crawler Monitoring
            </h2>
            {getStatusBadge(crawlerStatus)}
          </div>
          <p className="text-xs text-[#a1a1aa] mt-1">Real-time job aggregation health, 8-hour schedule, daily usage limits, and provider stats.</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={fetchStats}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/80 transition-all text-[#e4e4e7]"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>

          <button
            onClick={() => setShowConfirmModal(true)}
            disabled={triggering || Boolean(testingSource) || crawlerStatus === "RUNNING"}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 border border-indigo-500/30 text-white shadow-md transition-all disabled:opacity-50 touch-auto"
          >
            <Play className={`w-3.5 h-3.5 ${triggering ? "animate-spin" : ""}`} />
            {triggering ? "Crawling Portals..." : "Run Crawl Now"}
          </button>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-md p-6 rounded-2xl border border-[#27272a] bg-[#18181b] space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-400">
              <AlertTriangle className="w-6 h-6 flex-shrink-0" />
              <h3 className="text-base font-bold text-white">Confirm Crawler Trigger</h3>
            </div>
            <p className="text-xs text-[#a1a1aa] leading-relaxed">
              Run crawler now? This action will consume external provider API credits (Apify, Bright Data, SerpAPI) and execute a multi-portal pass.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#27272a] hover:bg-[#3f3f46] text-[#e4e4e7] transition-all"
              >
                Cancel
              </button>
              <button
                onClick={executeRunCrawlNow}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md transition-all"
              >
                Run Crawl
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 8-Hour Schedule & Daily Limit Banner */}
      {schedule && (
        <div className="p-4 rounded-2xl border border-indigo-500/20 bg-indigo-500/5 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Automatic Runs Today</p>
            <p className="text-lg font-bold text-white tabular-nums mt-0.5">{schedule.automaticRunsToday} / {schedule.maxAutomaticRuns}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Manual Runs Today</p>
            <p className="text-lg font-bold text-indigo-300 tabular-nums mt-0.5">{schedule.manualRunsToday}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Remaining Auto Runs</p>
            <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">{schedule.remainingAutomaticRuns}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Next Scheduled Crawl</p>
            <p className="text-xs font-bold text-white mt-1">{schedule.nextScheduledCrawl ? new Date(schedule.nextScheduledCrawl).toLocaleString() : "Every 8 hours"}</p>
          </div>
        </div>
      )}

      {manualMessage && (
        <div className="p-3.5 rounded-xl border border-indigo-500/20 bg-indigo-500/5 text-xs text-indigo-300 font-medium flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span>{manualMessage}</span>
        </div>
      )}

      {/* Provider Cost Protection & Usage Summary */}
      {providerUsage && providerUsage.providers && (
        <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/40 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#27272a]/60 pb-3">
            <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> Provider Cost Protection & Resource Usage
            </h3>
            {providerUsage.costSavings && (
              <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/20">
                Prevented: {providerUsage.costSavings.duplicateRequestsPrevented} Duplicates • {providerUsage.costSavings.emptyPagesStopped} Empty Pages Stopped
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#27272a] text-[#71717a] text-[10px] uppercase font-bold tracking-wider">
                  <th className="py-2 px-3">Provider</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Attempts</th>
                  <th className="py-2 px-3 text-right">Success</th>
                  <th className="py-2 px-3 text-right">Failed</th>
                  <th className="py-2 px-3 text-right">Skipped</th>
                  <th className="py-2 px-3 text-right">Retries</th>
                  <th className="py-2 px-3 text-right">Jobs Fetched</th>
                  <th className="py-2 px-3">Diagnostics / Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272a]/50 text-[#e4e4e7]">
                {Object.values(providerUsage.providers).map((p: any) => (
                  <tr key={p.provider} className="hover:bg-[#18181b]/60 transition-colors">
                    <td className="py-2.5 px-3 font-bold">{p.provider}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase ${
                        p.status === "HEALTHY" ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                        p.status === "QUOTA_EXHAUSTED" ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                        p.status === "AUTH_ERROR" ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" :
                        "bg-[#27272a] text-[#a1a1aa] border border-[#3f3f46]"
                      }`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{p.attempts}</td>
                    <td className="py-2.5 px-3 text-right text-emerald-400 font-bold tabular-nums">{p.successes}</td>
                    <td className="py-2.5 px-3 text-right text-rose-400 tabular-nums">{p.failures}</td>
                    <td className="py-2.5 px-3 text-right text-amber-300 tabular-nums">{p.skipped}</td>
                    <td className="py-2.5 px-3 text-right text-[#a1a1aa] tabular-nums">{p.retries}</td>
                    <td className="py-2.5 px-3 text-right font-bold text-indigo-300 tabular-nums">{p.jobsFetched}</td>
                    <td className="py-2.5 px-3 text-[10px] text-[#a1a1aa]">
                      {p.lastErrorReason || (p.status === "HEALTHY" ? "Proxy operational" : "Active")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Provider Usage Statistics */}
      {providerStats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-4 space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Apify Actor Calls</p>
              {providerStats.apify.quotaStatus === "QUOTA_EXHAUSTED" && (
                <span className="px-2 py-0.5 rounded text-[9px] font-bold bg-amber-500/10 border border-amber-500/20 text-amber-400 uppercase">
                  Quota Exhausted
                </span>
              )}
            </div>
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-lg font-bold text-white">{providerStats.apify.requests} requests</span>
              <span className="text-xs text-[#a1a1aa]">{providerStats.apify.retries} retries • {providerStats.apify.failures} failed</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-4 space-y-1">
            <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider">Bright Data Proxy</p>
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-lg font-bold text-white">{providerStats.brightdata.requests} requests</span>
              <span className="text-xs text-[#a1a1aa]">{providerStats.brightdata.retries} retries • {providerStats.brightdata.failures} failed</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-4 space-y-1">
            <p className="text-[10px] font-bold text-purple-400 uppercase tracking-wider">SerpAPI Google Jobs</p>
            <div className="flex items-baseline justify-between pt-1">
              <span className="text-lg font-bold text-white">{providerStats.serpapi.requests} requests</span>
              <span className="text-xs text-[#a1a1aa]">{providerStats.serpapi.retries} retries • {providerStats.serpapi.failures} failed</span>
            </div>
          </div>
        </div>
      )}

      {/* Overview KPI Cards */}
      {overview && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
          <KPIBox title="Total Jobs in DB" value={overview.totalJobsInDb} icon={Database} color="text-indigo-400" />
          <KPIBox title="Active Jobs" value={overview.activeJobs} icon={ShieldCheck} color="text-emerald-400" />
          <KPIBox title="Inactive in DB" value={overview.totalInactiveInDb} icon={Clock} color="text-slate-400" />
          <KPIBox title="New Today" value={overview.newJobsToday} icon={Zap} color="text-blue-400" />
          <KPIBox title="Updated Today" value={overview.updatedJobsToday} icon={RotateCcw} color="text-purple-400" />
          <KPIBox title="Expired Today" value={overview.expiredJobsRemovedToday} icon={Layers} color="text-amber-400" />
          <KPIBox title="Duplicates Today" value={overview.duplicateJobsToday} icon={FileCheck} color="text-slate-400" />
          <KPIBox title="Failed Jobs" value={overview.failedJobs} icon={AlertTriangle} color="text-rose-400" />
        </div>
      )}

      {/* Last Crawl Diagnostics */}
      {lastCrawl && (
        <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/40 p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-[#27272a]/60 pb-3">
            <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
              <Server className="w-4 h-4 text-indigo-400" /> Last Crawl Summary
            </h3>
            <span className="text-xs text-[#a1a1aa] font-medium">
              Started: {new Date(lastCrawl.startedAt).toLocaleString()}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Duration</p>
              <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{(lastCrawl.durationMs / 1000).toFixed(1)}s</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Jobs Fetched</p>
              <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{lastCrawl.jobsFetched}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">New Jobs</p>
              <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">+{lastCrawl.newJobs}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Updated Jobs</p>
              <p className="text-lg font-bold text-purple-400 tabular-nums mt-0.5">{lastCrawl.updatedJobs}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Duplicates Skipped</p>
              <p className="text-lg font-bold text-[#a1a1aa] tabular-nums mt-0.5">{lastCrawl.duplicateJobs}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Sources Passed</p>
              <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">{lastCrawl.successfulSources} / {lastCrawl.successfulSources + lastCrawl.failedSources}</p>
            </div>
          </div>
        </div>
      )}

      {/* Source Health & Breakdown Table */}
      <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/30 overflow-hidden space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-400" /> Source Health & Diagnostics
          </h3>
          <p className="text-[10px] text-[#71717a]">Click &quot;Test&quot; to run an isolated diagnostic pass on any portal</p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#27272a] text-[#71717a] text-[10px] uppercase font-bold tracking-wider">
                <th className="py-2.5 px-3">Portal Source</th>
                <th className="py-2.5 px-3">Provider</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Last Attempted</th>
                <th className="py-2.5 px-3">Last Successful</th>
                <th className="py-2.5 px-3 text-right">Raw Jobs</th>
                <th className="py-2.5 px-3 text-right">New</th>
                <th className="py-2.5 px-3 text-right">Updated</th>
                <th className="py-2.5 px-3 text-right">Total DB Jobs</th>
                <th className="py-2.5 px-3 text-center">Diagnostic Test</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272a]/50 text-[#e4e4e7]">
              {sources.map((s) => (
                <tr key={s.source} className="hover:bg-[#18181b]/60 transition-colors">
                  <td className="py-3 px-3 font-bold capitalize">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-indigo-500" />
                      <div>
                        <span>{s.source}</span>
                        {s.statusReason && (
                          <p className="text-[10px] text-[#a1a1aa] font-normal mt-0.5">{s.statusReason}</p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#a1a1aa] font-medium">{s.provider}</td>
                  <td className="py-3 px-3">
                    {getStatusBadge(s.status)}
                  </td>
                  <td className="py-3 px-3 text-[#a1a1aa]">
                    {s.lastAttemptedAt ? new Date(s.lastAttemptedAt).toLocaleTimeString() : "Never"}
                  </td>
                  <td className="py-3 px-3 text-emerald-400">
                    {s.lastSuccessfulAt ? new Date(s.lastSuccessfulAt).toLocaleTimeString() : "Never"}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums font-bold">{s.rawJobs}</td>
                  <td className="py-3 px-3 text-right text-emerald-400 font-bold tabular-nums">+{s.newJobs}</td>
                  <td className="py-3 px-3 text-right text-purple-400 tabular-nums">{s.updatedJobs}</td>
                  <td className="py-3 px-3 text-right font-bold text-indigo-300 tabular-nums">{s.totalInDb}</td>
                  <td className="py-3 px-3 text-center">
                    <button
                      onClick={() => handleTestSource(s.source)}
                      disabled={Boolean(testingSource) || triggering || crawlerStatus === "RUNNING"}
                      className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-[#18181b] border border-[#27272a] hover:bg-indigo-600/20 hover:border-indigo-500/40 text-indigo-300 transition-all disabled:opacity-40"
                    >
                      {testingSource === s.source ? (
                        <span className="flex items-center gap-1">
                          <Terminal className="w-3 h-3 animate-spin" /> Testing...
                        </span>
                      ) : (
                        `Test ${s.source}`
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Priority Companies Monitoring Table */}
      <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/30 overflow-hidden space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" /> Priority Companies (First-Page Ranking #1 – #30)
          </h3>
          <span className="text-[10px] text-[#71717a] font-medium">30 Priority Global &amp; Indian Tech Employers</span>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto scrollbar-thin">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#18181b] z-10">
              <tr className="border-b border-[#27272a] text-[#71717a] text-[10px] uppercase font-bold tracking-wider">
                <th className="py-2.5 px-3">Rank</th>
                <th className="py-2.5 px-3">Company Name</th>
                <th className="py-2.5 px-3">Crawler / Provider</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Active DB Jobs</th>
                <th className="py-2.5 px-3 text-right">Total DB Jobs</th>
                <th className="py-2.5 px-3 text-right">Careers Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#27272a]/50 text-[#e4e4e7]">
              {priorityCompanies.map((pc) => (
                <tr key={pc.rank} className="hover:bg-[#18181b]/60 transition-colors">
                  <td className="py-2.5 px-3 font-bold text-amber-400 tabular-nums">#{pc.rank}</td>
                  <td className="py-2.5 px-3 font-bold text-[#f4f4f5]">{pc.companyName}</td>
                  <td className="py-2.5 px-3 text-[#a1a1aa] font-medium">{pc.crawlerProvider}</td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                      pc.status === "HEALTHY" ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                      pc.status === "NO_ACTIVE_JOBS" ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                      "bg-slate-500/10 text-slate-400 border border-slate-500/20"
                    }`}>
                      {pc.status === "HEALTHY" ? "HEALTHY" : pc.status === "NO_ACTIVE_JOBS" ? "NO ACTIVE JOBS" : "NO JOBS"}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-emerald-400 tabular-nums">{pc.activeJobsInDb}</td>
                  <td className="py-2.5 px-3 text-right font-bold text-indigo-300 tabular-nums">{pc.totalJobsInDb}</td>
                  <td className="py-2.5 px-3 text-right">
                    <a
                      href={pc.careersUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-indigo-400 hover:text-indigo-300 underline font-medium"
                    >
                      Careers Site &rarr;
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Error Log & Recent Runs Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Error Logs Table */}
        <div className="lg:col-span-6 rounded-2xl border border-[#27272a] bg-[#18181b]/30 p-5 space-y-3">
          <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400" /> Recent Crawler Error Logs
          </h3>

          <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1 scrollbar-thin">
            {errorLogs.length === 0 ? (
              <p className="text-xs text-[#71717a] py-8 text-center">No crawler errors recorded.</p>
            ) : (
              errorLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl border border-rose-500/10 bg-rose-500/5 space-y-1">
                  <div className="flex items-center justify-between text-xs font-bold text-[#f4f4f5]">
                    <span className="capitalize text-rose-400">{log.source}</span>
                    <span className="text-[10px] text-[#71717a] font-mono">{new Date(log.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-xs text-[#e4e4e7] leading-relaxed">{log.errorMessage}</p>
                  <div className="flex items-center gap-3 text-[9px] text-[#71717a] font-semibold pt-1">
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-300 uppercase">{log.errorCategory}</span>
                    <span>Retries: {log.retryCount}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Crawler Runs History */}
        <div className="lg:col-span-6 rounded-2xl border border-[#27272a] bg-[#18181b]/30 p-5 space-y-3">
          <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
            <Clock className="w-4 h-4 text-indigo-400" /> Recent Crawler Runs
          </h3>

          <div className="space-y-2 max-h-[320px] overflow-y-auto pr-1 scrollbar-thin">
            {recentRuns.map((run) => (
              <div key={run.id} className="p-3 rounded-xl border border-[#27272a] bg-[#18181b]/50 flex items-center justify-between text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#f4f4f5]">{new Date(run.startedAt).toLocaleTimeString()}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase ${
                      run.status === "SUCCESS" ? "bg-emerald-500/10 text-emerald-400" :
                      run.status === "PARTIAL_SUCCESS" ? "bg-amber-500/10 text-amber-400" : "bg-rose-500/10 text-rose-400"
                    }`}>
                      {run.status}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#71717a] mt-0.5">Trigger: {run.triggeredBy} • Duration: {(run.durationMs / 1000).toFixed(1)}s</p>
                </div>
                <div className="text-right text-[11px] tabular-nums space-x-2">
                  <span className="text-emerald-400 font-bold">+{run.newJobs} new</span>
                  <span className="text-[#a1a1aa]">{run.jobsFetched} fetched</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function KPIBox({ title, value, icon: Icon, color }: { title: string; value: number; icon: any; color: string }) {
  return (
    <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3.5 space-y-1">
      <div className="flex items-center justify-between">
        <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">{title}</p>
        <Icon className={`w-3.5 h-3.5 ${color}`} />
      </div>
      <p className="text-xl font-bold text-[#f4f4f5] tabular-nums">{value.toLocaleString()}</p>
    </div>
  );
}
