'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  X,
  Loader2,
  Search,
  FileText,
  Download,
  Eye,
  ExternalLink,
  Calendar,
  GraduationCap,
  Briefcase,
  Phone,
  Mail,
  MapPin,
  AlertTriangle,
} from 'lucide-react';

interface ApplicationSummary {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  college: string;
  course: string;
  graduationYear: number;
  location: string | null;
  experience: string | null;
  resumeFileName: string | null;
  status: ApplicationStatus;
  adminNotes: string | null;
  createdAt: string;
}

interface ApplicationDetail extends ApplicationSummary {
  linkedinUrl: string | null;
  githubUrl: string | null;
  portfolioUrl: string | null;
  introduction: string | null;
}

type ApplicationStatus = 'NEW' | 'REVIEWING' | 'SHORTLISTED' | 'REJECTED' | 'HIRED';

const STATUSES: ApplicationStatus[] = ['NEW', 'REVIEWING', 'SHORTLISTED', 'REJECTED', 'HIRED'];

const STATUS_STYLES: Record<ApplicationStatus, string> = {
  NEW: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  REVIEWING: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  SHORTLISTED: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
  REJECTED: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
  HIRED: 'bg-violet-500/10 text-violet-400 border-violet-500/30',
};

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  NEW: 'New',
  REVIEWING: 'Reviewing',
  SHORTLISTED: 'Shortlisted',
  REJECTED: 'Rejected',
  HIRED: 'Hired',
};

function formatDate(value: string): string {
  try {
    return new Date(value).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return value;
  }
}

