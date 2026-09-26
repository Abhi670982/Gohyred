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
  Activity,
  Terminal,
  Building2,
  Globe,
  FileText,
  Search,
  Calendar,
  ChevronDown,
  ChevronUp,
  Pencil,
  Save,
  X,
  Loader2,
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────

interface OrchestratorStatus {
  schedule: { label: string; cronUtc: string; nextRunUtc: string };
  activeRun: { id: string; startedAt: string; triggeredBy: string } | null;
  lastRun: {
    id: string;
    startedAt: string;
    finishedAt: string | null;
    durationMs: number;
    status: string;
    triggeredBy: string;
    jobsFetched: number;
    newJobs: number;
    updatedJobs: number;
    profileId: string | null;
    pipelines: PipelineOutcomeView[];
  } | null;
  recentRuns: Array<{
    id: string;
    startedAt: string;
    finishedAt: string | null;
    durationMs: number;
    status: string;
    triggeredBy: string;
    jobsFetched: number;
    newJobs: number;
    updatedJobs: number;
    profileId: string | null;
    pipelines: PipelineOutcomeView[];
  }>;
  profiles: Array<{
    id: string;
    name: string;
    keywords: string[];
    location: string;
    enabled: boolean;
    isCurrent: boolean;
    isNext: boolean;
  }>;
  currentProfile: { id: string; name: string; dayKey: string } | null;
  nextProfile: { id: string; name: string } | null;
  pipelines: string[];
  todayDayKey: string;
}

interface PipelineOutcomeView {
  pipeline: string;
  status: string;
  runAt: string;
  durationMs: number;
  jobsFound: number;
  jobsInserted: number;
  jobsUpdated: number;
  failures: number;
  profileId: string | null;
  error: string | null;
}

interface ProfileDraft {
  id: string;
  name: string;
  keywords: string;
  location: string;
  enabled: boolean;
  isNew?: boolean;
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function AdminCrawlerMonitoringPage() {
  const [status, setStatus] = useState<OrchestratorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  // Manual run panel
  const [manualPipeline, setManualPipeline] = useState<string>("jobspy");
  const [manualKeyword, setManualKeyword] = useState("");
  const [manualLocation, setManualLocation] = useState("");
  const [manualSources, setManualSources] = useState("");
  const [manualRunning, setManualRunning] = useState(false);

  // Profile management
  const [profilesEditing, setProfilesEditing] = useState(false);
  const [profileDrafts, setProfileDrafts] = useState<ProfileDraft[]>([]);
  const [savingProfiles, setSavingProfiles] = useState(false);

  // History expansion
  const [expandedRun, setExpandedRun] = useState<string | null>(null);

  // Legacy detailed diagnostics (collapsed by default)
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);

