"use client";

import { useState, useEffect } from "react";
import {
  Search,
  Users,
  Clock,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from "lucide-react";
import { motion } from "framer-motion";

interface WaitlistEntry {
  id: string;
  userId: string;
  planName: string;
  joinedAt: string;
  user: {
    id: string;
    fullName: string;
    email: string;
    profileImage?: string | null;
  };
}

function formatISTDate(dateStr: string): string {
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;

  const formatted = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);

  return `${formatted.replace(/\b(am|pm)\b/gi, (m) => m.toUpperCase())} IST`;
}

export default function AdminProWaitlist() {
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const [totalUniqueCount, setTotalUniqueCount] = useState(0);
  const [totalFilteredCount, setTotalFilteredCount] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [loading, setLoading] = useState(true);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchWaitlist = async () => {
    setLoading(true);
    try {
      const url = `/api/admin/waitlist?page=${page}&limit=${limit}&q=${encodeURIComponent(
        debouncedSearch
      )}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setEntries(data.data.entries);
        setTotalUniqueCount(data.data.totalUniqueCount);
        setTotalFilteredCount(data.data.totalFilteredCount);
        setPages(data.data.pages);
      }
    } catch (err) {
      console.error("Failed to load waitlist:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchWaitlist();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, debouncedSearch]);

  const getInitials = (name: string) => {
    if (!name) return "U";
    return name
      .split(" ")
      .map((n) => n[0])
      .join("")
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-primary" />
          Pro Waitlist
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Monitor users who have registered interest in upcoming Pro subscription plans.
        </p>
      </div>

      {/* ── 1. WAITLIST OVERVIEW STAT ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-5 rounded-2xl bg-card border border-border/60 shadow-sm relative overflow-hidden"
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Total Waitlist Users
              </p>
              <h2 className="text-3xl font-extrabold text-foreground mt-2">
                {totalUniqueCount}
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Unique registered users
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Users className="w-6 h-6" />
            </div>
          </div>
        </motion.div>
      </div>

      {/* ── 2. SEARCH BAR & CONTROLS ─────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-2xl bg-card border border-border/60 shadow-sm">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search waitlist users..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm rounded-xl bg-background border border-border/80 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
          />
        </div>

        <div className="text-xs text-muted-foreground">
          Showing <span className="font-semibold text-foreground">{entries.length}</span> of{" "}
          <span className="font-semibold text-foreground">{totalFilteredCount}</span> entries
        </div>
      </div>

      {/* ── 3. WAITLIST TABLE ─────────────────────────────────────────────────── */}
      <div className="rounded-2xl bg-card border border-border/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-12 flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
            <p className="text-sm">Loading waitlist users...</p>
          </div>
        ) : entries.length === 0 ? (
          /* ── 10. EMPTY STATE ───────────────────────────────────────────── */
          <div className="p-16 flex flex-col items-center justify-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-muted/50 border border-border flex items-center justify-center mb-4 text-muted-foreground">
              <Clock className="w-7 h-7" />
            </div>
            <h3 className="text-base font-semibold text-foreground mb-1">
              No users have joined the Pro waitlist yet.
            </h3>
            <p className="text-xs text-muted-foreground max-w-sm">
              When users click "Join the Waitlist" on any Pro CTA, they will automatically appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/40 text-muted-foreground text-xs uppercase tracking-wider font-semibold border-b border-border/60">
                <tr>
                  <th scope="col" className="px-6 py-4">User</th>
                  <th scope="col" className="px-6 py-4">Email</th>
                  <th scope="col" className="px-6 py-4">Plan Interested</th>
                  <th scope="col" className="px-6 py-4">Joined At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {entries.map((entry) => (
                  <tr
                    key={entry.id}
                    className="hover:bg-muted/30 transition-colors"
                  >
                    {/* User */}
                    <td className="px-6 py-4 font-medium text-foreground">
                      <div className="flex items-center gap-3">
                        {entry.user.profileImage ? (
                          <img
                            src={entry.user.profileImage}
                            alt={entry.user.fullName}
                            className="w-8 h-8 rounded-full object-cover border border-border/60"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary font-semibold text-xs flex items-center justify-center border border-primary/20">
                            {getInitials(entry.user.fullName)}
                          </div>
                        )}
                        <span className="font-semibold text-foreground">
                          {entry.user.fullName || "User"}
                        </span>
                      </div>
                    </td>

                    {/* Email */}
                    <td className="px-6 py-4 text-muted-foreground font-mono text-xs">
                      {entry.user.email}
                    </td>

                    {/* Plan */}
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                        <Sparkles className="w-3 h-3" />
                        {entry.planName}
                      </span>
                    </td>

                    {/* Joined At (IST) */}
                    <td className="px-6 py-4 text-foreground/90 text-xs font-medium whitespace-nowrap">
                      {formatISTDate(entry.joinedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ── 5. PAGINATION ─────────────────────────────────────────────────── */}
        {pages > 1 && (
          <div className="p-4 border-t border-border/60 flex items-center justify-between bg-muted/20">
            <p className="text-xs text-muted-foreground">
              Page <span className="font-medium text-foreground">{page}</span> of{" "}
              <span className="font-medium text-foreground">{pages}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-border bg-card text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </button>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-border bg-card text-foreground hover:bg-accent disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