export default function AdminTeamApplications() {
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | ''>('');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<ApplicationDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailStatus, setDetailStatus] = useState<ApplicationStatus>('NEW');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, debouncedQuery]);

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (debouncedQuery) params.set('q', debouncedQuery);
      params.set('page', String(page));
      params.set('limit', String(limit));

      const res = await fetch(`/api/admin/team-applications?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to load applications.');
        return;
      }
      setApplications(data.data.applications);
      setTotal(data.data.total);
    } catch {
      setError('Network error while loading applications.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, debouncedQuery, page, limit]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setSelected(null);
    setSaveMessage(null);
    try {
      const res = await fetch(`/api/admin/team-applications/${id}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'Failed to load application detail.');
        return;
      }
      setSelected(data.data);
      setDetailStatus(data.data.status);
      setNotes(data.data.adminNotes || '');
    } catch {
      setError('Network error while loading application detail.');
    } finally {
      setDetailLoading(false);
    }
  };

  const saveChanges = async () => {
    if (!selected) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch(`/api/admin/team-applications/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: detailStatus, adminNotes: notes }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setSaveMessage(data.error || 'Failed to save changes.');
        return;
      }
      setSaveMessage('Saved.');
      setSelected((prev) => (prev ? { ...prev, status: detailStatus, adminNotes: notes } : prev));
      loadApplications();
    } catch {
      setSaveMessage('Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[#f4f4f5]" style={{ fontFamily: 'var(--font-jakarta)' }}>
          Team Applications
        </h2>
        <p className="text-xs text-[#a1a1aa] mt-1">
          Candidate applications from the public Join Our Team page.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#71717a] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, email, role, college…"
              className="w-full rounded-xl bg-[#09090b] border border-[#27272a] pl-9 pr-3 py-2 text-xs text-[#f4f4f5] placeholder-[#71717a] outline-none focus:border-indigo-500/50 focus:ring-1 focus:ring-indigo-500/40 transition-all"
              aria-label="Search team applications"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter by status">
            <FilterPill active={statusFilter === ''} onClick={() => setStatusFilter('')} label="All" />
            {STATUSES.map((s) => (
              <FilterPill
                key={s}
                active={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                label={STATUS_LABELS[s]}
              />
            ))}
          </div>
        </div>
      </div>

      {/* List */}
      <div className="rounded-2xl border border-[#27272a] bg-[#18181b]/20 overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
            <p className="text-xs text-[#a1a1aa] font-semibold animate-pulse">Loading applications…</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-center px-6">
            <AlertTriangle className="w-8 h-8 text-amber-500" />
            <p className="text-xs text-[#a1a1aa]">{error}</p>
            <button onClick={loadApplications} className="text-xs font-semibold text-indigo-400 hover:text-indigo-300">
              Retry
            </button>
          </div>
        ) : applications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-center px-6">
            <div className="w-12 h-12 rounded-2xl bg-[#09090b] border border-[#27272a] flex items-center justify-center text-[#71717a]">
              <FileText className="w-5 h-5" />
            </div>
            <p className="text-xs text-[#a1a1aa]">No applications found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#27272a]/70 text-[9px] uppercase tracking-wider text-[#71717a]">
                  <th className="px-4 py-3 font-bold">Applicant</th>
                  <th className="px-4 py-3 font-bold">Role</th>
                  <th className="px-4 py-3 font-bold">College</th>
                  <th className="px-4 py-3 font-bold">Experience</th>
                  <th className="px-4 py-3 font-bold">Submitted</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => (
                  <tr
                    key={app.id}
                    onClick={() => openDetail(app.id)}
                    className="border-b border-[#27272a]/40 hover:bg-[#18181b]/80 cursor-pointer transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-[#f4f4f5]">{app.fullName}</p>
                      <p className="text-[10px] text-[#71717a] mt-0.5">{app.email}</p>
                    </td>
                    <td className="px-4 py-3.5 text-[#a1a1aa]">{app.role}</td>
                    <td className="px-4 py-3.5 text-[#a1a1aa]">{app.college}</td>
                    <td className="px-4 py-3.5 text-[#a1a1aa]">{app.experience || '—'}</td>
                    <td className="px-4 py-3.5 text-[#a1a1aa] whitespace-nowrap">{formatDate(app.createdAt)}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={app.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {!loading && !error && total > 0 && (
        <div className="flex items-center justify-between text-xs text-[#a1a1aa]">
          <span>
            Page {page} of {totalPages} · {total} application{total === 1 ? '' : 's'}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="px-3 py-1.5 rounded-lg bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Previous
            </button>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="px-3 py-1.5 rounded-lg bg-[#18181b] border border-[#27272a] hover:bg-[#27272a]/60 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {(selected || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-6 sm:pt-16 px-4 pb-6 overflow-y-auto scrollbar-thin">
          <div
            className="absolute inset-0 bg-[#09090b]/80 backdrop-blur-sm"
            onClick={() => setSelected(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Application details"
            className="relative w-full max-w-3xl bg-[#18181b] border border-[#27272a] rounded-2xl shadow-2xl overflow-hidden"
          >
            {detailLoading ? (
              <div className="flex flex-col items-center justify-center py-28 gap-3">
                <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
                <p className="text-xs text-[#a1a1aa]">Loading application…</p>
              </div>
            ) : (
              selected && (
                <>
                  <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#27272a]/70 bg-[#09090b]/40">
                    <div>
                      <h3 className="text-base font-bold text-[#f4f4f5]">{selected.fullName}</h3>
                      <p className="text-[11px] text-[#71717a] mt-0.5">{selected.role}</p>
                    </div>
                    <button
                      onClick={() => setSelected(null)}
                      aria-label="Close"
                      className="p-1.5 rounded-lg text-[#71717a] hover:text-[#f4f4f5] hover:bg-[#27272a]/60 border border-transparent hover:border-[#27272a] transition-all"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="px-6 py-5 space-y-5">
                    {/* Contact */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <InfoTile icon={Mail} label="Email" value={selected.email} href={`mailto:${selected.email}`} />
                      <InfoTile icon={Phone} label="Phone" value={selected.phone} />
                      <InfoTile icon={MapPin} label="Location" value={selected.location} />
                      <InfoTile icon={Calendar} label="Submitted" value={formatDate(selected.createdAt)} />
                    </div>

                    {/* Education */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <InfoTile icon={GraduationCap} label="College" value={selected.college} />
                      <InfoTile label="Course / Degree" value={selected.course} />
                      <InfoTile label="Graduation Year" value={String(selected.graduationYear)} />
                    </div>

                    {/* Links + Resume */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <InfoTile icon={Briefcase} label="Experience" value={selected.experience} />
                      <InfoTile
                        icon={ExternalLink}
                        label="LinkedIn"
                        value={selected.linkedinUrl ? 'Open profile' : null}
                        href={selected.linkedinUrl || undefined}
                      />
                      <InfoTile
                        icon={ExternalLink}
                        label="GitHub"
                        value={selected.githubUrl ? 'Open profile' : null}
                        href={selected.githubUrl || undefined}
                      />
                      <InfoTile
                        icon={ExternalLink}
                        label="Portfolio"
                        value={selected.portfolioUrl ? 'Open link' : null}
                        href={selected.portfolioUrl || undefined}
                      />
                      <div className="rounded-xl border border-[#27272a] bg-[#09090b]/60 px-3 py-2.5 h-full">
                        <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider mb-1">Resume</p>
                        {selected.resumeFileName ? (
                          <div className="flex items-center gap-2">
                            <a
                              href={`/api/admin/team-applications/${selected.id}/resume?mode=view`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/20 transition-colors"
                            >
                              <Eye className="w-3 h-3" />
                              View
                            </a>
                            <a
                              href={`/api/admin/team-applications/${selected.id}/resume?mode=download`}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#18181b] px-2.5 py-1 text-[11px] font-semibold text-[#d4d4d8] border border-[#27272a] hover:border-[#3f3f46] transition-colors"
                            >
                              <Download className="w-3 h-3" />
                              Download
                            </a>
                          </div>
                        ) : (
                          <p className="text-xs text-[#e4e4e7] min-h-[16px] flex items-center gap-1.5 break-words">
                            <FileText className="w-3.5 h-3.5 text-[#71717a]" />
                            <span>Not uploaded</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Introduction */}
                    {selected.introduction && (
                      <div>
                        <p className="text-[10px] font-bold text-[#71717a] uppercase tracking-wider mb-1.5">
                          Why Gohyred
                        </p>
                        <p className="text-xs text-[#a1a1aa] leading-relaxed whitespace-pre-wrap">{selected.introduction}</p>
                      </div>
                    )}

                    {/* Review controls */}
                    <div className="rounded-xl border border-[#27272a] bg-[#09090b] p-4 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                        <div className="flex-1">
                          <label htmlFor="status-select" className="block text-[10px] font-bold text-[#71717a] uppercase tracking-wider mb-1.5">
                            Status
                          </label>
                          <select
                            id="status-select"
                            value={detailStatus}
                            onChange={(e) => setDetailStatus(e.target.value as ApplicationStatus)}
                            className="w-full rounded-xl bg-[#18181b] border border-[#27272a] px-3 py-2 text-xs text-[#f4f4f5] outline-none focus:border-indigo-500/50 transition-colors"
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          onClick={saveChanges}
                          disabled={saving}
                          className="sm:mt-6 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-500/20 text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Save changes
                        </button>
                      </div>
                      {saveMessage && (
                        <p className={`text-[11px] font-medium ${saveMessage === 'Saved.' ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {saveMessage}
                        </p>
                      )}
                      <div>
                        <label htmlFor="notes" className="block text-[10px] font-bold text-[#71717a] uppercase tracking-wider mb-1.5">
                          Admin notes (private)
                        </label>
                        <textarea
                          id="notes"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          rows={3}
                          maxLength={2000}
                          placeholder="Internal review notes — only visible to admins."
                          className="w-full rounded-xl bg-[#18181b] border border-[#27272a] px-3 py-2 text-xs text-[#f4f4f5] placeholder-[#52525b] outline-none focus:border-indigo-500/50 transition-colors resize-y"
                        />
                      </div>
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function FilterPill({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-all ${
        active
          ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40'
          : 'bg-transparent text-[#71717a] border-[#27272a] hover:text-[#a1a1aa] hover:border-[#3f3f46]'
      }`}
    >
      {label}
    </button>
  );
}

function StatusBadge({ status }: { status: ApplicationStatus }) {
  return (
    <span className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold border ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

function InfoTile({
  icon: Icon,
  label,
  value,
  href,
  external,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  label: string;
  value: string | null;
  href?: string;
  external?: boolean;
}) {
  const inner = (
    <div className="rounded-xl border border-[#27272a] bg-[#09090b]/60 px-3 py-2.5 h-full">
      <p className="text-[9px] font-bold text-[#71717a] uppercase tracking-wider mb-1">
        {label}
      </p>
      <p className="text-xs text-[#e4e4e7] min-h-[16px] flex items-center gap-1.5 break-words">
        {Icon && <Icon className="w-3.5 h-3.5 text-[#71717a] flex-shrink-0" />}
        <span className="min-w-0 break-words">{value || '—'}</span>
      </p>
    </div>
  );
  if (!href) return inner;
  return (
    <a
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
      className="block group"
    >
      {inner}
    </a>
  );
}