  const fetchStatus = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch("/api/admin/crawler-orchestrator", { signal: controller.signal });
      const json = await res.json().catch(() => null);
      if (json?.success && json.data) {
        setStatus(json.data);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error("Failed to fetch orchestrator status:", err);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    return () => { abortRef.current?.abort(); };
  }, [fetchStatus]);

  // Poll only while a run is active (5s), otherwise refresh every 60s.
  useEffect(() => {
    const active = Boolean(status?.activeRun);
    const timer = setInterval(fetchStatus, active ? 5000 : 60000);
    return () => clearInterval(timer);
  }, [status?.activeRun, fetchStatus]);

  const handleManualRun = async () => {
    setManualRunning(true);
    setMessage(`Starting manual ${manualPipeline} run...`);
    try {
      const res = await fetch("/api/admin/crawler-orchestrator", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pipeline: manualPipeline,
          keyword: manualKeyword || undefined,
          location: manualLocation || undefined,
          sources: manualSources || undefined,
        }),
      });
      const json = await res.json().catch(() => null);
      if (json?.success) {
        setMessage(`Manual ${manualPipeline} run started (run ${json.runId}).`);
        await fetchStatus();
      } else if (res.status === 409) {
        setMessage(json?.message || json?.error || "A crawler run is already in progress.");
      } else {
        setMessage(json?.error || "Manual run failed to start. Check server logs.");
      }
    } catch (err: any) {
      setMessage(err.message || "Failed to trigger manual run.");
    } finally {
      setManualRunning(false);
    }
  };

  const startEditingProfiles = () => {
    if (!status) return;
    setProfileDrafts(
      status.profiles.map((p) => ({
        id: p.id,
        name: p.name,
        keywords: p.keywords.join(", "),
        location: p.location,
        enabled: p.enabled,
      }))
    );
    setProfilesEditing(true);
  };

  const handleSaveProfiles = async () => {
    setSavingProfiles(true);
    try {
      const profiles = profileDrafts
        .filter((d) => d.id.trim() && d.name.trim())
        .map((d) => ({
          id: d.id.trim(),
          name: d.name.trim(),
          keywords: d.keywords.split(",").map((k) => k.trim()).filter(Boolean),
          location: d.location.trim() || "India",
          enabled: d.enabled,
        }));
      const res = await fetch("/api/admin/crawler-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profiles }),
      });
      const json = await res.json().catch(() => null);
      if (json?.success) {
        setMessage(`Profiles saved (${json.data.saved} profiles). Current profile today: ${json.data.currentProfile ?? "—"}.`);
        setProfilesEditing(false);
        await fetchStatus();
      } else {
        setMessage(json?.error || "Failed to save profiles.");
      }
    } catch (err: any) {
      setMessage(err.message || "Failed to save profiles.");
    } finally {
      setSavingProfiles(false);
    }
  };

  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  const fmtDur = (ms: number) => (ms >= 60000 ? `${Math.round(ms / 60000)}m` : `${Math.round(ms / 1000)}s`);
  const profileLabel = (id: string) =>
    status?.profiles.find((p) => p.id === id)?.name ?? (id === "manual-run" ? "Manual" : id);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <div className="w-8 h-8 rounded-full border-2 border-indigo-500/20 border-t-indigo-500 animate-spin" />
        <p className="text-xs text-[#a1a1aa] font-semibold animate-pulse">Loading Crawler Orchestrator...</p>
      </div>
    );
  }

  const overallStatus = status?.activeRun
    ? "RUNNING"
    : status?.lastRun
      ? status.lastRun.status
      : "IDLE";

  const PIPELINE_META: Record<string, { label: string; icon: any; accent: string }> = {
    "company-careers": { label: "Company Careers", icon: Building2, accent: "text-purple-400" },
    "job-portals": { label: "Job Portals", icon: Globe, accent: "text-indigo-400" },
    "jobspy": { label: "JobSpy", icon: Search, accent: "text-emerald-400" },
    "playwright": { label: "Playwright", icon: FileText, accent: "text-amber-400" },
  };

  return (
    <div className="space-y-6 animate-fade-in max-w-6xl">
      {/* ── Header + top status ─────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-bold tracking-tight text-[#f4f4f5]" style={{ fontFamily: "var(--font-jakarta)" }}>
              Crawler Monitoring
            </h2>
            {statusBadge(overallStatus)}
          </div>
          <p className="text-xs text-[#a1a1aa] mt-1">
            Unified orchestrator · {status?.schedule.label} ({status?.schedule.cronUtc} UTC)
          </p>
        </div>
        <button
          onClick={fetchStatus}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/80 transition-all text-[#e4e4e7] self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </button>
      </div>

      {/* ── Top status strip ─────────────────────────────────────────────── */}
      <div className="p-4 rounded-2xl border border-[#27272a] bg-[#111113] grid grid-cols-2 md:grid-cols-5 gap-4 text-xs">
        <StatBlock label="Next scheduled run" value={fmt(status?.schedule.nextRunUtc ?? null)} />
        <StatBlock
          label="Current profile"
          value={status?.currentProfile?.name ?? "—"}
          sub={status?.currentProfile ? `day ${status.currentProfile.dayKey}` : undefined}
        />
        <StatBlock label="Next profile" value={status?.nextProfile?.name ?? "—"} />
        <StatBlock
          label="Last completed run"
          value={status?.lastRun ? fmt(status.lastRun.startedAt) : "—"}
          sub={status?.lastRun ? `${status.lastRun.status} · ${fmtDur(status.lastRun.durationMs)}` : undefined}
        />
        <StatBlock
          label="Active run"
          value={status?.activeRun ? `since ${fmt(status.activeRun.startedAt)}` : "None"}
          pulse={Boolean(status?.activeRun)}
        />
      </div>

      {message && (
        <div className="p-3.5 rounded-xl border border-indigo-500/20 bg-indigo-500/5 text-xs text-indigo-300 font-medium flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-400 flex-shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {/* ── Pipeline cards ───────────────────────────────────────────────── */}
      <div>
        <h3 className="text-sm font-bold text-[#f4f4f5] mb-3" style={{ fontFamily: "var(--font-jakarta)" }}>Pipelines</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {status?.pipelines.map((p) => {
            const meta = PIPELINE_META[p] ?? { label: p, icon: Server, accent: "text-zinc-400" };
            const Icon = meta.icon;
            // Per-pipeline last outcome persisted by the orchestrator; falls
            // back to run-level aggregates for runs recorded earlier.
            const run = status?.lastRun ?? null;
            const pl = run?.pipelines?.find((pp) => pp.pipeline === p) ?? null;
            const cardStatus = pl?.status ?? (run ? run.status : "NEVER_RUN");
            return (
              <div key={p} className="rounded-2xl border border-[#27272a] bg-[#111113] p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 ${meta.accent}`} />
                    <span className="text-xs font-bold text-[#f4f4f5]">{meta.label}</span>
                  </div>
                  {statusBadge(cardStatus)}
                </div>
                <div className="text-[11px] text-[#a1a1aa] space-y-1 flex-1">
                  <p>Last run: <span className="text-[#e4e4e7]">{pl ? fmt(pl.runAt) : run ? fmt(run.startedAt) : "never"}</span></p>
                  <p>Jobs: <span className="text-[#e4e4e7] tabular-nums">{pl ? pl.jobsFound : run?.jobsFetched ?? 0}</span> · New: <span className="text-emerald-400 tabular-nums">+{pl ? pl.jobsInserted : run?.newJobs ?? 0}</span> · Updated: <span className="text-sky-400 tabular-nums">+{pl?.jobsUpdated ?? 0}</span></p>
                  <p>Duration: <span className="text-[#e4e4e7]">{(pl ?? run) ? fmtDur((pl?.durationMs ?? run?.durationMs) || 0) : "—"}</span></p>
                  {pl?.error && <p className="text-rose-400/80 break-words" title={pl.error}>{pl.error.slice(0, 90)}</p>}
                </div>
                <button
                  onClick={() => { setManualPipeline(p); document.getElementById("manual-run-panel")?.scrollIntoView({ behavior: "smooth" }); }}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/80 transition-all text-[#e4e4e7]"
                >
                  <Play className="w-3 h-3" /> Run
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* ── Manual run panel ─────────────────────────────────────────────── */}
      <div id="manual-run-panel" className="rounded-2xl border border-[#27272a] bg-[#111113] p-4">
        <h3 className="text-sm font-bold text-[#f4f4f5] mb-3 flex items-center gap-2" style={{ fontFamily: "var(--font-jakarta)" }}>
          <Terminal className="w-4 h-4 text-indigo-400" /> Manual Run
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <label className="text-[11px] font-semibold text-[#a1a1aa] space-y-1">
            Pipeline
            <select
              value={manualPipeline}
              onChange={(e) => setManualPipeline(e.target.value)}
              className="w-full bg-[#18181b] border border-[#27272a] rounded-lg px-3 py-2 text-xs text-[#e4e4e7] outline-none focus:border-indigo-500/50"
            >
              <option value="company-careers">Company Careers</option>
              <option value="job-portals">Job Portals</option>
              <option value="jobspy">JobSpy</option>
              <option value="playwright">Playwright</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-[#a1a1aa] space-y-1">
            Keyword
            <input
              value={manualKeyword}
              onChange={(e) => setManualKeyword(e.target.value)}
              placeholder={manualPipeline === "company-careers" ? "existing config" : "Software Engineer"}
              disabled={manualPipeline === "company-careers"}
              className="w-full bg-[#18181b] border border-[#27272a] rounded-lg px-3 py-2 text-xs text-[#e4e4e7] outline-none focus:border-indigo-500/50 disabled:opacity-40"
            />
          </label>
          <label className="text-[11px] font-semibold text-[#a1a1aa] space-y-1">
            Location
            <input
              value={manualLocation}
              onChange={(e) => setManualLocation(e.target.value)}
              placeholder="India"
              disabled={manualPipeline === "company-careers"}
              className="w-full bg-[#18181b] border border-[#27272a] rounded-lg px-3 py-2 text-xs text-[#e4e4e7] outline-none focus:border-indigo-500/50 disabled:opacity-40"
            />
          </label>
          <label className="text-[11px] font-semibold text-[#a1a1aa] space-y-1">
            Sources <span className="text-[#52525b]">(optional)</span>
            <input
              value={manualSources}
              onChange={(e) => setManualSources(e.target.value)}
              placeholder={manualPipeline === "playwright" ? "naukri,foundit" : "indeed,linkedin"}
              disabled={manualPipeline === "company-careers"}
              className="w-full bg-[#18181b] border border-[#27272a] rounded-lg px-3 py-2 text-xs text-[#e4e4e7] outline-none focus:border-indigo-500/50 disabled:opacity-40"
            />
          </label>
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[10px] text-[#52525b]">
            Company Careers uses the existing company selection/configuration. Manual runs share the same lock &amp; telemetry as scheduled runs.
          </p>
          <button
            onClick={handleManualRun}
            disabled={manualRunning || Boolean(status?.activeRun)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 border border-indigo-500/30 text-white shadow-md transition-all disabled:opacity-50 flex-shrink-0"
          >
            {manualRunning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run
          </button>
        </div>
      </div>

      {/* ── Profile management ───────────────────────────────────────────── */}
      <div className="rounded-2xl border border-[#27272a] bg-[#111113] p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-[#f4f4f5] flex items-center gap-2" style={{ fontFamily: "var(--font-jakarta)" }}>
            <Calendar className="w-4 h-4 text-indigo-400" /> Daily Profiles
            <span className="text-[10px] font-semibold text-[#52525b]">one per day · rotates daily · retries never advance it</span>
          </h3>
          {profilesEditing ? (
            <div className="flex items-center gap-2">
              <button
                onClick={handleSaveProfiles}
                disabled={savingProfiles}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-all disabled:opacity-50"
              >
                {savingProfiles ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />} Save
              </button>
              <button
                onClick={() => setProfilesEditing(false)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#18181b] border border-[#27272a] text-[#e4e4e7] hover:bg-[#27272a]/80"
              >
                <X className="w-3 h-3" /> Cancel
              </button>
            </div>
          ) : (
            <button
              onClick={startEditingProfiles}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-[#18181b] border border-[#27272a] text-[#e4e4e7] hover:bg-[#27272a]/80"
            >
              <Pencil className="w-3 h-3" /> Edit profiles
            </button>
          )}
        </div>

        {!profilesEditing ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {status?.profiles.map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-3 space-y-1.5 ${
                  p.isCurrent
                    ? "border-indigo-500/40 bg-indigo-500/5"
                    : p.enabled
                      ? "border-[#27272a] bg-[#18181b]/40"
                      : "border-[#27272a] bg-[#18181b]/20 opacity-50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#f4f4f5] truncate">{p.name}</span>
                  {!p.enabled && <span className="text-[9px] font-bold text-[#71717a] uppercase">off</span>}
                </div>
                <p className="text-[10px] text-[#a1a1aa] truncate">{p.keywords.join(", ")}</p>
                <p className="text-[10px] text-[#a1a1aa]">{p.location}</p>
                {p.isCurrent && <span className="inline-block text-[9px] font-bold text-indigo-300 uppercase tracking-wider">● Active today</span>}
                {p.isNext && <span className="inline-block text-[9px] font-bold text-emerald-400/80 uppercase tracking-wider">Next in rotation</span>}
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {profileDrafts.map((d, i) => (
              <div key={d.id} className="grid grid-cols-12 gap-2 items-center">
                <input
                  value={d.name}
                  onChange={(e) => setProfileDrafts((prev) => prev.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  placeholder="Profile name"
                  className="col-span-3 bg-[#18181b] border border-[#27272a] rounded-lg px-2.5 py-1.5 text-[11px] text-[#e4e4e7] outline-none focus:border-indigo-500/50"
                />
                <input
                  value={d.keywords}
                  onChange={(e) => setProfileDrafts((prev) => prev.map((x, j) => (j === i ? { ...x, keywords: e.target.value } : x)))}
                  placeholder="Keywords (comma separated)"
                  className="col-span-4 bg-[#18181b] border border-[#27272a] rounded-lg px-2.5 py-1.5 text-[11px] text-[#e4e4e7] outline-none focus:border-indigo-500/50"
                />
                <input
                  value={d.location}
                  onChange={(e) => setProfileDrafts((prev) => prev.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))}
                  placeholder="Location"
                  className="col-span-2 bg-[#18181b] border border-[#27272a] rounded-lg px-2.5 py-1.5 text-[11px] text-[#e4e4e7] outline-none focus:border-indigo-500/50"
                />
                <label className="col-span-2 flex items-center gap-1.5 text-[10px] text-[#a1a1aa]">
                  <input
                    type="checkbox"
                    checked={d.enabled}
                    onChange={(e) => setProfileDrafts((prev) => prev.map((x, j) => (j === i ? { ...x, enabled: e.target.checked } : x)))}
                    className="accent-indigo-500"
                  />
                  Enabled
                </label>
                <button
                  onClick={() => setProfileDrafts((prev) => prev.filter((_, j) => j !== i))}
                  className="col-span-1 text-[#71717a] hover:text-rose-400 transition-colors"
                  title="Remove profile"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <button
              onClick={() =>
                setProfileDrafts((prev) => [
                  ...prev,
                  { id: `profile-${Date.now()}`, name: "", keywords: "", location: "India", enabled: true, isNew: true },
                ])
              }
              className="text-[11px] font-bold text-indigo-400 hover:text-indigo-300"
            >
              + Add profile
            </button>
          </div>
        )}
      </div>

      {/* ── Run history (compact) ────────────────────────────────────────── */}
      <div className="rounded-2xl border border-[#27272a] bg-[#111113] p-4">
        <h3 className="text-sm font-bold text-[#f4f4f5] mb-3" style={{ fontFamily: "var(--font-jakarta)" }}>Run History</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider border-b border-[#27272a]">
                <th className="py-2 px-3">Time</th>
                <th className="py-2 px-3">Trigger</th>
                <th className="py-2 px-3">Profile</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Jobs</th>
                <th className="py-2 px-3 text-right">New</th>
                <th className="py-2 px-3 text-right">Duration</th>
                <th className="py-2 px-3 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {status?.recentRuns.length === 0 && (
                <tr><td colSpan={8} className="py-4 text-center text-[#52525b]">No orchestrated runs yet.</td></tr>
              )}
              {status?.recentRuns.map((r) => (
                <tr key={r.id} className="border-b border-[#18181b] hover:bg-[#18181b]/40 transition-colors">
                  <td className="py-2 px-3 text-[#e4e4e7]">{fmt(r.startedAt)}</td>
                  <td className="py-2 px-3 text-[#a1a1aa]">{r.triggeredBy === "ORCHESTRATOR_SCHEDULED" ? "Scheduled" : "Manual"}</td>
                  <td className="py-2 px-3 text-[#a1a1aa]">{r.profileId ? profileLabel(r.profileId) : "—"}</td>
                  <td className="py-2 px-3">{statusBadge(r.status)}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-[#e4e4e7]">{r.jobsFetched}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-emerald-400">+{r.newJobs}</td>
                  <td className="py-2 px-3 text-right tabular-nums text-[#a1a1aa]">{fmtDur(r.durationMs)}</td>
                  <td className="py-2 px-3">
                    <button onClick={() => setExpandedRun(expandedRun === r.id ? null : r.id)} className="text-[#71717a] hover:text-[#e4e4e7]">
                      {expandedRun === r.id ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {expandedRun && (
          <div className="mt-2 p-3 rounded-xl bg-[#18181b]/60 border border-[#27272a] text-[10px] text-[#a1a1aa]">
            {(() => {
              const detail = status?.recentRuns.find((r) => r.id === expandedRun);
              const pipelines = detail?.pipelines ?? [];
              return (
                <>
                  {pipelines.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 mb-3">
                      {pipelines.map((pp) => (
                        <div key={pp.pipeline} className="rounded-lg border border-[#27272a] bg-[#111113] p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold text-[#e4e4e7]">{PIPELINE_META[pp.pipeline]?.label ?? pp.pipeline}</span>
                            {statusBadge(pp.status)}
                          </div>
                          <p className="text-[9px] text-[#71717a] tabular-nums">{pp.jobsFound} found · +{pp.jobsInserted} new · +{pp.jobsUpdated} upd · {pp.failures} fail</p>
                          <p className="text-[9px] text-[#52525b]">{fmtDur(pp.durationMs)}</p>
                          {pp.error && <p className="text-[9px] text-rose-400/80 break-words">{pp.error}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                  <p>Detailed logs live in GitHub Actions ("Crawler Worker" workflow) and server logs. Run id: <code className="text-[#e4e4e7]">{expandedRun}</code></p>
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* ── Legacy detailed diagnostics (collapsed by default) ───────────── */}
      <div className="rounded-2xl border border-[#27272a] bg-[#111113]">
        <button
          onClick={() => setShowDiagnostics(!showDiagnostics)}
          className="w-full flex items-center justify-between p-4 text-left"
        >
          <span className="text-sm font-bold text-[#f4f4f5] flex items-center gap-2" style={{ fontFamily: "var(--font-jakarta)" }}>
            <Server className="w-4 h-4 text-zinc-400" /> Detailed diagnostics
            <span className="text-[10px] font-semibold text-[#52525b]">(source health, checkpoints, error logs)</span>
          </span>
          {showDiagnostics ? <ChevronUp className="w-4 h-4 text-[#71717a]" /> : <ChevronDown className="w-4 h-4 text-[#71717a]" />}
        </button>
        {showDiagnostics && (
          <div className="p-4 pt-0 text-[11px] text-[#a1a1aa] space-y-2">
            <p>Per-source health, checkpoints, provider stats, and error logs have moved to the dedicated diagnostics API:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li><code className="text-[#e4e4e7]">/api/admin/crawler-stats</code> — source breakdown, checkpoints, identity metrics, error logs</li>
              <li><code className="text-[#e4e4e7]">/api/admin/company-crawler</code> — company careers per-ATS report</li>
            </ul>
            <p className="text-[10px] text-[#52525b]">The compact view above is the primary operational surface; these endpoints remain available for deep-dive debugging.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Small presentational helpers ────────────────────────────────────────────

function StatBlock({ label, value, sub, pulse }: { label: string; value: string; sub?: string; pulse?: boolean }) {
  return (
    <div>
      <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider flex items-center gap-1.5">
        {pulse && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping" />}
        {label}
      </p>
      <p className="text-xs font-bold text-[#f4f4f5] mt-1 truncate">{value}</p>
      {sub && <p className="text-[9px] text-[#52525b] truncate">{sub}</p>}
    </div>
  );
}

function statusBadge(status: string) {
  const base = "flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase flex-shrink-0";
  switch (status) {
    case "RUNNING":
      return <span className={`${base} bg-blue-500/10 border border-blue-500/20 text-blue-400`}><span className="w-1.5 h-1.5 rounded-full bg-blue-400 animate-ping" /> RUNNING</span>;
    case "SUCCESS":
    case "HEALTHY":
      return <span className={`${base} bg-emerald-500/10 border border-emerald-500/20 text-emerald-400`}><CheckCircle2 className="w-3 h-3" /> OK</span>;
    case "PARTIAL_SUCCESS":
    case "PARTIAL":
      return <span className={`${base} bg-amber-500/10 border border-amber-500/20 text-amber-400`}><AlertTriangle className="w-3 h-3" /> PARTIAL</span>;
    case "DEGRADED":
      return <span className={`${base} bg-orange-500/10 border border-orange-500/20 text-orange-400`}><AlertTriangle className="w-3 h-3" /> DEGRADED</span>;
    case "FAILED":
      return <span className={`${base} bg-rose-500/10 border border-rose-500/20 text-rose-400`}><XCircle className="w-3 h-3" /> FAILED</span>;
    case "SKIPPED":
      return <span className={`${base} bg-amber-500/10 border border-amber-500/20 text-amber-400`}><Clock className="w-3 h-3" /> SKIPPED</span>;
    default:
      return <span className={`${base} bg-[#27272a] border border-[#3f3f46] text-[#a1a1aa]`}><Clock className="w-3 h-3" /> IDLE</span>;
  }
}
