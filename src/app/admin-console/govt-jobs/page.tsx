"use client";

import React, { useEffect, useState } from "react";
import { format } from "date-fns";
import {
  Building2,
  Search,
  MoreVertical,
  CheckCircle2,
  AlertCircle,
  Clock,
  Trash2,
  Eye,
  Edit,
  Loader2,
  Link as LinkIcon,
  ChevronLeft,
  ChevronRight
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";

interface GovtJob {
  id: string;
  title: string;
  status: string;
  organization_id: string;
  source_id: string;
  official_url: string;
  apply_url?: string | null;
  created_at: string;
  organizations?: {
    name: string;
    short_name: string;
  };
  sources?: {
    name: string;
  };
}

export default function AdminGovtJobsPage() {
  const [jobs, setJobs] = useState<GovtJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [totalCount, setTotalCount] = useState(0);
  const [isCrawling, setIsCrawling] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "latest" | "admission">("all");
  const [page, setPage] = useState(1);
  const limit = 40;

  const fetchJobs = async () => {
    try {
      setLoading(true);
      const res = await fetch(`/api/admin/govt-jobs?search=${search}&status=${statusFilter}&page=${page}&limit=${limit}`);
      const data = await res.json();
      if (data.success) {
        setJobs(data.data);
        setTotalCount(data.total);
      } else {
        toast.error(data.error || "Failed to fetch jobs");
      }
    } catch (err) {
      toast.error("An error occurred");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1); // Reset page on search or filter change
  }, [search, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchJobs();
    }, 500);
    return () => clearTimeout(timer);
  }, [search, statusFilter, page]);

  const handleCrawl = async () => {
    if (!confirm("Run SarkariResult crawler now? This may take a minute.")) return;
    try {
      setIsCrawling(true);
      const res = await fetch("/api/admin/govt-jobs/crawl", { method: "POST" });
      const data = await res.json();
      if (data.success) {
        toast.success(`Crawler finished! New Jobs: ${data.stats.newJobs}, Deleted Expired: ${data.stats.deletedExpired}`);
        if (data.stats.missingApplyLinks > 0) {
            toast.warning(`${data.stats.missingApplyLinks} jobs missing apply links. Please review them.`);
        }
        fetchJobs();
      } else {
        toast.error(data.error || "Failed to run crawler");
      }
    } catch (err) {
      toast.error("An error occurred during crawl");
    } finally {
      setIsCrawling(false);
    }
  };

  const handleStatusChange = async (id: string, newStatus: string) => {
    try {
      const res = await fetch("/api/admin/govt-jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, updates: { status: newStatus } }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Status updated successfully");
        setJobs(jobs.map((j) => (j.id === id ? { ...j, status: newStatus } : j)));
      } else {
        toast.error(data.error);
      }
    } catch (err) {
      toast.error("Failed to update status");
    }
  };

  const handleSetApplyUrl = async (id: string, currentUrl?: string | null) => {
    const url = window.prompt("Enter Apply URL:", currentUrl || "");
    if (url === null) return;
    
    try {
      const res = await fetch("/api/admin/govt-jobs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, updates: { apply_url: url } }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Apply URL updated");
        setJobs(jobs.map((j) => (j.id === id ? { ...j, apply_url: url } : j)));
      } else {
        toast.error(data.error);
      }
    } catch (err) {
      toast.error("Failed to update apply URL");
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure you want to delete this job posting?")) return;
    try {
      const res = await fetch(`/api/admin/govt-jobs?id=${id}`, { method: "DELETE" });
      const data = await res.json();
      if (data.success) {
        toast.success("Job deleted");
        setJobs(jobs.filter((j) => j.id !== id));
        setTotalCount((prev) => prev - 1);
      } else {
        toast.error(data.error);
      }
    } catch (err) {
      toast.error("Failed to delete job");
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "published":
        return <span className="flex items-center gap-1 text-xs font-medium text-emerald-500 bg-emerald-500/10 px-2 py-1 rounded-full"><CheckCircle2 className="w-3 h-3" /> Published</span>;
      case "needs_review":
        return <span className="flex items-center gap-1 text-xs font-medium text-amber-500 bg-amber-500/10 px-2 py-1 rounded-full"><AlertCircle className="w-3 h-3" /> Needs Review</span>;
      case "expired":
        return <span className="flex items-center gap-1 text-xs font-medium text-red-500 bg-red-500/10 px-2 py-1 rounded-full"><Clock className="w-3 h-3" /> Expired</span>;
      default:
        return <span className="flex items-center gap-1 text-xs font-medium text-zinc-500 bg-zinc-500/10 px-2 py-1 rounded-full"><Clock className="w-3 h-3" /> Draft</span>;
    }
  };

  const filteredJobs = jobs.filter(job => {
    if (activeTab === "all") return true;
    if (activeTab === "latest") return job.sources?.name === "Sarkari Result Latest Jobs";
    if (activeTab === "admission") return job.sources?.name === "Sarkari Result Admission";
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Building2 className="w-6 h-6 text-indigo-400" /> Government Jobs
          </h1>
          <p className="text-sm text-zinc-400 mt-1">Manage jobs aggregated from Sarkari Result and official sites</p>
        </div>
        <button
          onClick={handleCrawl}
          disabled={isCrawling}
          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-600/50 text-white px-4 py-2 rounded-xl text-sm font-medium transition-colors"
        >
          {isCrawling ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {isCrawling ? "Crawling..." : "Run Crawler"}
        </button>
      </div>

      <div className="bg-[#18181b] border border-zinc-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="flex flex-wrap items-center gap-2 px-4 pt-4 border-b border-zinc-800 bg-zinc-900/50">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === 'all' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
          >
            All Items
          </button>
          <button
            onClick={() => setActiveTab('latest')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === 'latest' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
          >
            Latest Jobs
          </button>
          <button
            onClick={() => setActiveTab('admission')}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === 'admission' ? 'border-indigo-500 text-indigo-400' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}
          >
            Admission
          </button>
        </div>
        
        <div className="p-4 border-b border-zinc-800 flex flex-col sm:flex-row gap-4 items-center justify-between bg-zinc-900/50">
          <div className="relative w-full sm:w-96">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
            <input
              type="text"
              placeholder="Search government jobs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl py-2 pl-9 pr-4 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500"
            />
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto bg-zinc-950 border border-zinc-800 rounded-xl py-2 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
            >
              <option value="all">All Status</option>
              <option value="published">Published</option>
              <option value="needs_review">Needs Review</option>
              <option value="draft">Draft</option>
              <option value="expired">Expired</option>
            </select>
            <div className="text-xs text-zinc-400 whitespace-nowrap bg-zinc-800/50 px-3 py-2 rounded-xl font-medium border border-zinc-700/50">
              Total: {totalCount}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-zinc-900/50 border-b border-zinc-800 text-xs text-zinc-400 uppercase tracking-wider">
                <th className="p-4 font-semibold w-[40%]">Job Title & Org</th>
                <th className="p-4 font-semibold text-center">Status</th>
                <th className="p-4 font-semibold hidden md:table-cell">Added On</th>
                <th className="p-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {loading ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-zinc-500">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-indigo-500" />
                    Loading jobs...
                  </td>
                </tr>
              ) : jobs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-zinc-500">
                    No items found in this section.
                  </td>
                </tr>
              ) : (
                filteredJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-zinc-800/20 transition-colors group">
                    <td className="p-4">
                      <div className="flex flex-col">
                        <span className="text-sm font-semibold text-zinc-200 group-hover:text-indigo-400 transition-colors line-clamp-1">
                          {job.title}
                        </span>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-xs text-zinc-500 truncate max-w-[200px]">
                            {job.organizations?.name || "Unknown Org"}
                          </span>
                          {!job.apply_url && (
                             <span className="text-[10px] font-medium text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded ml-2">Missing Apply Link</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-4">
                      <div className="flex justify-center">
                        <select
                          value={job.status}
                          onChange={(e) => handleStatusChange(job.id, e.target.value)}
                          className={`text-xs font-medium rounded-full px-2 py-1 bg-zinc-950 border border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-500
                            ${job.status === 'published' ? 'text-emerald-400' : job.status === 'needs_review' ? 'text-amber-400' : 'text-zinc-400'}
                          `}
                        >
                          <option value="draft">Draft</option>
                          <option value="needs_review">Needs Review</option>
                          <option value="published">Published</option>
                          <option value="expired">Expired</option>
                        </select>
                      </div>
                    </td>
                    <td className="p-4 hidden md:table-cell text-xs text-zinc-400 whitespace-nowrap">
                      {format(new Date(job.created_at), "MMM d, yyyy")}
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => handleSetApplyUrl(job.id, job.apply_url)}
                          className={`p-1.5 rounded-lg transition-colors ${job.apply_url ? 'text-emerald-400 hover:bg-emerald-500/10' : 'text-amber-400 hover:bg-amber-500/10'}`}
                          title={job.apply_url ? "Edit Apply Link" : "Add Apply Link"}
                        >
                          <LinkIcon className="w-4 h-4" />
                        </button>
                        <a
                          href={job.official_url}
                          target="_blank"
                          rel="noreferrer"
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-indigo-400 hover:bg-indigo-500/10 transition-colors"
                          title="View Official Site"
                        >
                          <Eye className="w-4 h-4" />
                        </a>
                        <Link
                          href={`/admin-console/govt-jobs/${job.id}`}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-700 transition-colors"
                          title="Edit Job"
                        >
                          <Edit className="w-4 h-4" />
                        </Link>
                        <button
                          onClick={() => handleDelete(job.id)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          title="Delete Job"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        
        {totalCount > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800 bg-zinc-900/50">
            <div className="text-sm text-zinc-400">
              Showing <span className="font-medium text-white">{((page - 1) * limit) + 1}</span> to{" "}
              <span className="font-medium text-white">{Math.min(page * limit, totalCount)}</span> of{" "}
              <span className="font-medium text-white">{totalCount}</span> jobs
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-zinc-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="text-sm font-medium text-zinc-300 px-2">Page {page}</div>
              <button
                onClick={() => setPage((p) => p + 1)}
                disabled={page * limit >= totalCount}
                className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-zinc-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
