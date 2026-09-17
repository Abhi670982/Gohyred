"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Database,
  Eye,
  Loader2,
  ShieldAlert,
  Trash2,
  CheckCircle2,
  XCircle,
} from "lucide-react";

interface CleanupPreview {
  eligible: number;
  protectedCount: number;
  skippedAmbiguous: number;
  byReason: { reason: string; label: string; count: number }[];
  bySource: { source: string; count: number }[];
  executedAt: string;
}

interface CleanupRunResult {
  deleted: number;
  protected: number;
  skipped: number;
  failed: number;
  remainingEligible: number;
  batches: number;
  capHit: boolean;
  ruleVersion: string;
  executedAt: string;
}

export function JobCleanupPanel() {
  const [preview, setPreview] = useState<CleanupPreview | null>(null);
  const [result, setResult] = useState<CleanupRunResult | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [running, setRunning] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [showConfirm, setShowConfirm] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const runPreview = useCallback(async () => {
    setPreviewing(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/admin/jobs/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "preview" }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMessage(data.error || "Preview failed.");
        return;
      }
      setPreview(data.data);
    } catch (err: any) {
      setErrorMessage(err.message || "Preview failed (network error).");
    } finally {
      setPreviewing(false);
    }
  }, []);

  useEffect(() => {
    void runPreview();
  }, [runPreview]);

  const handleCleanup = async () => {
    if (running) return;
    if (confirmText.trim().toUpperCase() !== "CONFIRM") return;
    setRunning(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/admin/jobs/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cleanup", confirmed: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMessage(data.error || "Cleanup failed.");
        return;
      }
      setResult(data.data);
      setShowConfirm(false);
      setConfirmText("");
      void runPreview();
    } catch (err: any) {
      setErrorMessage(err.message || "Cleanup failed (network error).");
    } finally {
      setRunning(false);
    }
  };

  const eligible = preview?.eligible ?? 0;

  return (
    <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400">
          <Trash2 className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-sm font-bold text-[#f4f4f5]">Job Database Cleanup</h4>
          <p className="text-[10px] text-[#71717a] mt-0.5">
            Removes invalid, expired and stale jobs that meet the configured cleanup rule.
            Only jobs that meet the configured cleanup rules and safety checks will be permanently removed.
          </p>
        </div>
      </div>

      {result && (
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 space-y-2">
          <p className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> Cleanup complete
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-[11px]">
            <div><span className="text-[#71717a]">Deleted: </span><span className="font-semibold text-[#f4f4f5]">{result.deleted.toLocaleString()}</span></div>
            <div><span className="text-[#71717a]">Protected: </span><span className="font-semibold text-[#f4f4f5]">{result.protected.toLocaleString()}</span></div>
            <div><span className="text-[#71717a]">Skipped: </span><span className="font-semibold text-amber-400">{result.skipped.toLocaleString()}</span></div>
            <div><span className="text-[#71717a]">Failed: </span><span className="font-semibold text-[#f4f4f5]">{result.failed.toLocaleString()}</span></div>
            <div><span className="text-[#71717a]">Remaining eligible: </span><span className="font-semibold text-[#f4f4f5]">{result.remainingEligible.toLocaleString()}</span></div>
          </div>
          <p className="text-[10px] text-[#71717a]">
            Rule {result.ruleVersion} · {result.batches} batches · {result.executedAt.replace("T", " ").slice(0, 19)}Z
            {result.capHit ? " · 5,000-per-run safety cap reached — run again for the remainder." : ""}
          </p>
        </div>
      )}

      {preview && (
        <div className="rounded-xl border border-[#27272a] bg-[#09090b] p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[11px]">
            <div className="rounded-lg border border-[#27272a] bg-[#18181b] p-3">
              <p className="text-[#71717a]">Eligible for cleanup</p>
              <p className="text-xl font-bold text-[#f4f4f5] tabular-nums mt-1">{preview.eligible.toLocaleString()}</p>
            </div>
            <div className="rounded-lg border border-[#27272a] bg-[#18181b] p-3">
              <p className="text-[#71717a]">Protected by user history</p>
              <p className="text-xl font-bold text-amber-400 tabular-nums mt-1">{preview.protectedCount.toLocaleString()}</p>
            </div>
            <div className="rounded-lg border border-[#27272a] bg-[#18181b] p-3">
              <p className="text-[#71717a]">Skipped / ambiguous</p>
              <p className="text-xl font-bold text-[#a1a1aa] tabular-nums mt-1">{preview.skippedAmbiguous.toLocaleString()}</p>
            </div>
          </div>

          {preview.byReason.length > 0 && (
            <div className="text-[11px] space-y-1">
              <p className="text-[#71717a] font-semibold">By reason</p>
              {preview.byReason.map((r) => (
                <div key={r.reason} className="flex items-center justify-between border-b border-[#27272a]/60 py-1 last:border-0">
                  <span className="text-[#a1a1aa]">{r.label}</span>
                  <span className="font-semibold text-[#e4e4e7] tabular-nums">{r.count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}

          {preview.bySource.length > 0 && (
            <div className="text-[11px] space-y-1">
              <p className="text-[#71717a] font-semibold">By source</p>
              {preview.bySource.slice(0, 10).map((s) => (
                <div key={s.source} className="flex items-center justify-between border-b border-[#27272a]/60 py-1 last:border-0">
                  <span className="text-[#a1a1aa] truncate">{s.source}</span>
                  <span className="font-semibold text-[#e4e4e7] tabular-nums">{s.count.toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-[11px] text-rose-400 flex items-center gap-2">
          <XCircle className="w-3.5 h-3.5 flex-shrink-0" /> {errorMessage}
        </div>
      )}

      {showConfirm && !result && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-3">
          <div className="flex items-start gap-2 text-[11px] text-rose-300">
            <ShieldAlert className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <p>
              <span className="font-bold">{eligible.toLocaleString()} jobs</span> are eligible for permanent deletion.
              This action cannot be undone.
            </p>
          </div>
          <input
            type="text"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={`Type CONFIRM to delete ${eligible.toLocaleString()} jobs`}
            className="w-full px-3 py-2 rounded-lg bg-[#09090b] border border-[#27272a] text-xs text-[#e4e4e7] focus:border-rose-500/40 outline-none"
            autoComplete="off"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={handleCleanup}
              disabled={running || confirmText.trim().toUpperCase() !== "CONFIRM" || eligible === 0}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600/20 text-rose-400 border border-rose-500/40 hover:bg-rose-600/30 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
            >
              {running ? (<><Loader2 className="w-3.5 h-3.5 animate-spin" /> Deleting…</>) : (<><Trash2 className="w-3.5 h-3.5" /> Confirm Permanent Deletion</>)}
            </button>
            <button
              onClick={() => { setShowConfirm(false); setConfirmText(""); }}
              disabled={running}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/80 text-[#a1a1aa] transition-all disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
        <button
          onClick={runPreview}
          disabled={previewing || running}
          className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/20 disabled:opacity-50 transition-all"
        >
          {previewing ? (<><Loader2 className="w-3.5 h-3.5 animate-spin" /> Auditing…</>) : (<><Eye className="w-4 h-4" /> Preview Cleanup</>)}
        </button>
        <button
          onClick={() => setShowConfirm((v) => !v)}
          disabled={running || eligible === 0}
          className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/30 hover:bg-rose-500/20 hover:border-rose-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
        >
          <AlertTriangle className="w-4 h-4" /> Cleanup Inactive &amp; Expired Jobs
        </button>
        {!result && (
          <div className="flex items-center gap-1.5 text-[10px] text-[#71717a]">
            <Database className="w-3 h-3" />
            {eligible > 0
              ? `${eligible.toLocaleString()} eligible${eligible > 5000 ? " — exceeds the 5,000-per-run safety cap, run more than once." : " — 5,000-per-run safety cap not exceeded."}`
              : "No eligible jobs right now."}
          </div>
        )}
      </div>
    </div>
  );
}