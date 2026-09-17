"use client";

import { useState, useEffect, useCallback, useRef } from "react";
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
  Terminal,
  Building2
} from "lucide-react";

interface OverviewMetrics {
  totalJobsInDb: number;
  activeJobs: number;
  newJobsToday: number;
  updatedJobsToday: number;
  expiredJobsRemoved: number;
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
  latestError?: string | null;
  latestErrorCategory?: string | null;
  retryCount?: number;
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
  maxAutomaticRuns: number;
  remainingAutomaticRuns: number;
  nextScheduledCrawl: string | null;
  manualRunsToday?: number;
}

interface ProviderMetric {
  requests: number;
  retries: number;
  failures: number;
}

interface ProviderStats {
  apify: ProviderMetric;
  brightdata: ProviderMetric;
  serpapi: ProviderMetric;
}

interface CheckpointItem {
  source: string;
  lastSuccessfulCrawlAt: string | null;
  lastAttemptedCrawlAt: string | null;
  lastRunStatus: string;
  lastError: string | null;
  newestPostingDate: string | null;
  oldestProcessedDate: string | null;
  jobsDiscovered: number;
  jobsNew: number;
  jobsUpdated: number;
  jobsSkippedKnown: number;
  duplicatesSkipped: number;
  jobsClosed: number;
  detailPagesFetched: number;
  detailPagesSkipped: number;
  providerRequests: number;
  lastRunDurationMs: number;
}

interface IdentityMetrics {
  withSourceJobKey: number;
  withCanonicalUrlKey: number;
  withFingerprint: number;
  activeDatelessJobs: number;
  activePostedInLast7Days: number;
}

interface CompanyCrawlerRun {
  id: string;
  status: string;
  triggeredBy: string;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number;
  totalSources: number;
  successfulSources: number;
  failedSources: number;
  jobsFetched: number;
  newJobs: number;
  updatedJobs: number;
  duplicateJobs: number;
  rejectedJobs: number;
  skippedKnownJobs: number;
  errorCount: number;
}

interface CompanyCrawlRow {
  company: string;
  atsType: string;
  priority: string;
  enabled: boolean;
  careerUrl: string;
  scope?: string;
  crawlStatus: string;
  lastSync: string | null;
  jobsFound: number;
  lastError: string | null;
  errorCategory: string | null;
  syncedThisRun?: boolean;
  runOutcome?: string | null;
  reconciledThisRun?: boolean | null;
  closedThisRun?: number;
}

interface CompanyCrawlerReport {
  isRunning: boolean;
  lockOwner: string | null;
  run: CompanyCrawlerRun | null;
  history: CompanyCrawlerRun[];
  companies: CompanyCrawlRow[];
  summary: {
    registryTotal: number;
    enabled: number;
    never_run: number;
    idle: number;
    success: number;
    failed: number;
    crawling: number;
    lastRunAt: string | null;
  };
}

