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
  X
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';

interface SubmissionItem {
  id: string;
  startupName: string;
  website: string;
  hiringUrl?: string | null;
  shortDescription: string;
  category: string;
  logoUrl?: string | null;
  location?: string | null;
  foundedYear?: number | null;
  submitterEmail: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  userId?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  promotedStartupId?: string | null;
  createdAt: string;
}

interface StatusCounts {
  ALL: number;
  PENDING: number;
  APPROVED: number;
  REJECTED: number;
}

export default function AdminStartupSubmissions() {
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [counts, setCounts] = useState<StatusCounts>({ ALL: 0, PENDING: 0, APPROVED: 0, REJECTED: 0 });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  // Inspector & Modal States
  const [selectedSubmission, setSelectedSubmission] = useState<SubmissionItem | null>(null);
  const [actionModal, setActionModal] = useState<{ type: 'approve' | 'reject'; submission: SubmissionItem } | null>(null);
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
      const url = `/api/admin/startup-submissions?page=${page}&q=${encodeURIComponent(debouncedSearch)}&status=${statusParam}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setSubmissions(data.data.submissions);
        setTotal(data.data.total);
        setPages(data.data.pages);
        setCounts(data.data.counts);
      }
    } catch (err) {
      console.error('Failed to load startup submissions', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSubmissions();
  }, [page, debouncedSearch, statusFilter]);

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
            ? `"${actionModal.submission.startupName}" approved and promoted to Startup Radar!`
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
      <div>
        <h1 className="text-2xl font-bold text-foreground tracking-tight flex items-center gap-2.5">
          <Building2 className="w-6 h-6 text-primary" />
          Startup Submissions
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Review, approve, or reject user-submitted startups for the Startup Radar directory.
        </p>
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
            placeholder="Search startup, email, website..."
            className="w-full pl-9 pr-4 py-1.5 text-xs rounded-xl bg-background border border-border focus:outline-none focus:ring-1 focus:ring-primary/50"
          />
        </div>
      </div>

      {/* Submissions Table */}
      <div className="bg-card border border-border/60 rounded-2xl overflow-hidden shadow-sm">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center space-y-3 text-muted-foreground">
            <Loader2 className="w-7 h-7 animate-spin text-primary" />
            <p className="text-xs">Loading startup submissions...</p>
          </div>
        ) : submissions.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Building2 className="w-8 h-8 text-muted-foreground mx-auto opacity-50" />
            <p className="text-sm font-semibold text-foreground">No startup submissions found</p>
            <p className="text-xs text-muted-foreground">Try clearing search or status filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 text-muted-foreground uppercase text-[10px] tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th className="py-3 px-4">Startup</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Website & Links</th>
                  <th className="py-3 px-4">Submitter Email</th>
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
                          <div className="font-bold text-foreground text-sm">{sub.startupName}</div>
                          {sub.location && (
                            <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                              <MapPin className="w-3 h-3" /> {sub.location}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Category */}
                    <td className="py-3.5 px-4 font-medium text-muted-foreground">
                      <span className="px-2.5 py-1 rounded-lg bg-muted/60 border border-border/50 text-[11px]">
                        {sub.category}
                      </span>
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
                      {sub.hiringUrl && (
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

                    {/* Submitter Email */}
                    <td className="py-3.5 px-4 font-medium text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-muted-foreground" />
                        {sub.submitterEmail}
                      </div>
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
                          className="p-1.5 rounded-lg border border-border/60 hover:bg-muted text-muted-foreground hover:text-foreground transition-all"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {sub.status === 'PENDING' && (
                          <>
                            <button
                              onClick={() => setActionModal({ type: 'approve', submission: sub })}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                            >
                              <CheckCircle className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              onClick={() => {
                                setRejectionReasonInput('');
                                setActionModal({ type: 'reject', submission: sub });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-500 border border-red-500/30 hover:bg-red-500 hover:text-white transition-all text-xs font-semibold flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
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
                className="px-3 py-1.5 rounded-xl border border-border bg-card disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted transition-all"
              >
                Previous
              </button>
              <button
                disabled={page >= pages}
                onClick={() => setPage(prev => Math.min(pages, prev + 1))}
                className="px-3 py-1.5 rounded-xl border border-border bg-card disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted transition-all"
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
              className="bg-card border border-border rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4 text-xs"
            >
              <div className="flex items-start justify-between border-b border-border/60 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-muted flex items-center justify-center overflow-hidden border border-border">
                    {selectedSubmission.logoUrl ? (
                      <img src={selectedSubmission.logoUrl} alt={selectedSubmission.startupName} className="w-full h-full object-cover" />
                    ) : (
                      <Building2 className="w-5 h-5 text-muted-foreground" />
                    )}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-foreground">{selectedSubmission.startupName}</h3>
                    <p className="text-muted-foreground">{selectedSubmission.category}</p>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-muted-foreground">
                <div>
                  <span className="font-semibold text-foreground block mb-1">Short Description:</span>
                  <p className="bg-muted/40 p-3 rounded-xl border border-border/60 text-foreground leading-relaxed">
                    {selectedSubmission.shortDescription}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <span className="font-semibold text-foreground">Website:</span>
                    <a href={selectedSubmission.website} target="_blank" rel="noreferrer" className="text-primary block truncate hover:underline">
                      {selectedSubmission.website}
                    </a>
                  </div>
                  {selectedSubmission.hiringUrl && (
                    <div>
                      <span className="font-semibold text-foreground">Hiring / Careers Link:</span>
                      <a href={selectedSubmission.hiringUrl} target="_blank" rel="noreferrer" className="text-emerald-500 block truncate hover:underline">
                        {selectedSubmission.hiringUrl}
                      </a>
                    </div>
                  )}
                  <div>
                    <span className="font-semibold text-foreground">Submitter Email:</span>
                    <div className="text-foreground">{selectedSubmission.submitterEmail}</div>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">Location:</span>
                    <div className="text-foreground">{selectedSubmission.location || 'N/A'}</div>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">Founded Year:</span>
                    <div className="text-foreground">{selectedSubmission.foundedYear || 'N/A'}</div>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">Submitted At:</span>
                    <div className="text-foreground">{new Date(selectedSubmission.createdAt).toLocaleString()}</div>
                  </div>
                </div>

                {selectedSubmission.reviewedBy && (
                  <div className="bg-muted/30 p-3 rounded-xl border border-border/50 space-y-1">
                    <div className="font-semibold text-foreground">Review Metadata</div>
                    <div>Reviewed by: <span className="text-foreground font-medium">{selectedSubmission.reviewedBy}</span></div>
                    <div>Reviewed at: <span className="text-foreground font-medium">{new Date(selectedSubmission.reviewedAt!).toLocaleString()}</span></div>
                    {selectedSubmission.rejectionReason && (
                      <div className="text-red-500 font-medium mt-1">
                        Reason: {selectedSubmission.rejectionReason}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                {selectedSubmission.status === 'PENDING' && (
                  <>
                    <button
                      onClick={() => {
                        const sub = selectedSubmission;
                        setSelectedSubmission(null);
                        setActionModal({ type: 'approve', submission: sub });
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-xs hover:bg-emerald-600 transition-all flex items-center gap-1.5"
                    >
                      <CheckCircle className="w-4 h-4" /> Approve & Promote
                    </button>
                    <button
                      onClick={() => {
                        const sub = selectedSubmission;
                        setSelectedSubmission(null);
                        setRejectionReasonInput('');
                        setActionModal({ type: 'reject', submission: sub });
                      }}
                      className="px-4 py-2 rounded-xl bg-red-500 text-white font-semibold text-xs hover:bg-red-600 transition-all flex items-center gap-1.5"
                    >
                      <XCircle className="w-4 h-4" /> Reject
                    </button>
                  </>
                )}
                <button
                  onClick={() => setSelectedSubmission(null)}
                  className="px-4 py-2 rounded-xl border border-border bg-card text-foreground font-semibold text-xs hover:bg-muted"
                >
                  Close
                </button>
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
                    {actionModal.type === 'approve' ? 'Approve Startup Submission' : 'Reject Startup Submission'}
                  </h3>
                  <p className="text-muted-foreground">{actionModal.submission.startupName}</p>
                </div>
              </div>

              <p className="text-muted-foreground leading-relaxed">
                {actionModal.type === 'approve'
                  ? `Are you sure you want to approve "${actionModal.submission.startupName}"? This will promote the startup into the active Startup Radar directory.`
                  : `Please specify why "${actionModal.submission.startupName}" is being rejected.`}
              </p>

              {actionModal.type === 'reject' && (
                <div className="space-y-1.5">
                  <label className="font-semibold text-foreground block">Rejection Reason (Optional):</label>
                  <textarea
                    value={rejectionReasonInput}
                    onChange={(e) => setRejectionReasonInput(e.target.value)}
                    placeholder="e.g. Invalid website URL or duplicate listing"
                    className="w-full p-3 rounded-xl bg-muted/40 border border-border focus:outline-none focus:ring-1 focus:ring-primary text-xs"
                    rows={3}
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border/60">
                <button
                  disabled={actionLoading}
                  onClick={() => setActionModal(null)}
                  className="px-4 py-2 rounded-xl border border-border bg-card text-foreground font-semibold hover:bg-muted"
                >
                  Cancel
                </button>
                <button
                  disabled={actionLoading}
                  onClick={handlePerformAction}
                  className={`px-4 py-2 rounded-xl font-semibold text-white transition-all flex items-center gap-2 ${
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
    </div>
  );
}
