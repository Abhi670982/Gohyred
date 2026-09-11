'use client';

import { useState, useEffect } from 'react';
import {
  Building2,
  Globe,
  Briefcase,
  Search,
  CheckCircle,
  XCircle,
  Clock,
  Eye,
  Loader2,
  AlertCircle,
  ExternalLink,
  MapPin,
  Calendar,
  Mail,
  X,
  Sparkles,
  Phone,
  Megaphone,
  Trash2,
  Rocket
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

interface SubmissionItem {
  id: string;
  submissionType: 'DIRECTORY' | 'PROMOTION';
  startupName: string;
  website: string;
  hiringUrl?: string | null;
  shortDescription: string;
  category: string;
  logoUrl?: string | null;
  location?: string | null;
  foundedYear?: number | null;
  submitterEmail: string;
  submitterPhone?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  userId?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  promotedStartupId?: string | null;
  createdAt: string;

  // Promotion specific fields:
  adTitle?: string | null;
  adDescription?: string | null;
  ctaText?: string | null;
  destinationUrl?: string | null;
  bannerUrl?: string | null;
  placement?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  linkedinUrl?: string | null;
}

interface StatusCounts {
  ALL: number;
  PENDING: number;
  APPROVED: number;
  REJECTED: number;
}

interface CountsByType {
  ALL: number;
  PROMOTIONS: number;
  DIRECTORY: number;
}

export default function AdminStartupSubmissions() {
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [counts, setCounts] = useState<StatusCounts>({ ALL: 0, PENDING: 0, APPROVED: 0, REJECTED: 0 });
  const [countsByType, setCountsByType] = useState<CountsByType>({ ALL: 0, PROMOTIONS: 0, DIRECTORY: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PROMOTIONS' | 'DIRECTORY'>('ALL');
  const [loading, setLoading] = useState(true);

  // Inspector & Modal States
  const [selectedSubmission, setSelectedSubmission] = useState<SubmissionItem | null>(null);
  const [actionModal, setActionModal] = useState<{ type: 'approve' | 'reject'; submission: SubmissionItem } | null>(null);
  const [deleteModal, setDeleteModal] = useState<SubmissionItem | null>(null);
  const [rejectionReasonInput, setRejectionReasonInput] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const [debouncedSearch, setDebouncedSearch] = useState(search);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchSubmissions = async () => {
    setLoading(true);
    try {
      const statusParam = statusFilter === 'ALL' ? '' : statusFilter;
      const typeParam = typeFilter;
      const url = `/api/admin/startup-submissions?page=${page}&q=${encodeURIComponent(debouncedSearch)}&status=${statusParam}&type=${typeParam}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setSubmissions(data.data.submissions);
        setTotal(data.data.total);
        setPages(data.data.pages);
        setCounts(data.data.counts);
        if (data.data.countsByType) {
          setCountsByType(data.data.countsByType);
        }
      }
    } catch (err) {
      console.error('Failed to load startup submissions', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, [page, debouncedSearch, statusFilter, typeFilter]);

  // Handle Approve / Reject Actions
  const handlePerformAction = async () => {
    if (!actionModal) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/startup-submissions/${actionModal.submission.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: actionModal.type,
          rejectionReason: actionModal.type === 'reject' ? rejectionReasonInput : undefined
        })
      });
      const data = await res.json();
      if (data.success) {
        showToast(
          actionModal.type === 'approve'
            ? (actionModal.submission.submissionType === 'PROMOTION'
                ? `"${actionModal.submission.startupName}" promotion approved! Banner is now live.`
                : `"${actionModal.submission.startupName}" approved and promoted to Startup Radar!`)
            : `"${actionModal.submission.startupName}" has been rejected.`
        );
        setActionModal(null);
        setRejectionReasonInput('');
        fetchSubmissions();
      } else {
        alert(data.error || 'Failed to update submission status');
      }
    } catch (err) {
      console.error('Error updating status:', err);
      alert('Network error occurred.');
    } finally {
      setActionLoading(false);
    }
  };

  // Handle Delete Action
  const handleDelete = async () => {
    if (!deleteModal) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/admin/startup-submissions/${deleteModal.id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        showToast(`"${deleteModal.startupName}" deleted.`);
        setDeleteModal(null);
        if (selectedSubmission?.id === deleteModal.id) {
          setSelectedSubmission(null);
        }
        fetchSubmissions();
      } else {
        alert(data.error || 'Failed to delete');
      }
    } catch (err) {
      console.error('Delete error:', err);
      alert('Network error occurred.');
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-5 right-5 z-[100000] bg-emerald-500/90 text-white font-medium text-xs px-4 py-3 rounded-xl shadow-2xl backdrop-blur-md flex items-center gap-2 border border-emerald-400/30"
          >
            <CheckCircle className="w-4 h-4 flex-shrink-0" />
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground tracking-tight flex items-center gap-2.5">
            <Building2 className="w-6 h-6 text-primary" />
            Startup Submissions & Promotions
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Review and approve user-submitted startups for the directory and sponsored banners for Startup Radar.
          </p>
        </div>

        {/* Type Filter Pills */}
        <div className="flex items-center gap-1.5 bg-muted/60 p-1.5 rounded-2xl border border-border/50 text-xs self-start sm:self-auto">
          <button
            onClick={() => { setTypeFilter('ALL'); setPage(1); }}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              typeFilter === 'ALL'
                ? 'bg-card text-foreground shadow-sm border border-border/80'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>All</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-muted font-bold">
              {countsByType.ALL}
            </span>
          </button>
          <button
            onClick={() => { setTypeFilter('PROMOTIONS'); setPage(1); }}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              typeFilter === 'PROMOTIONS'
                ? 'bg-primary/10 text-primary shadow-sm border border-primary/30'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            <span>Promotions & Banners</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-primary/20 text-primary font-bold">
              {countsByType.PROMOTIONS}
            </span>
          </button>
          <button
            onClick={() => { setTypeFilter('DIRECTORY'); setPage(1); }}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all flex items-center gap-1.5 ${
              typeFilter === 'DIRECTORY'
                ? 'bg-card text-foreground shadow-sm border border-border/80'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Rocket className="w-3.5 h-3.5 text-blue-500" />
            <span>Directory Listings</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-muted font-bold">
              {countsByType.DIRECTORY}
            </span>
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-card border border-border/60 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total Submissions</div>
          <div className="text-2xl font-extrabold text-foreground">{counts.ALL}</div>
        </div>
        <div className="bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-500 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Pending Review
          </div>
          <div className="text-2xl font-extrabold text-amber-500">{counts.PENDING}</div>
        </div>
        <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500 flex items-center gap-1">
            <CheckCircle className="w-3.5 h-3.5" /> Approved
          </div>
          <div className="text-2xl font-extrabold text-emerald-500">{counts.APPROVED}</div>
        </div>
        <div className="bg-red-500/5 border border-red-500/20 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-red-500 flex items-center gap-1">
            <XCircle className="w-3.5 h-3.5" /> Rejected
          </div>
          <div className="text-2xl font-extrabold text-red-500">{counts.REJECTED}</div>
        </div>
      </div>

      {/* Controls & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card/60 border border-border/60 p-3 rounded-2xl">
        {/* Status Filter Tabs */}
        <div className="flex items-center gap-1 bg-muted/40 p-1 rounded-xl overflow-x-auto text-xs font-semibold">
          {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => { setStatusFilter(tab); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg transition-all capitalize whitespace-nowrap ${
                statusFilter === tab
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.toLowerCase()} ({counts[tab] || 0})
            </button>
          ))}
        </div>

        {/* Search Bar */}
        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search startup, promotion, email..."
            className="w-full pl-9 pr-4 py-1.5 text-xs rounded-xl bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50"
          />
        </div>
      </div>

      {/* Submissions Table */}
      <div className="bg-card border border-border/60 rounded-2xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center space-y-3 text-muted-foreground">
            <Loader2 className="w-7 h-7 animate-spin text-primary" />
            <p className="text-xs">Loading submissions...</p>
          </div>
        ) : submissions.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Building2 className="w-8 h-8 text-muted-foreground mx-auto opacity-50" />
            <p className="text-sm font-semibold text-foreground">No submissions found</p>
            <p className="text-xs text-muted-foreground">Try clearing your search query or changing filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th className="py-3 px-4">Startup / Company</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Category / Details</th>
                  <th className="py-3 px-4">Website & Links</th>
                  <th className="py-3 px-4">Submitter Contact</th>
                  <th className="py-3 px-4">Submitted Date</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-normal text-foreground">
                {submissions.map((sub) => (
                  <tr key={sub.id} className="hover:bg-muted/20 transition-colors">
                    {/* Startup Info */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-xl bg-muted flex items-center justify-center overflow-hidden border border-border/60 flex-shrink-0">
                          {sub.logoUrl ? (
                            <img src={sub.logoUrl} alt={sub.startupName} className="w-full h-full object-cover" />
                          ) : (
                            <Building2 className="w-4 h-4 text-muted-foreground" />
                          )}
                        </div>
                        <div>
                          <div className="font-bold text-foreground text-sm flex items-center gap-1.5">
                            {sub.startupName}
                          </div>
                          {sub.location && (
                            <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {sub.location}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Type Badge */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {sub.submissionType === 'PROMOTION' ? (
                        <span className="px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/25 text-[10px] font-bold uppercase tracking-wider flex items-center w-fit gap-1">
                          <Sparkles className="w-3 h-3" /> Sponsored Banner
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/25 text-[10px] font-bold uppercase tracking-wider flex items-center w-fit gap-1">
                          <Rocket className="w-3 h-3" /> Directory Listing
                        </span>
                      )}
                    </td>

                    {/* Category / Ad Title */}
                    <td className="py-3.5 px-4 font-medium text-muted-foreground max-w-[200px]">
                      {sub.submissionType === 'PROMOTION' ? (
                        <div>
                          <div className="text-foreground font-semibold truncate" title={sub.adTitle || ''}>
                            {sub.adTitle || 'Ad Campaign'}
                          </div>
                          <div className="text-[10px] text-muted-foreground capitalize">
                            Placement: {sub.placement || 'Startup Radar'}
                          </div>
                        </div>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-muted/60 border border-border/50 text-[11px]">
                          {sub.category}
                        </span>
                      )}
                    </td>

                    {/* Website & Links */}
                    <td className="py-3.5 px-4 max-w-[200px]">
                      <a
                        href={sub.website}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline font-medium truncate flex items-center gap-1"
                      >
                        <Globe className="w-3.5 h-3.5 flex-shrink-0" />
                        <span className="truncate">{sub.website}</span>
                      </a>
                      {sub.destinationUrl && sub.submissionType === 'PROMOTION' && (
                        <a
                          href={sub.destinationUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-500 hover:underline text-[11px] mt-0.5 truncate flex items-center gap-1"
                          title="Target Destination"
                        >
                          <ExternalLink className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">Ad Destination</span>
                        </a>
                      )}
                      {sub.hiringUrl && sub.submissionType === 'DIRECTORY' && (
                        <a
                          href={sub.hiringUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-emerald-500 hover:underline text-[11px] mt-0.5 truncate flex items-center gap-1"
                        >
                          <Briefcase className="w-3 h-3 flex-shrink-0" />
                          <span className="truncate">Careers Link</span>
                        </a>
                      )}
                    </td>

                    {/* Submitter Contact */}
                    <td className="py-3.5 px-4 font-medium text-muted-foreground">
                      <div className="flex items-center gap-1.5 truncate max-w-[180px]">
                        <Mail className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">{sub.submitterEmail}</span>
                      </div>
                      {sub.submitterPhone && (
                        <div className="flex items-center gap-1 text-[10px] text-muted-foreground mt-0.5">
                          <Phone className="w-3 h-3 flex-shrink-0" />
                          <span>{sub.submitterPhone}</span>
                        </div>
                      )}
                    </td>

                    {/* Submitted Date */}
                    <td className="py-3.5 px-4 text-muted-foreground whitespace-nowrap">
                      {new Date(sub.createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {sub.status === 'PENDING' && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/30 text-[10px] font-bold uppercase tracking-wider flex items-center w-fit gap-1">
                          <Clock className="w-3 h-3" /> Pending
                        </span>
                      )}
                      {sub.status === 'APPROVED' && (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 text-[10px] font-bold uppercase tracking-wider flex items-center w-fit gap-1">
                          <CheckCircle className="w-3 h-3" /> Approved
                        </span>
                      )}
                      {sub.status === 'REJECTED' && (
                        <span className="px-2.5 py-1 rounded-full bg-red-500/10 text-red-500 border border-red-500/30 text-[10px] font-bold uppercase tracking-wider flex items-center w-fit gap-1">
                          <XCircle className="w-3 h-3" /> Rejected
                        </span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setSelectedSubmission(sub)}
                          className="p-1.5 rounded-lg border border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                          title="View Details & Live Preview"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {sub.status === 'PENDING' && (
                          <>
                            <button
                              onClick={() => setActionModal({ type: 'approve', submission: sub })}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1 cursor-pointer"
                              title="Approve Submission"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              onClick={() => {
                                setRejectionReasonInput('');
                                setActionModal({ type: 'reject', submission: sub });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1 cursor-pointer"
                              title="Reject Submission"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => setDeleteModal(sub)}
                          className="p-1.5 rounded-lg border border-border/60 hover:bg-red-500/10 text-muted-foreground hover:text-red-500 transition-all cursor-pointer"
                          title="Delete submission"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {pages > 1 && (
          <div className="p-4 border-t border-border/60 flex items-center justify-between text-xs text-muted-foreground">
            <div>
              Showing {submissions.length} of {total} submissions (Page {page} of {pages})
            </div>
            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage(prev => Math.max(1, prev - 1))}
                className="px-3 py-1.5 rounded-xl border border-border bg-card disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted transition-all cursor-pointer"
              >
                Previous
              </button>
              <button
                disabled={page >= pages}
                onClick={() => setPage(prev => Math.min(pages, prev + 1))}
                className="px-3 py-1.5 rounded-xl border border-border bg-card disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted transition-all cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Details Inspector Modal */}
      <AnimatePresence>
        {selectedSubmission && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card border border-border rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4 text-xs"
            >
              {/* Header */}
              <div className="flex items-start justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center overflow-hidden border border-border flex-shrink-0">
                    {selectedSubmission.logoUrl ? (
                      <img src={selectedSubmission.logoUrl} alt={selectedSubmission.startupName} className="w-full h-full object-cover" />
                    ) : (
                      <Building2 className="w-6 h-6 text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-foreground">{selectedSubmission.startupName}</h3>
                      {selectedSubmission.submissionType === 'PROMOTION' ? (
                        <span className="px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25 text-[9px] font-bold uppercase">
                          ⭐ Sponsored Banner
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/25 text-[9px] font-bold uppercase">
                          🚀 Directory
                        </span>
                      )}
                    </div>
                    <p className="text-muted-foreground text-[11px] mt-0.5">{selectedSubmission.category}</p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Live Banner Preview (for Promotions) */}
              {selectedSubmission.submissionType === 'PROMOTION' && (
                <div className="space-y-2 p-3.5 rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.04] via-primary/[0.08] to-primary/[0.04]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-foreground text-xs flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-primary" /> Live Banner Preview (Startup Radar)
                    </span>
                    <span className="text-[10px] text-muted-foreground">Appears at bottom of map</span>
                  </div>
                  <div className="flex justify-center pt-1">
                    <div className="w-full max-w-[300px] rounded-xl border border-border/80 bg-card p-3 shadow-lg">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <span className="text-[8px] font-bold uppercase tracking-wider rounded px-1.5 py-0.5 bg-primary/10 text-primary border border-primary/20">
                          Sponsored
                        </span>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-muted/60 flex items-center justify-center flex-shrink-0 overflow-hidden border border-border/50">
                          {selectedSubmission.logoUrl ? (
                            <img src={selectedSubmission.logoUrl} alt={selectedSubmission.startupName} className="w-full h-full object-cover" />
                          ) : (
                            <Building2 className="w-4 h-4 text-muted-foreground" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-foreground truncate">{selectedSubmission.startupName}</p>
                          <p className="text-[9px] text-muted-foreground truncate">
                            {selectedSubmission.category} {selectedSubmission.location && `· ${selectedSubmission.location}`}
                          </p>
                        </div>
                      </div>
                      <p className="text-xs font-semibold text-foreground mt-2 truncate">
                        {selectedSubmission.adTitle || selectedSubmission.startupName}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5 line-clamp-2 leading-relaxed">
                        {selectedSubmission.adDescription || selectedSubmission.shortDescription}
                      </p>
                      <div className="mt-2.5 flex items-center justify-end">
                        <span className="text-[10px] font-semibold text-primary flex items-center gap-1">
                          {selectedSubmission.ctaText || 'Learn More'} <ExternalLink className="w-2.5 h-2.5" />
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-3 text-muted-foreground">
                <div>
                  <span className="font-semibold text-foreground block mb-1">
                    {selectedSubmission.submissionType === 'PROMOTION' ? 'Company Description:' : 'Short Description:'}
                  </span>
                  <p className="bg-muted/40 p-3 rounded-xl border border-border/60 text-foreground leading-relaxed">
                    {selectedSubmission.shortDescription}
                  </p>
                </div>

                {selectedSubmission.submissionType === 'PROMOTION' && selectedSubmission.adDescription && (
                  <div>
                    <span className="font-semibold text-foreground block mb-1">Ad Copy / Banner Text:</span>
                    <p className="bg-muted/40 p-3 rounded-xl border border-border/60 text-foreground leading-relaxed">
                      {selectedSubmission.adDescription}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="font-semibold text-foreground">Website:</span>
                    <a href={selectedSubmission.website} target="_blank" rel="noreferrer" className="text-primary block truncate hover:underline">
                      {selectedSubmission.website}
                    </a>
                  </div>

                  {selectedSubmission.destinationUrl && (
                    <div>
                      <span className="font-semibold text-foreground">Destination Link:</span>
                      <a href={selectedSubmission.destinationUrl} target="_blank" rel="noreferrer" className="text-emerald-500 block truncate hover:underline">
                        {selectedSubmission.destinationUrl}
                      </a>
                    </div>
                  )}

                  {selectedSubmission.hiringUrl && (
                    <div>
                      <span className="font-semibold text-foreground">Hiring Link:</span>
                      <a href={selectedSubmission.hiringUrl} target="_blank" rel="noreferrer" className="text-emerald-500 block truncate hover:underline">
                        {selectedSubmission.hiringUrl}
                      </a>
                    </div>
                  )}

                  <div>
                    <span className="font-semibold text-foreground">Submitter Email:</span>
                    <div className="text-foreground truncate">{selectedSubmission.submitterEmail}</div>
                  </div>

                  {selectedSubmission.submitterPhone && (
                    <div>
                      <span className="font-semibold text-foreground">Submitter Phone:</span>
                      <div className="text-foreground">{selectedSubmission.submitterPhone}</div>
                    </div>
                  )}

                  <div>
                    <span className="font-semibold text-foreground">Location:</span>
                    <div className="text-foreground">{selectedSubmission.location || 'N/A'}</div>
                  </div>

                  {selectedSubmission.placement && (
                    <div>
                      <span className="font-semibold text-foreground">Campaign Placement:</span>
                      <div className="text-foreground capitalize">{selectedSubmission.placement}</div>
                    </div>
                  )}

                  {selectedSubmission.startDate && (
                    <div>
                      <span className="font-semibold text-foreground">Campaign Window:</span>
                      <div className="text-foreground">
                        {new Date(selectedSubmission.startDate).toLocaleDateString()} - {selectedSubmission.endDate ? new Date(selectedSubmission.endDate).toLocaleDateString() : 'Ongoing'}
                      </div>
                    </div>
                  )}

                  <div>
                    <span className="font-semibold text-foreground">Submitted At:</span>
                    <div className="text-foreground">{new Date(selectedSubmission.createdAt).toLocaleString()}</div>
                  </div>
                </div>

                {selectedSubmission.reviewedAt && (
                  <div className="bg-muted/30 p-3 rounded-xl border border-border/50 space-y-1">
                    <div className="font-semibold text-foreground">Review Metadata</div>
                    {selectedSubmission.reviewedBy && (
                      <div>Reviewed by: <span className="text-foreground font-medium">{selectedSubmission.reviewedBy}</span></div>
                    )}
                    <div>Reviewed at: <span className="text-foreground font-medium">{new Date(selectedSubmission.reviewedAt).toLocaleString()}</span></div>
                    {selectedSubmission.rejectionReason && (
                      <div className="text-red-500 font-medium mt-1">
                        Reason: {selectedSubmission.rejectionReason}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Actions */}
              <div className="flex items-center justify-between pt-3 border-t border-border/60">
                <button
                  onClick={() => {
                    const sub = selectedSubmission;
                    setSelectedSubmission(null);
                    setDeleteModal(sub);
                  }}
                  className="px-3 py-2 rounded-xl text-red-500 hover:bg-red-500/10 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>

                <div className="flex items-center gap-2">
                  {selectedSubmission.status === 'PENDING' && (
                    <>
                      <button
                        onClick={() => {
                          const sub = selectedSubmission;
                          setSelectedSubmission(null);
                          setActionModal({ type: 'approve', submission: sub });
                        }}
                        className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-xs hover:bg-emerald-600 transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle className="w-4 h-4" />
                        {selectedSubmission.submissionType === 'PROMOTION' ? 'Approve & Activate Banner' : 'Approve & List Startup'}
                      </button>
                      <button
                        onClick={() => {
                          const sub = selectedSubmission;
                          setSelectedSubmission(null);
                          setRejectionReasonInput('');
                          setActionModal({ type: 'reject', submission: sub });
                        }}
                        className="px-4 py-2 rounded-xl bg-red-500 text-white font-semibold text-xs hover:bg-red-600 transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" /> Reject
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => setSelectedSubmission(null)}
                    className="px-4 py-2 rounded-xl border border-border bg-card text-foreground font-semibold text-xs hover:bg-muted cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Action Confirmation Modal (Approve / Reject) */}
      <AnimatePresence>
        {actionModal && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-xl ${actionModal.type === 'approve' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-red-500/10 text-red-500'}`}>
                  {actionModal.type === 'approve' ? <CheckCircle className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {actionModal.type === 'approve'
                      ? (actionModal.submission.submissionType === 'PROMOTION'
                          ? 'Approve Promotion & Make Banner Live'
                          : 'Approve Startup Listing')
                      : 'Reject Submission'}
                  </h3>
                  <p className="text-muted-foreground">{actionModal.submission.startupName}</p>
                </div>
              </div>

              <p className="text-muted-foreground leading-relaxed">
                {actionModal.type === 'approve'
                  ? (actionModal.submission.submissionType === 'PROMOTION'
                      ? `Approving this promotion will immediately activate "${actionModal.submission.startupName}" as a live sponsored banner on Startup Radar and Jobs.`
                      : `Are you sure you want to approve "${actionModal.submission.startupName}"? This will promote the startup into the active Startup Radar directory.`)
                  : `Please specify why "${actionModal.submission.startupName}" is being rejected.`}
              </p>

              {actionModal.type === 'reject' && (
                <div className="space-y-1.5">
                  <label className="font-semibold text-foreground block">Rejection Reason (Optional):</label>
                  <textarea
                    value={rejectionReasonInput}
                    onChange={(e) => setRejectionReasonInput(e.target.value)}
                    placeholder="e.g. Does not meet listing criteria or invalid website"
                    className="w-full p-3 rounded-xl bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-primary text-xs"
                    rows={3}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <button
                  disabled={actionLoading}
                  onClick={() => setActionModal(null)}
                  className="px-4 py-2 rounded-xl border border-border bg-card text-foreground font-semibold hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  disabled={actionLoading}
                  onClick={handlePerformAction}
                  className={`px-4 py-2 rounded-xl font-semibold text-white transition-all flex items-center gap-2 cursor-pointer ${
                    actionModal.type === 'approve' ? 'bg-emerald-500 hover:bg-emerald-600' : 'bg-red-500 hover:bg-red-600'
                  }`}
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {actionModal.type === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation Modal */}
      <AnimatePresence>
        {deleteModal && (
          <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-background/80 backdrop-blur-md">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card border border-border rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-red-500/10 text-red-500">
                  <Trash2 className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-foreground">Delete Submission</h3>
                  <p className="text-muted-foreground">{deleteModal.startupName}</p>
                </div>
              </div>

              <p className="text-muted-foreground leading-relaxed">
                Are you sure you want to permanently delete this submission for &ldquo;{deleteModal.startupName}&rdquo;? This action cannot be undone.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <button
                  disabled={actionLoading}
                  onClick={() => setDeleteModal(null)}
                  className="px-4 py-2 rounded-xl border border-border bg-card text-foreground font-semibold hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  disabled={actionLoading}
                  onClick={handleDelete}
                  className="px-4 py-2 rounded-xl font-semibold text-white bg-red-500 hover:bg-red-600 transition-all flex items-center gap-2 cursor-pointer"
                >
                  {actionLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Delete Permanently
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