export default function AdminCrawlerMonitoringPage() {
  const [crawlerStatus, setCrawlerStatus] = useState<string>("IDLE");
  const [schedule, setSchedule] = useState<ScheduleInfo | null>(null);
  const [overview, setOverview] = useState<OverviewMetrics | null>(null);
  const [providerStats, setProviderStats] = useState<ProviderStats | null>(null);
  const [lastCrawl, setLastCrawl] = useState<LastCrawlData | null>(null);
  const [sources, setSources] = useState<SourceBreakdownItem[]>([]);
  const [errorLogs, setErrorLogs] = useState<ErrorLogItem[]>([]);
  const [recentRuns, setRecentRuns] = useState<RunHistoryItem[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [identityMetrics, setIdentityMetrics] = useState<IdentityMetrics | null>(null);
  
  const [loading, setLoading] = useState(true);
  const [triggering, setTriggering] = useState(false);
  const [testingSource, setTestingSource] = useState<string | null>(null);
  const [manualMessage, setManualMessage] = useState<string | null>(null);

  const [companyCrawler, setCompanyCrawler] = useState<CompanyCrawlerReport | null>(null);
  const [companyTriggering, setCompanyTriggering] = useState(false);
  const [companyMessage, setCompanyMessage] = useState<string | null>(null);
  const [expandedCompany, setExpandedCompany] = useState<string | null>(null);

  const safeParseJson = async (res: Response) => {
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      console.error("[Admin Crawler] Received non-JSON response:", text.slice(0, 200));
      return { success: false, error: "Crawler request failed. The server returned an unexpected response." };
    }
  };

  // In-flight request guard: prevent overlapping fetches
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  const fetchStats = useCallback(async () => {
    // Skip if a request is already in flight
    if (inFlightRef.current) return;
    inFlightRef.current = true;

    // Cancel any previous pending request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/admin/crawler-stats", { signal: controller.signal });
      const json = await safeParseJson(res);

      if (json.success && json.data) {
        setCrawlerStatus(json.data.crawlerStatus || "IDLE");
        setSchedule(json.data.schedule || null);
        setOverview(json.data.overview || null);
        setProviderStats(json.data.providerStats || null);
        setLastCrawl(json.data.lastCrawl || null);
        setSources(json.data.sourceBreakdown || []);
        setErrorLogs(json.data.errorLogs || []);
        setRecentRuns(json.data.recentRuns || []);
        setCheckpoints(json.data.checkpoints || []);
        setIdentityMetrics(json.data.identityMetrics || null);
      }
    } catch (err: any) {
      // Ignore aborted requests
      if (err?.name === "AbortError") return;
      console.error("Failed to fetch crawler stats:", err);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
    return () => { abortRef.current?.abort(); };
  }, [fetchStats]);

  // ── Company Sites Crawler ──────────────────────────────────────────────
  const companyAbortRef = useRef<AbortController | null>(null);
  const companyInFlightRef = useRef(false);

  const fetchCompanyCrawler = useCallback(async () => {
    if (companyInFlightRef.current) return;
    companyInFlightRef.current = true;
    companyAbortRef.current?.abort();
    const controller = new AbortController();
    companyAbortRef.current = controller;
    try {
      const res = await fetch("/api/admin/company-crawler", { signal: controller.signal });
      const json = await safeParseJson(res);
      if (json.success && json.data) {
        setCompanyCrawler(json.data);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error("Failed to fetch company crawler report:", err);
    } finally {
      companyInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchCompanyCrawler();
    return () => { companyAbortRef.current?.abort(); };
  }, [fetchCompanyCrawler]);

  // Poll rapidly only while the companies crawl is running; idle polling is
  // wasteful and resurrected reports are fetched on button click.
  useEffect(() => {
    if (companyCrawler?.isRunning) {
      const timer = setInterval(() => {
        fetchCompanyCrawler();
      }, 5000);
      return () => clearInterval(timer);
    }
  }, [companyCrawler?.isRunning, fetchCompanyCrawler]);

  const handleRunCompanyCrawl = async () => {
    setCompanyTriggering(true);
    setCompanyMessage("Initiating Company Sites Crawler across all registered ATS career boards...");
    try {
      const res = await fetch("/api/admin/company-crawler", { method: "POST" });
      const json = await safeParseJson(res);

      if (json.success) {
        setCompanyMessage(json.message || "Company Sites Crawler started successfully.");
        await fetchCompanyCrawler();
      } else {
        if (res.status === 409 || json.status === "ALREADY_RUNNING") {
          setCompanyMessage(json.message || "A Company Sites Crawler run is already in progress.");
        } else {
          setCompanyMessage(json.error || "Company Sites Crawler request failed. Please check server logs.");
        }
      }
    } catch (err: any) {
      setCompanyMessage(err.message || "Execution error: Failed to trigger company sites crawl.");
    } finally {
      setCompanyTriggering(false);
    }
  };

  useEffect(() => {
    if (crawlerStatus === "RUNNING") {
      const timer = setInterval(() => {
        fetchStats();
      }, 15000);
      return () => clearInterval(timer);
    }
  }, [crawlerStatus, fetchStats]);

  const handleRunCrawlNow = async () => {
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
        } else {
          setManualMessage(json.error || "Crawler request failed. Please check server logs.");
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
      case "PARTIAL":
      case "PARTIAL_SUCCESS":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            PARTIAL
          </span>
        );
      case "DEGRADED":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-orange-500/10 border border-orange-500/20 text-orange-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            DEGRADED
          </span>
        );
      case "FAILED":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/10 border border-rose-500/20 text-rose-400">
            <XCircle className="w-3.5 h-3.5" />
            FAILED
          </span>
        );
      case "SKIPPED":
        return (
          <span className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/10 border border-amber-500/20 text-amber-400">
            <Clock className="w-3.5 h-3.5" />
            SKIPPED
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
            onClick={handleRunCrawlNow}
            disabled={triggering || Boolean(testingSource) || crawlerStatus === "RUNNING"}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 border border-indigo-500/30 text-white shadow-md transition-all disabled:opacity-50 touch-auto"
          >
            <Play className={`w-3.5 h-3.5 ${triggering ? "animate-spin" : ""}`} />
            {triggering ? "Crawling Portals..." : "Run Crawl Now"}
          </button>
        </div>
      </div>

      {/* 8-Hour Schedule & Daily Limit Banner */}
      {schedule && (
        <div className="p-4 rounded-2xl border border-indigo-500/20 bg-indigo-500/5 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Automatic Runs Today</p>
            <p className="text-lg font-bold text-white tabular-nums mt-0.5">{schedule.automaticRunsToday} / {schedule.maxAutomaticRuns}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Manual Runs Today</p>
            <p className="text-lg font-bold text-white tabular-nums mt-0.5">{schedule.manualRunsToday ?? 0}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Remaining Runs</p>
            <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">{schedule.remainingAutomaticRuns}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-indigo-300 uppercase tracking-wider">Next Portal Crawl (Asia/Kolkata)</p>
            <p className="text-xs font-bold text-white mt-1">{schedule.nextScheduledCrawl ? new Date(schedule.nextScheduledCrawl).toLocaleString() : "Every 8 hours"} <span className="text-[9px] text-[#a1a1aa] block">(Source: GitHub Actions)</span></p>
          </div>
        </div>
      )}

      {manualMessage && (
        <div className="p-3.5 rounded-xl border border-indigo-500/20 bg-indigo-500/5 text-xs text-indigo-300 font-medium flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span>{manualMessage}</span>
        </div>
      )}

      {/* Company Sites Crawler */}
      <div className="rounded-2xl border border-purple-500/20 bg-purple-500/5 p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-purple-500/10 pb-4">
          <div>
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-[#f4f4f5] flex items-center gap-2" style={{ fontFamily: "var(--font-jakarta)" }}>
                <Building2 className="w-4 h-4 text-purple-400" /> Company Sites Crawler
              </h3>
              {companyCrawler?.run ? getStatusBadge(companyCrawler.run.status) : getStatusBadge("IDLE")}
            </div>
            <p className="text-[11px] text-[#a1a1aa] mt-1">
              Fetches live openings from {companyCrawler?.summary?.registryTotal ?? 0} registered ATS career boards. Shares the 8-hour scheduler & lock — never runs two crawls at once.
            </p>
          </div>
          <button
            onClick={handleRunCompanyCrawl}
            disabled={companyTriggering || Boolean(companyCrawler?.isRunning)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 border border-purple-500/30 text-white shadow-md transition-all disabled:opacity-50"
          >
            <Play className={`w-3.5 h-3.5 ${companyTriggering ? "animate-spin" : ""}`} />
            {companyTriggering ? "Starting..." : companyCrawler?.isRunning ? "Crawl In Progress..." : "Run Company Sites Crawler"}
          </button>
        </div>

        {companyMessage && (
          <div className="p-3.5 rounded-xl border border-purple-500/20 bg-purple-500/10 text-xs text-purple-200 font-medium">
            {companyMessage}
          </div>
        )}

        {companyCrawler && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Companies Configured</p>
                <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{companyCrawler.summary.enabled} <span className="text-[10px] text-[#71717a] font-normal">/ {companyCrawler.summary.registryTotal}</span></p>
              </div>
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Boards OK</p>
                <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">{companyCrawler.summary.success} <span className="text-[10px] text-[#71717a] font-normal">+ {companyCrawler.summary.idle} idle</span></p>
              </div>
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Empty (0 jobs)</p>
                <p className="text-lg font-bold text-amber-400 tabular-nums mt-0.5">{companyCrawler.summary.never_run + companyCrawler.summary.crawling}</p>
              </div>
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Failed Boards</p>
                <p className="text-lg font-bold text-rose-400 tabular-nums mt-0.5">{companyCrawler.summary.failed}</p>
              </div>
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Latest Fetched</p>
                <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{companyCrawler.run?.jobsFetched ?? 0}</p>
              </div>
              <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-3">
                <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Latest New Jobs</p>
                <p className="text-lg font-bold text-blue-400 tabular-nums mt-0.5">+{companyCrawler.run?.newJobs ?? 0}</p>
              </div>
            </div>

            {companyCrawler.run && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] text-[#a1a1aa] bg-[#18181b]/40 rounded-xl border border-[#27272a] p-3">
                <div>
                  <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Started</p>
                  <p className="text-[#e4e4e7] font-semibold mt-0.5">{new Date(companyCrawler.run.startedAt).toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Finished</p>
                  <p className="text-[#e4e4e7] font-semibold mt-0.5">{companyCrawler.run.finishedAt ? new Date(companyCrawler.run.finishedAt).toLocaleString() : "—"}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Duration / Trigger</p>
                  <p className="text-[#e4e4e7] font-semibold mt-0.5">{(companyCrawler.run.durationMs / 1000).toFixed(1)}s • {companyCrawler.run.triggeredBy.replace("COMPANY_CAREER_", "")}</p>
                </div>
                <div>
                  <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider">Sources Passed</p>
                  <p className="text-emerald-400 font-semibold mt-0.5">{companyCrawler.run.successfulSources} / {companyCrawler.run.totalSources} <span className="text-rose-400">({companyCrawler.run.failedSources} failed)</span></p>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#27272a] text-[#71717a] text-[10px] uppercase font-bold tracking-wider">
                    <th className="py-2 px-3">Company</th>
                    <th className="py-2 px-3">ATS</th>
                    <th className="py-2 px-3">Priority</th>
                    <th className="py-2 px-3">Status</th>
                    <th className="py-2 px-3">Last Sync</th>
                    <th className="py-2 px-3 text-right">Jobs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#27272a]/50 text-[#e4e4e7]">
                  {companyCrawler.companies.map((c) => (
                    <CompanyRow
                      key={c.company}
                      row={c}
                      expanded={expandedCompany === c.company}
                      runStartedAt={companyCrawler.run?.startedAt ?? null}
                      onToggle={() => setExpandedCompany(expandedCompany === c.company ? null : c.company)}
                    />
                  ))}
                </tbody>
              </table>
              <p className="text-[10px] text-[#71717a] mt-2">Click a row to view failure details &amp; error category. Rows synced during the latest run are marked with a dot.</p>
            </div>
          </>
        )}
      </div>

      {/* Provider Usage Statistics */}
      {providerStats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-[#27272a] bg-[#18181b]/40 p-4 space-y-1">
            <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Apify Actor Calls</p>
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
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
          <KPIBox title="Total Jobs in DB" value={overview.totalJobsInDb} icon={Database} color="text-indigo-400" />
          <KPIBox title="Active Jobs" value={overview.activeJobs} icon={ShieldCheck} color="text-emerald-400" />
          <KPIBox title="New Today" value={overview.newJobsToday} icon={Zap} color="text-blue-400" />
          <KPIBox title="Updated Today" value={overview.updatedJobsToday} icon={RotateCcw} color="text-purple-400" />
          <KPIBox title="Expired Removed" value={overview.expiredJobsRemoved} icon={Layers} color="text-amber-400" />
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
                        {(s.status === "FAILED" || s.status === "DEGRADED") && s.latestError && (
                          <p className="text-[10px] text-rose-400/80 font-normal mt-0.5 max-w-[200px] truncate" title={s.latestError}>
                            {s.latestErrorCategory && <span className="font-semibold">[{s.latestErrorCategory}] </span>}
                            {s.latestError}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#a1a1aa] font-medium">
                    <div>{s.provider}</div>
                    {typeof s.retryCount === "number" && s.retryCount > 0 && (
                      <div className="text-[10px] text-amber-400/80 mt-0.5">{s.retryCount} retries</div>
                    )}
                  </td>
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

      {/* Identity & Date-Quality Metrics */}
      {identityMetrics && (
        <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/30 p-5 space-y-3">
          <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Identity &amp; Posting-Date Quality (live DB state)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl bg-[#18181b]/60 border border-[#27272a] p-3">
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">LEVEL-1 Source ID</p>
              <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{identityMetrics.withSourceJobKey.toLocaleString()}</p>
            </div>
            <div className="rounded-xl bg-[#18181b]/60 border border-[#27272a] p-3">
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">LEVEL-2 Canonical URL</p>
              <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{identityMetrics.withCanonicalUrlKey.toLocaleString()}</p>
            </div>
            <div className="rounded-xl bg-[#18181b]/60 border border-[#27272a] p-3">
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">LEVEL-3 Fingerprint</p>
              <p className="text-lg font-bold text-[#f4f4f5] tabular-nums mt-0.5">{identityMetrics.withFingerprint.toLocaleString()}</p>
            </div>
            <div className="rounded-xl bg-[#18181b]/60 border border-[#27272a] p-3">
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Active Dateless Jobs</p>
              <p className="text-lg font-bold text-amber-400 tabular-nums mt-0.5">{identityMetrics.activeDatelessJobs.toLocaleString()}</p>
            </div>
            <div className="rounded-xl bg-[#18181b]/60 border border-[#27272a] p-3">
              <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider">Active Posted &lt; 7d</p>
              <p className="text-lg font-bold text-emerald-400 tabular-nums mt-0.5">{identityMetrics.activePostedInLast7Days.toLocaleString()}</p>
            </div>
          </div>
        </div>
      )}

      {/* Per-Provider Crawler Checkpoints (incremental watermark) */}
      {checkpoints.length > 0 && (
        <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/30 overflow-hidden space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-[#f4f4f5] uppercase tracking-wider flex items-center gap-2">
              <Database className="w-4 h-4 text-indigo-400" /> Crawler Checkpoints (incremental state)
            </h3>
            <p className="text-[10px] text-[#71717a]">Newest/oldest posting dates, skipped-known counts, and crawl window per source</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#27272a] text-[#71717a] text-[10px] uppercase font-bold tracking-wider">
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Last Success</th>
                  <th className="py-2.5 px-3 text-right">New</th>
                  <th className="py-2.5 px-3 text-right">Updated</th>
                  <th className="py-2.5 px-3 text-right">Known-skipped</th>
                  <th className="py-2.5 px-3 text-right">Dups</th>
                  <th className="py-2.5 px-3 text-right">Closed</th>
                  <th className="py-2.5 px-3 text-right">Requests</th>
                  <th className="py-2.5 px-3">Newest Posted</th>
                  <th className="py-2.5 px-3">Oldest Processed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#27272a]/50 text-[#e4e4e7]">
                {checkpoints.map((c) => (
                  <tr key={c.source} className="hover:bg-[#18181b]/60 transition-colors">
                    <td className="py-3 px-3 font-bold capitalize">{c.source}</td>
                    <td className="py-3 px-3">{getStatusBadge(c.lastRunStatus)}</td>
                    <td className="py-3 px-3 text-[#a1a1aa]">{c.lastSuccessfulCrawlAt ? new Date(c.lastSuccessfulCrawlAt).toLocaleString() : "Never"}</td>
                    <td className="py-3 px-3 text-right text-emerald-400 font-bold tabular-nums">+{c.jobsNew}</td>
                    <td className="py-3 px-3 text-right text-purple-400 tabular-nums">{c.jobsUpdated}</td>
                    <td className="py-3 px-3 text-right text-[#a1a1aa] tabular-nums">{c.jobsSkippedKnown}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{c.duplicatesSkipped}</td>
                    <td className="py-3 px-3 text-right text-rose-400 tabular-nums">{c.jobsClosed}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{c.providerRequests}</td>
                    <td className="py-3 px-3 text-[#a1a1aa]">{c.newestPostingDate ? new Date(c.newestPostingDate).toLocaleDateString() : "—"}</td>
                    <td className="py-3 px-3 text-[#a1a1aa]">{c.oldestProcessedDate ? new Date(c.oldestProcessedDate).toLocaleDateString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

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

function CompanyRow({
  row,
  expanded,
  runStartedAt,
  onToggle,
}: {
  row: CompanyCrawlRow;
  expanded: boolean;
  runStartedAt: string | null;
  onToggle: () => void;
}) {
  const touched =
    row.syncedThisRun ??
    Boolean(runStartedAt && row.lastSync && new Date(row.lastSync).getTime() >= new Date(runStartedAt).getTime());

  const statusBadge = () => {
    const base = "flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase";
    switch (row.crawlStatus) {
      case "success":
        return <span className={`${base} bg-emerald-500/10 border border-emerald-500/20 text-emerald-400`}><CheckCircle2 className="w-3 h-3" /> Success</span>;
      case "failed":
        return <span className={`${base} bg-rose-500/10 border border-rose-500/20 text-rose-400`}><XCircle className="w-3 h-3" /> Failed</span>;
      case "idle":
        return <span className={`${base} bg-[#27272a] border border-[#3f3f46] text-[#a1a1aa]`}><CheckCircle2 className="w-3 h-3" /> Idle</span>;
      case "crawling":
        return <span className={`${base} bg-blue-500/10 border border-blue-500/20 text-blue-400`}><span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping" /> Crawling</span>;
      default:
        return <span className={`${base} bg-[#27272a] border border-[#3f3f46] text-[#a1a1aa]`}><Clock className="w-3 h-3" /> Never Run</span>;
    }
  };

  return (
    <>
      <tr onClick={onToggle} className="hover:bg-[#18181b]/60 transition-colors cursor-pointer">
        <td className="py-2.5 px-3">
          <div className="flex items-center gap-2">
            {touched && <span className="w-1.5 h-1.5 rounded-full bg-purple-400" title="Synced in latest run" />}
            <span className="font-bold text-[#f4f4f5]">{row.company}</span>
          </div>
        </td>
        <td className="py-2.5 px-3 text-[#a1a1aa] capitalize">{row.atsType}</td>
        <td className="py-2.5 px-3 text-[#a1a1aa]">{row.priority}</td>
        <td className="py-2.5 px-3">{statusBadge()}</td>
        <td className="py-2.5 px-3 text-[#a1a1aa]">
          {row.lastSync ? new Date(row.lastSync).toLocaleString() : "Never"}
        </td>
        <td className="py-2.5 px-3 text-right font-bold tabular-nums">{row.jobsFound}</td>
      </tr>
      {expanded && (
        <tr className="bg-[#18181b]/40">
          <td colSpan={6} className="py-2.5 px-3">
            <div className="text-[11px] text-[#a1a1aa] space-y-1">
              <p>
                <span className="font-semibold text-[#71717a]">Board: </span>
                <span className="break-all">{row.careerUrl}</span>
              </p>
              {row.lastError ? (
                <p className="text-rose-400/90">
                  <span className="font-semibold text-rose-400">Error [{row.errorCategory || "UNKNOWN"}]: </span>
                  <span className="break-all">{row.lastError}</span>
                </p>
              ) : (
                <p className="text-emerald-400/80">No recorded errors. Board reachable (last sync {row.lastSync ? new Date(row.lastSync).toLocaleString() : "never"}).</p>
              )}
              <p>
                <span className="font-semibold text-[#71717a]">This run: </span>
                <span className="text-[#d4d4d8]">
                  {row.runOutcome === "success"
                    ? `board fetched${row.jobsFound ? ` (${row.jobsFound} jobs stored)` : ""}`
                    : row.runOutcome === "empty"
                    ? "board reachable, 0 jobs"
                    : row.runOutcome === "failed"
                    ? "fetch failed"
                    : row.runOutcome === "backoff_skipped"
                    ? "skipped (in backoff)"
                    : "no run-scoped data for the displayed run"}
                </span>
                {" · "}
                <span className="font-semibold text-[#71717a]">Reconcile: </span>
                <span className="text-[#d4d4d8]">
                  {row.reconciledThisRun === true
                    ? `reconciled${row.closedThisRun ? ` (${row.closedThisRun} closed)` : ""}`
                    : row.reconciledThisRun === false
                    ? "skipped (board not verified this run — jobs never deactivated)"
                    : "not applicable"}
                </span>
              </p>
              <p className="text-[10px] text-[#52525b]">
                Current state (last sync, jobs, status, error) is stored per company; the
                run-scoped outcome above reflects the live/most recent run only.
              </p>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
