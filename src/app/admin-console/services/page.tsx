'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  MessageSquare,
  Users,
  FolderKanban,
  Loader2,
  AlertTriangle,
  Check,
  ExternalLink,
  ArrowRight,
} from 'lucide-react';

interface ServicesStatsData {
  projectsDelivered: number;
  clientFeedback: number;
  updatedAt: string | null;
}

const STAT_MAX = 1_000_000;

export default function AdminServicesOverview() {
  const [stats, setStats] = useState<ServicesStatsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);

  // Editable draft values
  const [projectsDelivered, setProjectsDelivered] = useState('');
  const [clientFeedback, setClientFeedback] = useState('');

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/services/settings');
      const data = await res.json();
      if (data.success) {
        setStats(data.data);
        setProjectsDelivered(String(data.data.projectsDelivered ?? 0));
        setClientFeedback(String(data.data.clientFeedback ?? 0));
        setPageError(null);
      } else {
        setPageError(data.error || 'Failed to load Services statistics');
      }
    } catch {
      setPageError('Failed to load Services statistics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const saveStats = async () => {
    setPageError(null);
    const pd = Number(projectsDelivered);
    const cf = Number(clientFeedback);
    if (!Number.isFinite(pd) || pd < 0 || pd > STAT_MAX || !Number.isInteger(pd)) {
      setPageError('Projects Delivered must be a whole number between 0 and 1,000,000.');
      return;
    }
    if (!Number.isFinite(cf) || cf < 0 || cf > STAT_MAX || !Number.isInteger(cf)) {
      setPageError('Client Feedback must be a whole number between 0 and 1,000,000.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/services/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectsDelivered: pd, clientFeedback: cf }),
      });
      const data = await res.json();
      if (data.success) {
        setStats(data.data);
        setNotice('Statistics updated — the Services page reflects this within a minute.');
        setTimeout(() => setNotice(null), 4000);
      } else {
        setPageError(data.error || 'Failed to update statistics');
      }
    } catch {
      setPageError('Failed to update statistics. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Briefcase className="w-6 h-6 text-primary" /> Services
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage the content of the public{' '}
          <a href="/services" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5">
            /services page <ExternalLink className="w-3 h-3" />
          </a>
          .
        </p>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-sm px-4 py-2.5 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" /> {notice}
        </div>
      )}
      {pageError && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400 text-sm px-4 py-2.5 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {pageError}
        </div>
      )}

      {/* Statistics */}
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold text-foreground">Statistics</h2>
        <p className="text-xs text-muted-foreground mt-0.5 mb-4">
          These numbers appear in the stats band of the Services page.
        </p>

        {loading ? (
          <div className="flex items-center justify-center py-10 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin mr-2" /> Loading…
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="projectsDelivered" className="block text-xs font-semibold text-foreground mb-1.5">
                Projects Delivered
              </label>
              <input
                id="projectsDelivered"
                type="number"
                min={0}
                max={STAT_MAX}
                step={1}
                value={projectsDelivered}
                onChange={(e) => setProjectsDelivered(e.target.value)}
                className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div>
              <label htmlFor="clientFeedback" className="block text-xs font-semibold text-foreground mb-1.5">
                Client Feedback
                <span className="ml-1 font-normal text-muted-foreground">
                  (admin-defined metric, e.g. satisfaction %)
                </span>
              </label>
              <input
                id="clientFeedback"
                type="number"
                min={0}
                max={STAT_MAX}
                step={1}
                value={clientFeedback}
                onChange={(e) => setClientFeedback(e.target.value)}
                className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
                Team Members
                <span className="ml-1 font-normal">
                  (read-only — derived automatically from About Team)
                </span>
              </label>
              <div className="w-full rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground flex items-center gap-2">
                <Users className="w-4 h-4" />
                Managed in <Link href="/admin-console/about-team" className="text-primary hover:underline">About Team</Link>
                {' '}— the Services page mirrors it automatically.
              </div>
              {stats?.updatedAt && (
                <p className="text-[10px] text-muted-foreground/70 mt-2">
                  Last updated: {new Date(stats.updatedAt).toLocaleString()}
                </p>
              )}
            </div>
          </div>
        )}

        {!loading && (
          <button
            onClick={saveStats}
            disabled={saving}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-60"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            Save Statistics
          </button>
        )}
      </section>

      {/* Section managers */}
      <div className="grid sm:grid-cols-2 gap-4">
        <Link
          href="/admin-console/services/our-work"
          className="group rounded-xl border border-border bg-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3">
            <FolderKanban className="w-5 h-5" />
          </div>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-foreground">Our Work</h3>
            <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Add, edit, publish, and reorder portfolio projects.
          </p>
        </Link>

        <Link
          href="/admin-console/services/client-feedback"
          className="group rounded-xl border border-border bg-card p-5 hover:border-primary/40 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center mb-3">
            <MessageSquare className="w-5 h-5" />
          </div>
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-foreground">Client Feedback</h3>
            <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all" />
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Add, edit, publish, and reorder client testimonials.
          </p>
        </Link>
      </div>
    </div>
  );
}
